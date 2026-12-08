package api

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestWatchlistStocks(t *testing.T) {
	var gotPath, gotKey string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath, gotKey = r.URL.Path, r.Header.Get("X-API-Key")
		w.Write([]byte(`[{"id":"1","name":"삼성전자","code":"005930"},{"id":"2","name":"SK하이닉스","code":"000660"}]`))
	}))
	defer srv.Close()

	stocks, err := New(srv.URL+"/", "secret", time.Second).WatchlistStocks(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if gotPath != "/api/v1/watchlist/stocks" {
		t.Errorf("path = %q", gotPath)
	}
	if gotKey != "secret" {
		t.Errorf("X-API-Key = %q", gotKey)
	}
	want := []Stock{{"1", "삼성전자", "005930"}, {"2", "SK하이닉스", "000660"}}
	if len(stocks) != len(want) || stocks[0] != want[0] || stocks[1] != want[1] {
		t.Errorf("stocks = %+v, want %+v", stocks, want)
	}
}

func TestWatchlistStocksWithoutAPIKey(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := r.Header["X-Api-Key"]; ok {
			t.Error("api_key가 비어 있는데 X-API-Key 헤더를 보냈습니다")
		}
		w.Write([]byte(`[]`))
	}))
	defer srv.Close()

	if _, err := New(srv.URL, "", time.Second).WatchlistStocks(context.Background()); err != nil {
		t.Fatal(err)
	}
}

func TestWatchlistStocksHTTPError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
		w.Write([]byte(`{"detail":"로그인이 필요합니다."}`))
	}))
	defer srv.Close()

	if _, err := New(srv.URL, "", time.Second).WatchlistStocks(context.Background()); err == nil {
		t.Error("401 응답에 오류가 없습니다")
	}
}
