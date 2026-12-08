package main

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/taisuck/coopsense/stock-agent/src/api"
	"github.com/taisuck/coopsense/stock-agent/src/kis"
)

// fakeHoliday는 정해진 결과를 돌려주고 호출된 날짜를 기록한다.
type fakeHoliday struct {
	open  bool
	err   error
	dates []time.Time
}

func (f *fakeHoliday) IsOpenDay(_ context.Context, date time.Time) (bool, error) {
	f.dates = append(f.dates, date)
	return f.open, f.err
}

// fakeStocks는 정해진 종목 목록을 돌려준다. errs가 남아 있으면 그 오류를 먼저 하나씩 돌려준다.
type fakeStocks struct {
	stocks []api.Stock
	errs   []error
	calls  int
}

func (f *fakeStocks) WatchlistStocks(context.Context) ([]api.Stock, error) {
	f.calls++
	if len(f.errs) > 0 {
		err := f.errs[0]
		f.errs = f.errs[1:]
		return nil, err
	}
	return f.stocks, nil
}

// fakeQuotes는 종목코드로 가격을 돌려주고, failCodes에 있는 종목은 실패한다.
type fakeQuotes struct {
	failCodes []string
	codes     []string
}

func (f *fakeQuotes) Quote(_ context.Context, code string) (kis.Quote, error) {
	f.codes = append(f.codes, code)
	if slices.Contains(f.failCodes, code) {
		return kis.Quote{}, errors.New("rt_cd=1")
	}
	return kis.Quote{Code: code, Price: kis.Field{Value: 70000, OK: true}}, nil
}

// fakePusher는 보낸 본문을 기록한다. err가 있으면 그 오류를 돌려준다.
type fakePusher struct {
	err    error
	bodies []string
}

func (f *fakePusher) Push(_ context.Context, body string) error {
	f.bodies = append(f.bodies, body)
	return f.err
}

var testStocks = []api.Stock{{ID: "1", Name: "삼성전자", Code: "005930"}, {ID: "2", Name: "SK하이닉스", Code: "000660"}}

type testCollector struct {
	*collector
	holiday *fakeHoliday
	stocks  *fakeStocks
	quotes  *fakeQuotes
	metrics *fakePusher
	logs    *bytes.Buffer
}

func newTestCollector(holiday *fakeHoliday) testCollector {
	tc := testCollector{
		holiday: holiday,
		stocks:  &fakeStocks{stocks: testStocks},
		quotes:  &fakeQuotes{},
		metrics: &fakePusher{},
		logs:    &bytes.Buffer{},
	}
	tc.collector = &collector{
		log:     slog.New(slog.NewTextHandler(tc.logs, nil)),
		holiday: tc.holiday,
		quotes:  tc.quotes,
		stocks:  tc.stocks,
		metrics: tc.metrics,
	}
	return tc
}

func TestCollectorChecksOpenDay(t *testing.T) {
	cases := []struct {
		name       string
		holiday    *fakeHoliday
		wantOpened bool
	}{
		{"개장일", &fakeHoliday{open: true}, true},
		{"휴장일", &fakeHoliday{open: false}, false},
		{"확인 실패", &fakeHoliday{err: errors.New("timeout")}, false},
	}
	for _, c := range cases {
		now = func() time.Time { return at(0, 9, 0) }
		col := newTestCollector(c.holiday)
		col.OnMarketOpen(context.Background())

		if col.opened != c.wantOpened {
			t.Errorf("%s: opened = %v, want %v", c.name, col.opened, c.wantOpened)
		}
		if len(c.holiday.dates) != 1 || c.holiday.dates[0].Format("20060102") != "20261207" {
			t.Errorf("%s: IsOpenDay 호출 날짜 = %v, want [2026-12-07]", c.name, c.holiday.dates)
		}
	}
	now = time.Now
}

func TestCollectorLoadsStocksOnlyOnOpenDay(t *testing.T) {
	cases := []struct {
		name      string
		holiday   *fakeHoliday
		wantCalls int
	}{
		{"개장일이면 종목 목록을 받음", &fakeHoliday{open: true}, 1},
		{"휴장일이면 받지 않음", &fakeHoliday{open: false}, 0},
		{"확인 실패면 받지 않음", &fakeHoliday{err: errors.New("timeout")}, 0},
	}
	for _, c := range cases {
		col := newTestCollector(c.holiday)
		col.OnMarketOpen(context.Background())
		if col.stocks.calls != c.wantCalls {
			t.Errorf("%s: 종목 목록 조회 %d번, want %d", c.name, col.stocks.calls, c.wantCalls)
		}
	}
}

