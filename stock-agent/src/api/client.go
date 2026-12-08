// Package api는 coopsense 백엔드 API 클라이언트다.
//
// 경로와 응답 형식은 docs/openapi.yml 기준이다.
package api

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

const watchlistPath = "/api/v1/watchlist/stocks"

// Stock은 관심 주식 하나다. (docs/openapi.yml의 Stock)
type Stock struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Code string `json:"code"`
}

// Client는 coopsense 백엔드를 호출한다.
type Client struct {
	baseURL string
	apiKey  string
	http    *http.Client
}

// New는 Client를 만든다. baseURL은 백엔드 기본 주소(예: http://127.0.0.1:8000)다.
// apiKey가 비어 있지 않으면 요청마다 X-API-Key 헤더로 보낸다.
func New(baseURL, apiKey string, timeout time.Duration) *Client {
	return &Client{
		baseURL: strings.TrimRight(baseURL, "/"),
		apiKey:  apiKey,
		http:    &http.Client{Timeout: timeout},
	}
}

// WatchlistStocks는 관심 주식 목록을 받아온다.
// 로그인하지 않은 요청이므로 백엔드는 기본 사용자의 목록을 돌려준다.
func (c *Client) WatchlistStocks(ctx context.Context) ([]Stock, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+watchlistPath, nil)
	if err != nil {
		return nil, fmt.Errorf("관심 주식 요청 생성 실패: %w", err)
	}
	req.Header.Set("accept", "application/json")
	if c.apiKey != "" {
		req.Header.Set("X-API-Key", c.apiKey)
	}

	resp, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("관심 주식 요청 실패: %w", err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("관심 주식 응답 읽기 실패: %w", err)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("관심 주식 조회 실패 (HTTP %d): %s", resp.StatusCode, truncate(body))
	}

	var stocks []Stock
	if err := json.Unmarshal(body, &stocks); err != nil {
		return nil, fmt.Errorf("관심 주식 응답 파싱 실패: %w", err)
	}
	return stocks, nil
}

func truncate(b []byte) string {
	const max = 300
	if len(b) > max {
		return string(b[:max]) + "..."
	}
	return string(b)
}
