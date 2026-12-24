# stock-agent

한국투자증권과 통신하여 주식 차트 정보를 수집하여 기록한다.

## 기술 스택

- go
- victoria metrics

## 명령어 (stock-agent 폴더 C:\workspace\coopsense\stock-agent 에서 실행)

```
go build ./...             # 전체 빌드
go run ./src -config config.yml -log-level debug
go vet ./...               # 정적 분석
gofmt -l .                 # 포맷되지 않은 파일 목록 (출력이 비어 있으면 정상)
gofmt -w .                 # 제자리에서 포맷 적용
go mod tidy                # import 변경 후 go.mod/go.sum 동기화
go test ./...              # 전체 테스트
go test -run '^TestName$' ./path/to/pkg   # 단일 테스트 실행
```

크로스 빌드(어느 OS에서든 상대 OS용 바이너리를 만들 수 있다. cgo를 쓰지 않는다):

```
scripts/build_linux.sh     scripts/build_windows.sh     # Linux 셸에서
scripts\build_linux.bat    scripts\build_windows.bat    # Windows cmd에서
```

## 구조

```
stock-agent/
├── go.mod
├── config.example.yml       #  설정 예시. 복사해서 config.yml로 쓴다 (config.yml은 커밋하지 않는다)
├── scripts/                 #  크로스 빌드 스크립트 (결과는 output/)
├── logs/                    #  날짜별 로그 파일 stockagent-YYYY-MM-DD.log (-log-dir로 변경, 커밋하지 않는다)
└── src/
    ├── main.go              #  앱의 시작. 설정·로거·클라이언트를 만들고 장 이벤트를 돌린다
    ├── collector.go         #  장 이벤트 처리. 개장일 확인, 수집 종목 받기, 종목별 현재가 조회 후 VictoriaMetrics 기록
    ├── metrics.go           #  시세를 Prometheus exposition 포맷(kr_stock_*)으로 변환
    ├── config.go            #  config.yml 읽기와 값 검사
    ├── market_event.go      #  장 시작시간과 장 종료 시간의 이벤트 핸들러, 장 중 interval마다 process 호출
    ├── api/                 #  coopsense 백엔드 API 클라이언트
    │   └── client.go        #  관심 주식 목록 (WatchlistStocks)
    ├── kis/                 #  한국투자증권 Open API 클라이언트
    │   ├── client.go        #  access token 발급·캐시, 공통 GET 요청
    │   ├── holiday.go       #  국내휴장일조회 (IsOpenDay)
    │   └── quote.go         #  주식 현재가 시세 (Quote)
    ├── vm/                  #  VictoriaMetrics 클라이언트 (package vmpush)
    │   └── client.go        #  Prometheus import 엔드포인트로 push, HTTP Basic 인증
    └── logging/             #  로그
        ├── logger.go        #  로거 생성 (콘솔 + 날짜별 파일)
        └── daily.go         #  로그 레벨 파싱, 날짜가 바뀌면 새 파일로 넘어가는 DailyFile
```

- 테스트 파일은 대상 파일 옆에 `{이름}_test.go`로 둔다.

## 환경 설정

- 형식은 YAML

```
kis:
  base_url: "https://openapi.koreainvestment.com:9443"  #
  app_key: "발급받은-appkey" #
  app_secret: "발급받은-appsecret" #
  token_cache_path: ".token_cache.json" # 발급한 access token 보관 위치. 재시작 후에도 재사용해 재발급 호출 제한을 피한다.
  timeout: 10s

market: # 장 운영 시간. KST(Asia/Seoul) 기준으로 해석한다.
  open: "09:00"
  close: "15:30"

collect: # 수집 주기
  interval: 30s

log:
  # debug | info | warn | error. 실행 시 -log-level 플래그를 주면 그 값이 우선한다.
  level: debug
  # 날짜(KST)별 로그 파일 stockagent-YYYY-MM-DD.log 를 이 디렉터리에 남긴다.
  dir: "logs"

api: # coopsense 백엔드. 장이 열린 날 수집할 종목(관심 주식)을 받아온다.
  url: "http://127.0.0.1:8000" # 기본 주소. /api/v1/watchlist/stocks 를 붙여 호출한다.
  timeout: 10s
  api_key: "발급받은-API-키" # 필수. watchlist:read 권한이 있는 API 키. 비어 있으면 실행되지 않는다. 키 주인의 관심 주식을 수집한다.

vm:
  url: "http://localhost:8428/api/v1/import/prometheus" # victoriametrics import 엔드포인트 전체 주소 (/api/v1/import/prometheus 까지)
  username: "" # victoriametrics username
  password: "" # victoriametrics password
  timeout: 10s

```

## 참고 문서

- openapi 스펙: @docs/openapi.yml