func TestCollectorResetOnClose(t *testing.T) {
	col := newTestCollector(&fakeHoliday{open: true})
	col.OnMarketOpen(context.Background())
	col.OnMarketClose(context.Background())
	if col.opened || col.targets != nil {
		t.Errorf("장 종료 뒤 상태가 남아 있습니다: opened=%v targets=%v", col.opened, col.targets)
	}
}

func TestCollectorQuotesEveryStockOnProcess(t *testing.T) {
	cases := []struct {
		name       string
		holiday    *fakeHoliday
		wantQuotes []string
	}{
		{"개장일이면 종목마다 조회", &fakeHoliday{open: true}, []string{"005930", "000660", "005930", "000660"}},
		{"휴장일이면 조회하지 않음", &fakeHoliday{open: false}, nil},
		{"확인 실패면 조회하지 않음", &fakeHoliday{err: errors.New("timeout")}, nil},
	}
	for _, c := range cases {
		col := newTestCollector(c.holiday)
		col.OnMarketOpen(context.Background())
		col.OnMarketDoProcess(context.Background())
		col.OnMarketDoProcess(context.Background())

		if !slices.Equal(col.quotes.codes, c.wantQuotes) {
			t.Errorf("%s: 조회한 종목 = %v, want %v", c.name, col.quotes.codes, c.wantQuotes)
		}
	}
}

func TestCollectorLogsQuote(t *testing.T) {
	col := newTestCollector(&fakeHoliday{open: true})
	col.OnMarketOpen(context.Background())
	col.OnMarketDoProcess(context.Background())

	logs := col.logs.String()
	for _, want := range []string{"msg=현재가 code=005930 name=삼성전자 price=70000", "msg=현재가 code=000660 name=SK하이닉스 price=70000"} {
		if !strings.Contains(logs, want) {
			t.Errorf("로그에 %q가 없습니다\n%s", want, logs)
		}
	}
}

func TestCollectorContinuesWhenQuoteFails(t *testing.T) {
	col := newTestCollector(&fakeHoliday{open: true})
	col.quotes.failCodes = []string{"005930"}
	col.OnMarketOpen(context.Background())
	col.OnMarketDoProcess(context.Background())

	logs := col.logs.String()
	if !strings.Contains(logs, "level=WARN msg=\"현재가 조회 실패\" code=005930") {
		t.Errorf("실패 로그가 없습니다\n%s", logs)
	}
	if !strings.Contains(logs, "msg=현재가 code=000660") {
		t.Errorf("실패한 종목 다음 종목을 조회하지 않았습니다\n%s", logs)
	}
}

func TestCollectorRetriesStockListOnProcess(t *testing.T) {
	col := newTestCollector(&fakeHoliday{open: true})
	col.stocks.errs = []error{errors.New("connection refused")}

	col.OnMarketOpen(context.Background()) // 실패
	if col.targets != nil {
		t.Fatalf("실패했는데 종목 목록이 있습니다: %v", col.targets)
	}
	col.OnMarketDoProcess(context.Background()) // 다시 받아서 조회

	if col.stocks.calls != 2 {
		t.Errorf("종목 목록 조회 %d번, want 2", col.stocks.calls)
	}
	if !slices.Equal(col.quotes.codes, []string{"005930", "000660"}) {
		t.Errorf("조회한 종목 = %v", col.quotes.codes)
	}
}

func TestCollectorStopsWhenContextDone(t *testing.T) {
	col := newTestCollector(&fakeHoliday{open: true})
	col.quoteGap = time.Hour // 첫 종목 뒤에서 기다리게 한다.
	col.OnMarketOpen(context.Background())

	ctx, cancel := context.WithCancel(context.Background())
	go func() {
		time.Sleep(20 * time.Millisecond)
		cancel()
	}()
	col.OnMarketDoProcess(ctx)

	if !slices.Equal(col.quotes.codes, []string{"005930"}) {
		t.Errorf("조회한 종목 = %v, want [005930]", col.quotes.codes)
	}
}

func TestCollectorPushesQuotesOnce(t *testing.T) {
	now = func() time.Time { return at(0, 10, 0) }
	defer func() { now = time.Now }()

	col := newTestCollector(&fakeHoliday{open: true})
	col.quotes.failCodes = []string{"000660"}
	col.OnMarketOpen(context.Background())
	col.OnMarketDoProcess(context.Background())

	if len(col.metrics.bodies) != 1 {
		t.Fatalf("push %d번, want 1", len(col.metrics.bodies))
	}
	ts := strconv.FormatInt(at(0, 10, 0).UnixMilli(), 10)
	want := `kr_stock_price{code="005930",name="삼성전자"} 70000 ` + ts + "\n"
	if col.metrics.bodies[0] != want {
		t.Errorf("본문 = %q, want %q", col.metrics.bodies[0], want)
	}
}

