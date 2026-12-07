package main

import (
	"errors"
	"fmt"
	"os"
	"time"

	"gopkg.in/yaml.v3"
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
}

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
