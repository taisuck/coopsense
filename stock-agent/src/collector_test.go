package main

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"strings"
	"testing"
	"time"
)

// fakeHoliday는 정해진 결과를 돌려주고 호출된 날짜를 기록한다.
type fakeHoliday struct {
	open  bool
	err   error
	dates []time.Time
}

func (f *fakeHoliday) IsOpenDay(_ context.Context, date time.Time) (bool, error) {
	f.dates = append(f.dates, date)
	return f.open, f.err
}

func newTestCollector(h openDayChecker) *collector {
	return newTestCollectorWithLog(h, io.Discard)
}

func newTestCollectorWithLog(h openDayChecker, w io.Writer) *collector {
	return &collector{log: slog.New(slog.NewTextHandler(w, nil)), holiday: h}
}

func TestCollectorChecksOpenDay(t *testing.T) {
	cases := []struct {
		name       string
		holiday    *fakeHoliday
		wantOpened bool
	}{
		{"개장일", &fakeHoliday{open: true}, true},
		{"휴장일", &fakeHoliday{open: false}, false},
		{"확인 실패", &fakeHoliday{err: errors.New("timeout")}, false},
	}
	for _, c := range cases {
		now = func() time.Time { return at(0, 9, 0) }
		col := newTestCollector(c.holiday)
		col.OnMarketOpen(context.Background())

		if col.opened != c.wantOpened {
			t.Errorf("%s: opened = %v, want %v", c.name, col.opened, c.wantOpened)
		}
		if len(c.holiday.dates) != 1 || c.holiday.dates[0].Format(dateLayoutForTest) != "20261207" {
			t.Errorf("%s: IsOpenDay 호출 날짜 = %v, want [2026-12-07]", c.name, c.holiday.dates)
		}
	}
	now = time.Now
}

const dateLayoutForTest = "20060102"

func TestCollectorOpenedResetOnClose(t *testing.T) {
	col := newTestCollector(&fakeHoliday{open: true})
	col.OnMarketOpen(context.Background())
	col.OnMarketClose(context.Background())
	if col.opened {
		t.Error("장 종료 뒤에도 opened가 true입니다")
	}
}

func TestCollectorProcessOnlyOnOpenDay(t *testing.T) {
	cases := []struct {
		name        string
		holiday     *fakeHoliday
		wantCollect int
	}{
		{"개장일이면 수집", &fakeHoliday{open: true}, 2},
		{"휴장일이면 수집하지 않음", &fakeHoliday{open: false}, 0},
		{"확인 실패면 수집하지 않음", &fakeHoliday{err: errors.New("timeout")}, 0},
	}
	for _, c := range cases {
		var buf bytes.Buffer
		col := newTestCollectorWithLog(c.holiday, &buf)
		col.OnMarketOpen(context.Background())
		col.OnMarketDoProcess(context.Background())
		col.OnMarketDoProcess(context.Background())

		if got := strings.Count(buf.String(), "msg=수집"); got != c.wantCollect {
			t.Errorf("%s: 수집 %d번, want %d\n%s", c.name, got, c.wantCollect, buf.String())
		}
	}
}