func TestCollectorSkipsPushWhenNoQuote(t *testing.T) {
	col := newTestCollector(&fakeHoliday{open: true})
	col.quotes.failCodes = []string{"005930", "000660"}
	col.OnMarketOpen(context.Background())
	col.OnMarketDoProcess(context.Background())

	if len(col.metrics.bodies) != 0 {
		t.Errorf("조회된 시세가 없는데 push했습니다: %q", col.metrics.bodies)
	}
}

func TestCollectorLogsPushFailure(t *testing.T) {
	col := newTestCollector(&fakeHoliday{open: true})
	col.metrics.err = errors.New("push 실패 (HTTP 500)")
	col.OnMarketOpen(context.Background())
	col.OnMarketDoProcess(context.Background())

	if !strings.Contains(col.logs.String(), "level=ERROR msg=\"VictoriaMetrics 기록 실패. 다음 주기에 다시 보냅니다\" pending_batches=1") {
		t.Errorf("기록 실패 로그가 없습니다\n%s", col.logs.String())
	}
}

func TestCollectorRetriesFailedPush(t *testing.T) {
	col := newTestCollector(&fakeHoliday{open: true})
	col.OnMarketOpen(context.Background())

	now = func() time.Time { return at(0, 10, 0) }
	defer func() { now = time.Now }()
	col.metrics.err = errors.New("timeout")
	col.OnMarketDoProcess(context.Background()) // 실패 → 보관
	first := col.metrics.bodies[0]

	now = func() time.Time { return at(0, 10, 1) }
	col.metrics.err = nil
	col.OnMarketDoProcess(context.Background()) // 보관한 것과 이번 것을 함께 보냄

	if len(col.metrics.bodies) != 2 {
		t.Fatalf("push %d번, want 2", len(col.metrics.bodies))
	}
	second := col.metrics.bodies[1]
	if !strings.HasPrefix(second, first) || len(second) <= len(first) {
		t.Errorf("실패한 기록이 다음 push 앞에 붙지 않았습니다\nfirst=%q\nsecond=%q", first, second)
	}
	if col.pending != nil {
		t.Errorf("성공했는데 보관 중인 기록이 남았습니다: %d개", len(col.pending))
	}
}

func TestCollectorRetriesPendingWhenNoQuote(t *testing.T) {
	col := newTestCollector(&fakeHoliday{open: true})
	col.OnMarketOpen(context.Background())
	col.metrics.err = errors.New("timeout")
	col.OnMarketDoProcess(context.Background()) // 실패 → 보관

	col.metrics.err = nil
	col.quotes.failCodes = []string{"005930", "000660"}
	col.OnMarketDoProcess(context.Background()) // 이번 시세는 없어도 보관한 것은 보냄

	if len(col.metrics.bodies) != 2 || col.metrics.bodies[1] != col.metrics.bodies[0] {
		t.Errorf("보관한 기록을 다시 보내지 않았습니다: %q", col.metrics.bodies)
	}
}

func TestCollectorLimitsPending(t *testing.T) {
	col := newTestCollector(&fakeHoliday{open: true})
	col.OnMarketOpen(context.Background())
	col.metrics.err = errors.New("timeout")
	for i := 0; i < maxPendingBatches+5; i++ {
		col.OnMarketDoProcess(context.Background())
	}
	if len(col.pending) != maxPendingBatches {
		t.Errorf("보관 %d개, want %d", len(col.pending), maxPendingBatches)
	}
	if !strings.Contains(col.logs.String(), "dropped_batches=1") {
		t.Errorf("버린 기록 로그가 없습니다")
	}
}

func TestCollectorSkipsPushWhenContextDone(t *testing.T) {
	col := newTestCollector(&fakeHoliday{open: true})
	col.quoteGap = time.Hour
	col.OnMarketOpen(context.Background())

	ctx, cancel := context.WithCancel(context.Background())
	go func() {
		time.Sleep(20 * time.Millisecond)
		cancel()
	}()
	col.OnMarketDoProcess(ctx)

	if len(col.metrics.bodies) != 0 {
		t.Errorf("중간에 종료됐는데 push했습니다: %q", col.metrics.bodies)
	}
}
