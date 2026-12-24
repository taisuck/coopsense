package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func writeConfig(t *testing.T, body string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "config.yml")
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestLoadConfig(t *testing.T) {
	cfg, err := LoadConfig("../config.example.yml")
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Market.Open != "09:00" || cfg.Market.Close != "15:30" || cfg.Collect.Interval != 30*time.Second {
		t.Errorf("설정 값이 다릅니다: %+v", cfg)
	}
}

func TestLoadConfigLogDefaults(t *testing.T) {
	cfg, err := LoadConfig(writeConfig(t, baseYAML+validMarketYAML))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Log.Level != "info" || cfg.Log.Dir != "logs" {
		t.Errorf("log 기본값이 다릅니다: %+v", cfg.Log)
	}
}

func TestLoadConfigLog(t *testing.T) {
	cfg, err := LoadConfig(writeConfig(t, baseYAML+validMarketYAML+"log: {level: debug, dir: out/logs}\n"))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Log.Level != "debug" || cfg.Log.Dir != "out/logs" {
		t.Errorf("log 값이 다릅니다: %+v", cfg.Log)
	}
}

// validMarketYAML은 검사를 통과하는 market, collect 설정이다.
const validMarketYAML = "market: {open: \"09:00\", close: \"15:30\"}\ncollect: {interval: 30s}\n"

// kisAPIYAML은 검사를 통과하는 kis, api 설정이다.
const kisAPIYAML = "kis: {base_url: \"http://kis\", app_key: k, app_secret: s, timeout: 10s}\napi: {url: \"http://api\", timeout: 5s, api_key: key}\n"

// baseYAML은 검사를 통과하는 kis, api, vm 설정이다.
const baseYAML = kisAPIYAML + "vm: {url: \"http://vm/api/v1/import/prometheus\", timeout: 5s}\n"

func TestLoadConfigInvalid(t *testing.T) {
	cases := map[string]string{
		"kis 없음": "market: {open: \"09:00\", close: \"15:30\"}\ncollect: {interval: 30s}\n",

		"kis timeout 없음": "kis: {base_url: \"http://kis\", app_key: k, app_secret: s}\nmarket: {open: \"09:00\", close: \"15:30\"}\ncollect: {interval: 30s}\n",

		"시각 형식": baseYAML + "market: {open: \"9시\", close: \"15:30\"}\ncollect: {interval: 30s}\n",

		"시작이 종료보다 늦음": baseYAML + "market: {open: \"16:00\", close: \"15:30\"}\ncollect: {interval: 30s}\n",

		"주기 없음": baseYAML + "market: {open: \"09:00\", close: \"15:30\"}\n",

		"api url 없음": "kis: {base_url: \"http://kis\", app_key: k, app_secret: s, timeout: 10s}\napi: {timeout: 5s, api_key: key}\n" + validMarketYAML,

		"api timeout 없음": "kis: {base_url: \"http://kis\", app_key: k, app_secret: s, timeout: 10s}\napi: {url: \"http://api\", api_key: key}\n" + validMarketYAML,

		"vm url 없음": kisAPIYAML + "vm: {timeout: 5s}\n" + validMarketYAML,

		"vm timeout 없음": kisAPIYAML + "vm: {url: \"http://vm\"}\n" + validMarketYAML,

		"로그 레벨 오류": baseYAML + validMarketYAML + "log: {level: trace}\n",
	}
	for name, body := range cases {
		if _, err := LoadConfig(writeConfig(t, body)); err == nil {
			t.Errorf("%s: 오류를 돌려주지 않았습니다", name)
		}
	}
	for _, key := range []string{"", "api_key: \"\"", "api_key: \" \""} {
		body := strings.Replace(baseYAML+validMarketYAML, "api_key: key", key, 1)
		if _, err := LoadConfig(writeConfig(t, body)); err == nil || !strings.Contains(err.Error(), "api.api_key") {
			t.Errorf("api_key 없음(%q): %v", key, err)
		}
	}
	if _, err := LoadConfig(filepath.Join(t.TempDir(), "none.yml")); err == nil || !strings.Contains(err.Error(), "읽을 수 없습니다") {
		t.Errorf("없는 파일: %v", err)
	}
}
