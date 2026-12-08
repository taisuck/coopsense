package main

import (
	"strings"
	"testing"
	"time"

	"github.com/taisuck/coopsense/stock-agent/src/api"
	"github.com/taisuck/coopsense/stock-agent/src/kis"
)

func TestWriteQuoteMetrics(t *testing.T) {
	q := kis.Quote{
		Code:       "005930",
		Price:      kis.Field{Value: 71000, OK: true},
		Open:       kis.Field{Value: 70500, OK: true},
		High:       kis.Field{}, // 값 없음 → 건너뜀
		Low:        kis.Field{Value: 70000, OK: true},
		Volume:     kis.Field{Value: 12345678, OK: true},
		ChangeRate: kis.Field{Value: -1.25, OK: true},
	}
	var b strings.Builder
	writeQuoteMetrics(&b, api.Stock{Code: "005930", Name: "삼성전자"}, q, time.UnixMilli(1765152000000))

	want := `kr_stock_price{code="005930",name="삼성전자"} 71000 1765152000000
kr_stock_open{code="005930",name="삼성전자"} 70500 1765152000000
kr_stock_low{code="005930",name="삼성전자"} 70000 1765152000000
kr_stock_volume{code="005930",name="삼성전자"} 12345678 1765152000000
kr_stock_change_rate{code="005930",name="삼성전자"} -1.25 1765152000000
`
	if b.String() != want {
		t.Errorf("본문이 다릅니다\ngot:\n%s\nwant:\n%s", b.String(), want)
	}
}

func TestWriteQuoteMetricsEscapesLabel(t *testing.T) {
	var b strings.Builder
	writeQuoteMetrics(&b, api.Stock{Code: "1", Name: `a"b\c`}, kis.Quote{Price: kis.Field{Value: 1, OK: true}}, time.UnixMilli(0))

	if want := `kr_stock_price{code="1",name="a\"b\\c"} 1 0` + "\n"; b.String() != want {
		t.Errorf("got %q, want %q", b.String(), want)
	}
}
