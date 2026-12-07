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

// kisYAML은 검사를 통과하는 kis 설정이다.
const kisYAML = "kis: {base_url: \"http://kis\", app_key: k, app_secret: s, timeout: 10s}\n"

func TestLoadConfigInvalid(t *testing.T) {
	cases := map[string]string{
		"kis 없음": "market: {open: \"09:00\", close: \"15:30\"}\ncollect: {interval: 30s}\n",

		"kis timeout 없음": "kis: {base_url: \"http://kis\", app_key: k, app_secret: s}\nmarket: {open: \"09:00\", close: \"15:30\"}\ncollect: {interval: 30s}\n",

		"시각 형식": kisYAML + "market: {open: \"9시\", close: \"15:30\"}\ncollect: {interval: 30s}\n",

		"시작이 종료보다 늦음": kisYAML + "market: {open: \"16:00\", close: \"15:30\"}\ncollect: {interval: 30s}\n",

		"주기 없음": kisYAML + "market: {open: \"09:00\", close: \"15:30\"}\n",
	}
	for name, body := range cases {
		if _, err := LoadConfig(writeConfig(t, body)); err == nil {
			t.Errorf("%s: 오류를 돌려주지 않았습니다", name)
		}
	}
	if _, err := LoadConfig(filepath.Join(t.TempDir(), "none.yml")); err == nil || !strings.Contains(err.Error(), "읽을 수 없습니다") {
		t.Errorf("없는 파일: %v", err)
	}
}
