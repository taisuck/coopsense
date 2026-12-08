package main

import (
	"context"
	"log/slog"
	"slices"
	"strings"
	"time"

	"github.com/taisuck/coopsense/stock-agent/src/api"
	"github.com/taisuck/coopsense/stock-agent/src/kis"
)

// kisQuoteGap은 시세 조회 사이의 간격이다.
// KIS 실전 계좌의 REST 호출 제한(초당 20건)을 넘지 않도록 띄운다.
const kisQuoteGap = 60 * time.Millisecond

// maxPendingBatches는 기록에 실패한 주기를 최대 몇 개까지 보관할지다.
// interval이 30초면 1시간 분량이다. 넘으면 오래된 것부터 버린다.
const maxPendingBatches = 120

// openDayChecker는 날짜가 개장일인지 알려준다. *kis.Client가 구현한다.
type openDayChecker interface {
	IsOpenDay(ctx context.Context, date time.Time) (bool, error)
}

// quoter는 종목의 현재가 시세를 조회한다. *kis.Client가 구현한다.
type quoter interface {
	Quote(ctx context.Context, code string) (kis.Quote, error)
}

// stockSource는 수집할 종목 목록을 준다. *api.Client가 구현한다.
type stockSource interface {
	WatchlistStocks(ctx context.Context) ([]api.Stock, error)
}

// pusher는 metric을 시계열 DB에 기록한다. *vmpush.Client가 구현한다.
type pusher interface {
	Push(ctx context.Context, body string) error
}

// collector는 장이 열려 있는 동안 interval마다 차트 정보를 수집한다.
//   - 장 시작: 개장일인지 확인하고, 개장일이면 수집할 종목 목록을 받아온다.
//   - 장 중: 종목마다 현재가 시세를 조회해 로그로 남기고 VictoriaMetrics에 기록한다.
//   - 개장일이 아니면 그날은 수집하지 않는다.
//
// RunMarketEvents가 모든 메서드를 한 고루틴에서 부르므로 잠금이 필요 없다.
type collector struct {
	log      *slog.Logger
	holiday  openDayChecker
	quotes   quoter
	stocks   stockSource
	metrics  pusher
	quoteGap time.Duration // 시세 조회 사이 간격

	// opened는 오늘이 개장일로 확인되었는지다. true일 때만 수집한다.
	opened bool
	// targets는 오늘 수집할 종목이다. nil이면 아직 받지 못한 것이다.
	targets []api.Stock
	// pending은 아직 VictoriaMetrics에 기록하지 못한 주기별 본문이다. 장 종료 뒤에도 남겨 다음에 보낸다.
	pending []string
}

// OnMarketOpen은 오늘이 개장일인지 KIS 국내휴장일조회로 확인한다.
// 이 API는 하루 1회 호출이 권장되며, 장 시작 이벤트는 하루 한 번(프로그램을 다시 켜면 한 번 더) 온다.
// 개장일이면 수집할 종목 목록을 받아온다.
func (c *collector) OnMarketOpen(ctx context.Context) {
	today := now().In(kst)
	date := today.Format("2006-01-02")
	c.targets = nil

	open, err := c.holiday.IsOpenDay(ctx, today)
	switch {
	case err != nil:
		c.opened = false
		c.log.Error("개장일 확인 실패. 오늘은 수집하지 않습니다", "date", date, "err", err)
		return
	case !open:
		c.opened = false
		c.log.Info("휴장일. 오늘은 수집하지 않습니다", "date", date)
		return
	}
	c.opened = true
	c.log.Info("장 시작", "date", date)
	c.loadTargets(ctx)
}

func (c *collector) OnMarketClose(context.Context) {
	c.opened = false
	c.targets = nil
	c.log.Info("장 종료")
}

// OnMarketDoProcess는 종목마다 현재가 시세를 조회해 로그로 남기고,
// 모두 조회한 뒤 한 번의 요청으로 VictoriaMetrics에 기록한다.
// 장 시작 때 종목 목록을 받지 못했으면 여기서 다시 받아온다.
// 한 종목이 실패해도 나머지는 계속 조회한다. 기록에 실패한 값은 보관했다가 다음 주기에 함께 보낸다.
// 중간에 종료되면(ctx 취소) 기록하지 않는다.
func (c *collector) OnMarketDoProcess(ctx context.Context) {
	if !c.opened {
		return
	}
	if c.targets == nil && !c.loadTargets(ctx) {
		return
	}

	var body strings.Builder
	count := 0
	for i, s := range c.targets {
		if i > 0 && c.quoteGap > 0 {
			select {
			case <-ctx.Done():
				return
			case <-time.After(c.quoteGap):
			}
		}
		if ctx.Err() != nil {
			return
		}

		q, err := c.quotes.Quote(ctx, s.Code)
		if err != nil {
			c.log.Warn("현재가 조회 실패", "code", s.Code, "name", s.Name, "err", err)
			continue
		}
		c.log.Info("현재가",
			"code", s.Code,
			"name", s.Name,
			"price", fieldValue(q.Price),
			"open", fieldValue(q.Open),
			"high", fieldValue(q.High),
			"low", fieldValue(q.Low),
			"volume", fieldValue(q.Volume),
			"change_rate", fieldValue(q.ChangeRate))
		writeQuoteMetrics(&body, s, q, now())
		count++
	}

	if count > 0 {
		c.pending = append(c.pending, body.String())
	}
	c.flush(ctx)
}

// flush는 보관 중인 기록을 한 번의 요청으로 보낸다.
// 실패하면 그대로 두었다가 다음 주기에 다시 보낸다. 값마다 조회 시각이 붙어 있어 늦게 보내도 시점이 맞다.
// 보관 개수가 maxPendingBatches를 넘으면 오래된 것부터 버린다.
func (c *collector) flush(ctx context.Context) {
	if len(c.pending) == 0 {
		return
	}
	if err := c.metrics.Push(ctx, strings.Join(c.pending, "")); err != nil {
		if over := len(c.pending) - maxPendingBatches; over > 0 {
			c.pending = slices.Delete(c.pending, 0, over)
			c.log.Warn("보관 한도를 넘어 오래된 기록을 버렸습니다", "dropped_batches", over)
		}
		c.log.Error("VictoriaMetrics 기록 실패. 다음 주기에 다시 보냅니다", "pending_batches", len(c.pending), "err", err)
		return
	}
	c.log.Debug("VictoriaMetrics 기록", "batches", len(c.pending))
	c.pending = nil
}

// loadTargets는 수집할 종목 목록을 받아온다. 실패하면 false를 돌려주고, 다음 process 때 다시 시도한다.
func (c *collector) loadTargets(ctx context.Context) bool {
	stocks, err := c.stocks.WatchlistStocks(ctx)
	if err != nil {
		c.log.Error("수집할 종목 목록 조회 실패. 다음 주기에 다시 시도합니다", "err", err)
		return false
	}
	if stocks == nil {
		stocks = []api.Stock{} // 빈 목록도 받은 것으로 친다.
	}
	c.targets = stocks
	c.log.Info("수집할 종목", "count", len(stocks), "codes", codes(stocks))
	return true
}

// fieldValue는 값이 없는 필드를 0 대신 빈 값으로 남긴다.
func fieldValue(f kis.Field) any {
	if !f.OK {
		return nil
	}
	return f.Value
}

func codes(stocks []api.Stock) []string {
	out := make([]string, len(stocks))
	for i, s := range stocks {
		out[i] = s.Code
	}
	return out
}
