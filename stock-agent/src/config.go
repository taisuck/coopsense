package main

import (
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"gopkg.in/yaml.v3"

	"github.com/taisuck/coopsense/stock-agent/src/logging"
)

// Config는 config.yml의 내용이다.
type Config struct {
	// 한국투자증권 Open API 접속 정보
	Kis struct {
		BaseURL        string        `yaml:"base_url"`
		AppKey         string        `yaml:"app_key"`
		AppSecret      string        `yaml:"app_secret"`
		TokenCachePath string        `yaml:"token_cache_path"`
		Timeout        time.Duration `yaml:"timeout"`
	} `yaml:"kis"`

	// 장 운영 시간. KST(Asia/Seoul) 기준으로 해석한다.
	Market struct {
		Open  string `yaml:"open"`
		Close string `yaml:"close"`
	} `yaml:"market"`

	// 수집 주기
	Collect struct {
		Interval time.Duration `yaml:"interval"`
	} `yaml:"collect"`

	// coopsense 백엔드 API. 수집할 종목(관심 주식)을 받아온다.
	API struct {
		URL     string        `yaml:"url"` // 백엔드 기본 주소. 예: http://127.0.0.1:8000
		Timeout time.Duration `yaml:"timeout"`
		APIKey  string        `yaml:"api_key"` // 관심 주식을 받아올 때 X-API-Key 헤더로 보낸다. watchlist:read 권한이 있어야 한다
	} `yaml:"api"`

	// VictoriaMetrics. 수집한 시세를 Prometheus import 엔드포인트로 보낸다.
	VM struct {
		URL      string        `yaml:"url"`      // 예: http://localhost:8428/api/v1/import/prometheus
		Username string        `yaml:"username"` // 비어 있지 않으면 HTTP Basic 인증을 붙인다
		Password string        `yaml:"password"`
		Timeout  time.Duration `yaml:"timeout"`
	} `yaml:"vm"`

	// 로그. 비어 있으면 기본값(level: info, dir: logs)을 쓴다.
	// 실행 시 -log-level, -log-dir 플래그를 주면 그 값이 우선한다.
	Log struct {
		Level string `yaml:"level"`
		Dir   string `yaml:"dir"`
	} `yaml:"log"`
}

// 로그 설정 기본값
const (
	defaultLogLevel = "info"
	defaultLogDir   = "logs"
)

// LoadConfig는 path의 YAML 설정 파일을 읽고 값을 검사한다.
func LoadConfig(path string) (*Config, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("설정 파일을 읽을 수 없습니다: %w", err)
	}
	var cfg Config
	if err := yaml.Unmarshal(data, &cfg); err != nil {
		return nil, fmt.Errorf("설정 파일 형식이 잘못되었습니다: %w", err)
	}
	if cfg.Log.Level == "" {
		cfg.Log.Level = defaultLogLevel
	}
	if cfg.Log.Dir == "" {
		cfg.Log.Dir = defaultLogDir
	}
	if err := cfg.validate(); err != nil {
		return nil, err
	}
	return &cfg, nil
}

func (c *Config) validate() error {
	if c.Kis.BaseURL == "" || c.Kis.AppKey == "" || c.Kis.AppSecret == "" {
		return errors.New("kis.base_url, kis.app_key, kis.app_secret은 반드시 있어야 합니다")
	}
	if c.Kis.Timeout <= 0 {
		return errors.New("kis.timeout은 0보다 커야 합니다")
	}
	if _, err := c.Schedule(); err != nil {
		return err
	}
	if c.API.URL == "" {
		return errors.New("api.url은 반드시 있어야 합니다")
	}
	if c.API.Timeout <= 0 {
		return errors.New("api.timeout은 0보다 커야 합니다")
	}
	if strings.TrimSpace(c.API.APIKey) == "" {
		return errors.New("api.api_key는 반드시 있어야 합니다 (watchlist:read 권한이 있는 API 키)")
	}
	if c.VM.URL == "" {
		return errors.New("vm.url은 반드시 있어야 합니다")
	}
	if c.VM.Timeout <= 0 {
		return errors.New("vm.timeout은 0보다 커야 합니다")
	}
	if _, err := logging.ParseLevel(c.Log.Level); err != nil {
		return fmt.Errorf("log.level: %w", err)
	}
	if c.Collect.Interval <= 0 {
		return errors.New("collect.interval은 0보다 커야 합니다")
	}
	return nil
}

// Schedule은 market 설정을 장 운영 일정으로 바꾼다.
func (c *Config) Schedule() (MarketSchedule, error) {
	open, err := parseClock(c.Market.Open)
	if err != nil {
		return MarketSchedule{}, fmt.Errorf("market.open: %w", err)
	}
	closeAt, err := parseClock(c.Market.Close)
	if err != nil {
		return MarketSchedule{}, fmt.Errorf("market.close: %w", err)
	}
	if !open.before(closeAt) {
		return MarketSchedule{}, errors.New("market.open은 market.close보다 앞서야 합니다")
	}
	return MarketSchedule{Open: open, Close: closeAt, Loc: kst}, nil
}
