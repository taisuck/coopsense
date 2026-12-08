package main

import (
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/taisuck/coopsense/stock-agent/src/api"
	"github.com/taisuck/coopsense/stock-agent/src/kis"
)

// metricPrefix는 시세 metric 이름 앞에 붙는다.
const metricPrefix = "kr_stock_"

// labelEscaper는 Prometheus exposition 포맷의 label 값에서 특수 문자를 escape한다.
var labelEscaper = strings.NewReplacer(`\`, `\\`, `"`, `\"`, "\n", `\n`)

// writeQuoteMetrics는 시세 하나를 Prometheus exposition 포맷 줄로 b에 쓴다.
//
//	kr_stock_price{code="005930",name="삼성전자"} 70000 1765152000000
//
// 값이 없는 필드(Field.OK == false)는 0으로 기록하지 않고 건너뛴다.
func writeQuoteMetrics(b *strings.Builder, s api.Stock, q kis.Quote, at time.Time) {
	labels := fmt.Sprintf(`{code="%s",name="%s"}`, labelEscaper.Replace(s.Code), labelEscaper.Replace(s.Name))
	ts := strconv.FormatInt(at.UnixMilli(), 10)

	for _, m := range []struct {
		name string
		f    kis.Field
	}{
		{"price", q.Price},
		{"open", q.Open},
		{"high", q.High},
		{"low", q.Low},
		{"volume", q.Volume},
		{"change_rate", q.ChangeRate},
	} {
		if !m.f.OK {
			continue
		}
		b.WriteString(metricPrefix + m.name + labels + " " + strconv.FormatFloat(m.f.Value, 'f', -1, 64) + " " + ts + "\n")
	}
}
