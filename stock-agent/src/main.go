// stock-agent는 한국투자증권에서 주식 차트 정보를 받아 VictoriaMetrics에 기록한다.
package main

import (
	"context"
	"flag"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/taisuck/coopsense/stock-agent/src/kis"
	"github.com/taisuck/coopsense/stock-agent/src/logging"
)

func main() {
	configPath := flag.String("config", "config.yml", "설정 파일 경로")
	logLevel := flag.String("log-level", "info", "로그 레벨 (debug, info, warn, error)")
	logDir := flag.String("log-dir", "logs", "로그 파일 폴더. 날짜별로 stockagent-YYYY-MM-DD.log에 쓴다")
	flag.Parse()

	if err := run(*configPath, *logLevel, *logDir); err != nil {
		fmt.Fprintln(os.Stderr, "stock-agent:", err)
		os.Exit(1)
	}
}

func run(configPath, logLevel, logDir string) error {
	logger, logFile, err := logging.New(logLevel, logDir, kst)
	if err != nil {
		return err
	}
	defer logFile.Close()
	slog.SetDefault(logger)

	cfg, err := LoadConfig(configPath)
	if err != nil {
		return err
	}
	schedule, _ := cfg.Schedule() // LoadConfig에서 이미 검사했다.

	// 	// Ctrl+C나 SIGTERM을 받으면 ctx가 취소되어 작업을 멈춘다.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	logger.Info("stock-agent 시작",
		"config", configPath,
		"market_open", cfg.Market.Open,
		"market_close", cfg.Market.Close,
		"interval", cfg.Collect.Interval)
	client := kis.New(cfg.Kis.BaseURL, cfg.Kis.AppKey, cfg.Kis.AppSecret, cfg.Kis.TokenCachePath, cfg.Kis.Timeout)
	RunMarketEvents(ctx, schedule, cfg.Collect.Interval, &collector{log: logger, holiday: client})
	logger.Info("stock-agent 종료")
	return nil
}

// openDayChecker는 날짜가 개장일인지 알려준다. *kis.Client가 구현한다.
type openDayChecker interface {
	IsOpenDay(ctx context.Context, date time.Time) (bool, error)
}

// collector는 장이 열려 있는 동안 interval마다 차트 정보를 수집한다.
// 장 시작 때 개장일인지 확인해서, 개장일이 아니면 그날은 수집하지 않는다.
type collector struct {
	log     *slog.Logger
	holiday openDayChecker

	// opened는 오늘이 개장일로 확인되었는지다. true일 때만 수집한다.
	// RunMarketEvents가 모든 메서드를 한 고루틴에서 부르므로 잠금이 필요 없다.
	opened bool
}

// OnMarketOpen은 오늘이 개장일인지 KIS 국내휴장일조회로 확인한다.
// 이 API는 하루 1회 호출이 권장되며, 장 시작 이벤트는 하루 한 번(프로그램을 다시 켜면 한 번 더) 온다.
func (c *collector) OnMarketOpen(ctx context.Context) {
	today := now().In(kst)
	date := today.Format("2006-01-02")

	open, err := c.holiday.IsOpenDay(ctx, today)
	switch {
	case err != nil:
		c.opened = false
		c.log.Error("개장일 확인 실패. 오늘은 수집하지 않습니다", "date", date, "err", err)
	case !open:
		c.opened = false
		c.log.Info("휴장일. 오늘은 수집하지 않습니다", "date", date)
	default:
		c.opened = true
		c.log.Info("장 시작", "date", date)
	}
}

func (c *collector) OnMarketClose(context.Context) {
	c.opened = false
	c.log.Info("장 종료")
}

func (c *collector) OnMarketDoProcess(ctx context.Context) {
	if !c.opened {
		return
	}
	c.log.Info("장 운영중. 차트 정보 수집 시작")
	c.collect(ctx)
}

// collect는 차트 정보를 한 번 수집한다.
// TODO: 한국투자증권 API에서 받아 VictoriaMetrics에 기록한다.
func (c *collector) collect(context.Context) {
	c.log.Info("수집")
}
