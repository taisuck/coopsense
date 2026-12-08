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

	"github.com/taisuck/coopsense/stock-agent/src/api"
	"github.com/taisuck/coopsense/stock-agent/src/kis"
	"github.com/taisuck/coopsense/stock-agent/src/logging"
	vmpush "github.com/taisuck/coopsense/stock-agent/src/vm"
)

func main() {
	configPath := flag.String("config", "config.yml", "설정 파일 경로")
	logLevel := flag.String("log-level", "", "로그 레벨 (debug, info, warn, error). 주면 config.yml의 log.level보다 우선한다")
	logDir := flag.String("log-dir", "", "로그 파일 폴더. 주면 config.yml의 log.dir보다 우선한다")
	flag.Parse()

	if err := run(*configPath, *logLevel, *logDir); err != nil {
		fmt.Fprintln(os.Stderr, "stock-agent:", err)
		os.Exit(1)
	}
}

func run(configPath, logLevel, logDir string) error {
	// 로거는 설정의 log 값으로 만들므로 설정을 먼저 읽는다. 설정 오류는 main이 stderr로 알린다.
	cfg, err := LoadConfig(configPath)
	if err != nil {
		return err
	}
	if logLevel == "" {
		logLevel = cfg.Log.Level
	}
	if logDir == "" {
		logDir = cfg.Log.Dir
	}

	logger, logFile, err := logging.New(logLevel, logDir, kst)
	if err != nil {
		return err
	}
	defer logFile.Close()
	slog.SetDefault(logger)

	schedule, _ := cfg.Schedule() // LoadConfig에서 이미 검사했다.

	// 	// Ctrl+C나 SIGTERM을 받으면 ctx가 취소되어 작업을 멈춘다.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	logger.Info("stock-agent 시작",
		"config", configPath,
		"market_open", cfg.Market.Open,
		"market_close", cfg.Market.Close,
		"interval", cfg.Collect.Interval,
		"log_level", logLevel,
		"log_dir", logDir,
		"vm_url", cfg.VM.URL)
	kisClient := kis.New(cfg.Kis.BaseURL, cfg.Kis.AppKey, cfg.Kis.AppSecret, cfg.Kis.TokenCachePath, cfg.Kis.Timeout)
	apiClient := api.New(cfg.API.URL, cfg.API.APIKey, cfg.API.Timeout)
	vmClient := vmpush.New(cfg.VM.URL, cfg.VM.Timeout)
	if cfg.VM.Username != "" {
		vmClient.WithBasicAuth(cfg.VM.Username, cfg.VM.Password)
	}
	RunMarketEvents(ctx, schedule, cfg.Collect.Interval, &collector{
		log:      logger,
		holiday:  kisClient,
		quotes:   kisClient,
		stocks:   apiClient,
		metrics:  vmClient,
		quoteGap: kisQuoteGap,
	})
	logger.Info("stock-agent 종료")
	return nil
}
