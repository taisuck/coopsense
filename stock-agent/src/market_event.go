package main

import (
	"context"
	"fmt"
	"time"
	_ "time/tzdata" // OS에 시간대 정보가 없어도(Windows 등) Asia/Seoul을 쓸 수 있게 넣는다.
)

// kst는 장 운영 시간을 해석하는 시간대다.
var kst = mustLoadLocation("Asia/Seoul")

func mustLoadLocation(name string) *time.Location {
	loc, err := time.LoadLocation(name)
	if err != nil {
		panic(err)
	}
	return loc
}

// clock은 하루 중의 시각(시:분)이다.
type clock struct{ hour, minute int }

// parseClock은 "09:00" 형식의 문자열을 읽는다.
func parseClock(s string) (clock, error) {
	t, err := time.Parse("15:04", s)
	if err != nil {
		return clock{}, fmt.Errorf("시각은 HH:MM 형식이어야 합니다: %q", s)
	}
	return clock{t.Hour(), t.Minute()}, nil
}

func (c clock) before(o clock) bool {
	return c.hour*60+c.minute < o.hour*60+o.minute
}

// on은 day와 같은 날짜의 이 시각을 돌려준다.
func (c clock) on(day time.Time) time.Time {
	y, m, d := day.Date()
	return time.Date(y, m, d, c.hour, c.minute, 0, 0, day.Location())
}

// MarketSchedule은 장 운영 일정이다. 평일에만 장이 열린다.
// 공휴일은 아직 고려하지 않는다.
type MarketSchedule struct {
	Open, Close clock
	Loc         *time.Location
}

func isWeekday(t time.Time) bool {
	wd := t.Weekday()
	return wd != time.Saturday && wd != time.Sunday
}

// IsOpen은 t에 장이 열려 있는지 알려준다. 시작 시각은 포함하고 종료 시각은 포함하지 않는다.
func (s MarketSchedule) IsOpen(t time.Time) bool {
	t = t.In(s.Loc)
	if !isWeekday(t) {
		return false
	}
	return !t.Before(s.Open.on(t)) && t.Before(s.Close.on(t))
}

// NextEvent는 now 이후 처음 오는 장 시작 또는 장 종료 시각을 돌려준다.
// opening이 true면 장 시작, false면 장 종료다.
func (s MarketSchedule) NextEvent(now time.Time) (at time.Time, opening bool) {
	now = now.In(s.Loc)
	if s.IsOpen(now) {
		return s.Close.on(now), false
	}
	for d := 0; d <= 7; d++ {
		day := now.AddDate(0, 0, d)
		if !isWeekday(day) {
			continue
		}
		if open := s.Open.on(day); open.After(now) {
			return open, true
		}
	}
	panic("다음 장 시작 시각을 찾지 못했습니다") // 평일이 있는 한 오지 않는다.
}

// MarketEventHandler는 장 시작과 장 종료 때, 그리고 장 운영 시간 동안 interval마다 불린다.
// 모든 메서드는 같은 고루틴에서 차례로 불리므로 서로 겹치지 않는다.
type MarketEventHandler interface {
	OnMarketOpen(ctx context.Context)
	OnMarketClose(ctx context.Context)
	// OnMarketDoProcess는 장이 열리면 바로 한 번, 그 뒤 장이 닫힐 때까지 interval마다 불린다.
	// 처리가 interval보다 오래 걸리면 밀린 호출은 건너뛴다.
	OnMarketDoProcess(ctx context.Context)
}

// now는 현재 시각이다. 테스트에서 바꿔 끼운다.
var now = time.Now

// RunMarketEvents는 ctx가 끝날 때까지 장 시작·종료 시각마다 handler를 부르고,
// 장 운영 시간 동안에는 interval마다 OnMarketDoProcess를 부른다.
// 장 시작·종료 시각이 아니더라도 프로그램 시작과 종료 때 이벤트를 발생시킨다.
//   - 시작할 때: 장이 열려 있으면 OnMarketOpen, 닫혀 있으면 OnMarketClose
//   - 종료할 때(ctx가 끝나면): 항상 OnMarketClose
func RunMarketEvents(ctx context.Context, s MarketSchedule, interval time.Duration, h MarketEventHandler) {
	// tick은 장이 열려 있을 때만 값이 오고, 닫혀 있으면 nil이라 select에서 선택되지 않는다.
	var ticker *time.Ticker
	var tick <-chan time.Time
	startProcess := func() {
		ticker = time.NewTicker(interval)
		tick = ticker.C
		h.OnMarketDoProcess(ctx)
	}
	stopProcess := func() {
		if ticker != nil {
			ticker.Stop()
			ticker, tick = nil, nil
		}
	}
	defer stopProcess()

	if s.IsOpen(now()) {
		h.OnMarketOpen(ctx)
		startProcess()
	} else {
		h.OnMarketClose(ctx)
	}
	for {
		// 다음 이벤트 시각은 이벤트가 일어날 때까지 다시 계산하지 않는다.
		// 처리 중에 종료 시각이 지나도 장 종료 이벤트를 건너뛰지 않기 위해서다.
		at, opening := s.NextEvent(now())
		timer := time.NewTimer(at.Sub(now()))
	wait:
		for {
			select {
			case <-ctx.Done():
				timer.Stop()
				stopProcess()
				// ctx는 이미 끝났으므로 취소되지 않은 ctx를 넘겨 정리할 수 있게 한다.
				h.OnMarketClose(context.WithoutCancel(ctx))
				return
			case <-tick:
				if now().Before(at) {
					h.OnMarketDoProcess(ctx)
				}
			case <-timer.C:
				break wait
			}
		}
		if opening {
			h.OnMarketOpen(ctx)
			startProcess()
		} else {
			stopProcess()
			h.OnMarketClose(ctx)
		}
	}
}
