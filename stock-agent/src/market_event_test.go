package main

import (
	"context"
	"slices"
	"testing"
	"time"
)

var testSchedule = MarketSchedule{Open: clock{9, 0}, Close: clock{15, 30}, Loc: kst}

// at은 2026-12-07(월)부터 day일 뒤의 KST 시각이다.
func at(day, hour, minute int) time.Time {
	return time.Date(2026, 12, 7+day, hour, minute, 0, 0, kst)
}

func TestIsOpen(t *testing.T) {
	cases := []struct {
		name string
		t    time.Time
		want bool
	}{
		{"장 시작 전", at(0, 8, 59), false},
		{"장 시작 시각", at(0, 9, 0), true},
		{"장 중", at(0, 12, 0), true},
		{"장 종료 시각", at(0, 15, 30), false},
		{"토요일", at(5, 12, 0), false},
		{"일요일", at(6, 12, 0), false},
		{"UTC로 준 장 중 시각", at(0, 12, 0).UTC(), true},
	}
	for _, c := range cases {
		if got := testSchedule.IsOpen(c.t); got != c.want {
			t.Errorf("%s: IsOpen(%v) = %v, want %v", c.name, c.t, got, c.want)
		}
	}
}

func TestNextEvent(t *testing.T) {
	cases := []struct {
		name        string
		now         time.Time
		wantAt      time.Time
		wantOpening bool
	}{
		{"장 시작 전이면 오늘 장 시작", at(0, 8, 0), at(0, 9, 0), true},
		{"장 중이면 오늘 장 종료", at(0, 10, 0), at(0, 15, 30), false},
		{"장 종료 시각이면 다음 날 장 시작", at(0, 15, 30), at(1, 9, 0), true},
		{"금요일 장 종료 후면 월요일 장 시작", at(4, 16, 0), at(7, 9, 0), true},
		{"토요일이면 월요일 장 시작", at(5, 9, 0), at(7, 9, 0), true},
	}
	for _, c := range cases {
		gotAt, gotOpening := testSchedule.NextEvent(c.now)
		if !gotAt.Equal(c.wantAt) || gotOpening != c.wantOpening {
			t.Errorf("%s: NextEvent(%v) = %v, %v; want %v, %v", c.name, c.now, gotAt, gotOpening, c.wantAt, c.wantOpening)
		}
	}
}

func TestParseClock(t *testing.T) {
	if got, err := parseClock("09:05"); err != nil || got != (clock{9, 5}) {
		t.Errorf("parseClock(\"09:05\") = %v, %v", got, err)
	}
	for _, s := range []string{"", "9시", "25:00", "09:60"} {
		if _, err := parseClock(s); err == nil {
			t.Errorf("parseClock(%q)가 오류를 돌려주지 않았습니다", s)
		}
	}
}

// recorder는 받은 이벤트를 순서대로 기록한다.
type recorder struct{ events []string }

func (r *recorder) OnMarketOpen(context.Context)      { r.events = append(r.events, "open") }
func (r *recorder) OnMarketClose(context.Context)     { r.events = append(r.events, "close") }
func (r *recorder) OnMarketDoProcess(context.Context) { r.events = append(r.events, "process") }

func TestRunMarketEventsOnStartAndStop(t *testing.T) {
	cases := []struct {
		name string
		now  time.Time
		want []string
	}{
		{"장 중에 시작", at(0, 10, 0), []string{"open", "process", "close"}},
		{"장 밖에서 시작", at(0, 20, 0), []string{"close", "close"}},
	}
	for _, c := range cases {
		now = func() time.Time { return c.now }
		ctx, cancel := context.WithCancel(context.Background())
		cancel() // 바로 종료시켜 시작·종료 이벤트만 본다.
		r := &recorder{}
		RunMarketEvents(ctx, testSchedule, time.Hour, r)
		if !slices.Equal(r.events, c.want) {
			t.Errorf("%s: events = %v, want %v", c.name, r.events, c.want)
		}
	}
	now = time.Now
}

func TestRunMarketEventsProcessEveryInterval(t *testing.T) {
	cases := []struct {
		name        string
		now         time.Time
		wantProcess bool
	}{
		{"장 중", at(0, 10, 0), true},
		{"장 밖", at(0, 20, 0), false},
	}
	for _, c := range cases {
		now = func() time.Time { return c.now }
		ctx, cancel := context.WithTimeout(context.Background(), 55*time.Millisecond)
		r := &recorder{}
		RunMarketEvents(ctx, testSchedule, 10*time.Millisecond, r)
		cancel()

		processes := 0
		for _, e := range r.events {
			if e == "process" {
				processes++
			}
		}
		if c.wantProcess && processes < 3 {
			t.Errorf("%s: process가 %d번만 불렸습니다: %v", c.name, processes, r.events)
		}
		if !c.wantProcess && processes != 0 {
			t.Errorf("%s: 장 밖인데 process가 불렸습니다: %v", c.name, r.events)
		}
		if last := r.events[len(r.events)-1]; last != "close" {
			t.Errorf("%s: 마지막 이벤트가 close가 아닙니다: %v", c.name, r.events)
		}
	}
	now = time.Now
}
