package logging

import (
	"io"
	"log/slog"
	"os"
	"time"
)

// filePrefix는 로그 파일 이름 앞부분이다. 파일은 <dir>/stockagent-YYYY-MM-DD.log 가 된다.
const filePrefix = "stockagent"

// New는 level 이상의 로그를 콘솔(stderr)과 dir 아래 날짜별 파일에 함께 쓰는 로거를 만든다.
// 날짜는 loc 기준으로 바뀐다. 다 쓰고 나면 돌려받은 closer로 파일을 닫는다.
func New(level, dir string, loc *time.Location) (*slog.Logger, io.Closer, error) {
	lv, err := ParseLevel(level)
	if err != nil {
		return nil, nil, err
	}
	file, err := NewDailyFile(dir, filePrefix, loc)
	if err != nil {
		return nil, nil, err
	}
	return newLogger(io.MultiWriter(os.Stderr, file), lv), file, nil
}

func newLogger(w io.Writer, level slog.Level) *slog.Logger {
	return slog.New(slog.NewTextHandler(w, &slog.HandlerOptions{Level: level}))
}
