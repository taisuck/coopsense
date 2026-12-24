# 시세 조회 설계 (VictoriaMetrics)

stock-agent가 VictoriaMetrics(이하 VM)에 쌓은 시세를 API가 읽는 방법이다 (#65). 요청과 응답의 원본은 `docs/openapi.yml`의 tag `stock-prices`다. MongoDB 스키마 변경은 없다.

표기: **[코드]** 저장소에서 확인함 / **[문서]** VM의 공개된 동작으로 알고 있으나 이번에 원문이나 서버와 대조하지 않음 / **[추정]** 근거가 약함. 시험용 VM(v1.159.0)으로 확인한 결과는 9장에 있다.

## 1. 위치와 설정

| 파일 | 역할 |
| ---- | ---- |
| `app/routers/stock_prices/router.py` | prefix `/stock-prices`, tag `stock-prices`. `CurrentUserDep` 사용 |
| `.../dependencies.py` | `base_date` 검증 (`get_base_date`, `BaseDateDep`, 8장) |
| `.../schemas.py` | 응답 모델, `StockPriceCode`, `StockPricePeriod` |
| `.../service.py` | 관심 종목 확인, 범위 계산, 시각 축, `partial`, `delayed` |
| `.../repository.py` | 쿼리 조립과 VM 호출 (`httpx.AsyncClient`), 응답 파싱 |

관심 종목은 기존 `WatchlistRepository.list_by_user(user.id)`로 읽는다. `code`가 null인 항목은 뺀다.

`app/core/config.py`와 `app/.env.example`에 있는 키:

```
# VictoriaMetrics 조회 (#65). 기본 주소만 적는다 (stock-agent의 vm.url과 달리 /api/v1/import/prometheus를 붙이지 않는다)
VM_URL=http://localhost:8428
# HTTP Basic 계정. 비우면 인증 없이 호출한다. 주소 안에 계정을 넣지 않는다.
VM_USERNAME=
VM_PASSWORD=
# 시세 API 요청 하나가 VM을 기다리는 전체 시간(초). 넘으면 503
VM_TIMEOUT_SECONDS=5
# 장 시작·종료 시각 (KST, HH:MM). stock-agent의 market.open/close와 같아야 한다.
STOCK_MARKET_OPEN=09:00
STOCK_MARKET_CLOSE=15:30
```

- 타입: `vm_timeout_seconds`는 `float`(gt=0), 장 시각은 `datetime.time`. 시작 < 종료이고 차이가 **500분 이하**인지 검증한다 (1분 간격 500지점 상한 보장).
- `VM_URL`에 `@`가 있으면 계정이 든 주소로 보고 **앱 시작을 막는다** (`VmUrlError`). 오류 메시지에 입력값은 넣지 않는다. 계정은 `VM_USERNAME`, `VM_PASSWORD`에 적는다.
- `VM_URL` 끝의 `/`는 떼고 쓴다. 앱 시작 때 VM에 접속하지 않는다.
- KST는 `timezone(timedelta(hours=9))` 고정 오프셋을 쓴다 (`app/core/logger.py`와 같은 이유).

## 2. VM 호출 공통 규칙

- `POST {VM_URL}/api/v1/query`와 `POST {VM_URL}/api/v1/query_range`만 쓴다. 인자는 form 본문으로 보낸다 (URL 길이 제한을 피하고 쿼리가 요청 로그에 남지 않는다). `export`는 1년 원본 전체를 받아야 해서 쓰지 않는다.
- 모든 호출에 `nocache=1`과 `timeout={VM_TIMEOUT_SECONDS}s`를 붙인다. `nocache=1`이 없으면 **[문서]** 50지점 이상의 범위 조회에서 start/end를 step의 배수(UTC 기준)로 옮긴다. 1일 간격이면 칸 경계가 KST 0시가 아닌 09:00이 된다. 즉시 조회도 최신 약 30초(`-search.latencyOffset`)를 뒤로 밀 수 있다.
- API 요청 하나의 모든 호출을 `asyncio.timeout(VM_TIMEOUT_SECONDS)` 하나로 감싼다.
- 연결 실패, 시간 초과, 2xx가 아닌 응답(VM의 401 포함), JSON이 아니거나 `status != "success"`인 응답, 결과 모양이 다른 응답(필드나 필요한 라벨이 없음, 시각이 범위를 벗어남)이면 `ServiceUnavailableError`(503). 원인은 로그에만 남기고 비밀번호는 남기지 않는다.
- 즉시 조회의 `time`은 초 단위로 올림한다. 내림하면 방금 들어온 표본(소수 초)이 빠질 수 있다.
- 쿼리에는 형식 검사를 통과한 코드만 넣는다. 코드 문자가 `[0-9A-Z]`뿐이라 정규식 이스케이프가 필요 없다. 코드가 0개면 호출하지 않는다 (`code=~""`는 의도와 다른 시계열을 찾는다).

### 빈 지점을 채우지 않는 방법

`kr_stock_price{...}`처럼 구간 없이 조회하면 VM이 직전 값으로 빈 지점을 채운다. 그래서 항상 구간을 명시한 `last_over_time(m[간격])`을 쓴다.

- **[문서]** 구간은 `(T-간격, T]`이고, 그 안에 표본이 없으면 값이 없다. 구간을 명시하면 자동으로 넓히지 않는다.
- **[문서]** 값이 없는 지점은 응답의 `values`에서 빠진다. API가 그 칸을 null로 둔다.
- `tlast_over_time(m[간격])`은 그 구간 마지막 표본의 유닉스 시각(초, 소수 포함)이다.

### 같은 코드의 시계열 합치기

종목명이 바뀌면 `(code, name)`별로 시계열이 나뉜다 **[코드]**. `max by (code)`로 합치면 더 비싼 옛 값이 나올 수 있으므로, 값과 시각을 시계열별로 받아 API에서 **시각이 가장 늦은 쪽의 값**을 고른다. 짝은 `(code, name)`으로 맞춘다. 최고·최저·첫 시각·마지막 시각은 `by (code)`로 합쳐도 정확하다.

## 3. 최근 시세 (`GET /stock-prices/latest`)

`S`는 `{code=~"005930|000660"}`, `W`는 `14d`, `time`은 지금(초 단위 올림)이다. `/api/v1/query` 한 번으로 받는다.

```
union(
  label_set(last_over_time(kr_stock_price S [W]),        "stat", "price"),
  label_set(tlast_over_time(kr_stock_price S [W]),       "stat", "price_at"),
  label_set(last_over_time(kr_stock_change_rate S [W]),  "stat", "rate"),
  label_set(tlast_over_time(kr_stock_change_rate S [W]), "stat", "rate_at")
)
```

1. 코드마다 `price_at`이 가장 큰 시계열의 `price`를 쓴다. `rate`는 **같은 시계열**이고 `rate_at == price_at`(ms로 반올림해 비교)일 때만 쓰고, 아니면 null이다.
2. 14일 안에 값이 없는 코드만 모아 `W=400d`로 한 번 더 조회한다. 14일은 가장 긴 연휴를 덮고, 400일은 1년 기간보다 길다. 수집한 적이 없는 코드는 시계열이 없어 비용이 거의 없다.
3. 그래도 없으면 `price`, `change_rate`, `collected_at`이 모두 null이다. 오래전에 수집이 끝난 종목은 마지막 값과 그때의 시각이 그대로 나온다.
4. `as_of = max(collected_at)`.

**호출 횟수**: 코드를 100개씩 나눈다. 쿼리 하나가 약 4KB로 **[문서]** `-search.maxQueryLen` 기본값 16KB 안이다. 관심 종목 100개 이하면 1~2회와 아래 지연 확인 1회이고, 나눈 묶음은 함께(`gather`) 보낸다.

**`delayed`**: 평일이고 `시작+5분 <= now < 종료`일 때만 아래를 함께 조회한다. `X`는 오늘 0시(KST)부터 지금까지의 초다. 코드 조건 없이 수집 중인 전체 종목을 본다.

```
max(tlast_over_time(kr_stock_price[Xs]))
```

`delayed = as_of is not None and 결과가 있음(오늘 수집함) and now - 결과 > 5분`. 휴장일에는 결과가 없어 false다.

관심 종목이 없으면 VM을 호출하지 않고 `as_of=null, delayed=false, items=[]`로 200을 돌려준다.

## 4. 기간별 시세의 범위와 격자

기준일을 `D`(KST 날짜)라 하면 (`base_date`가 없으면 오늘):

| period | 시작일 `F` | 끝일 `E` | step | 하루 칸 수 | 최대 지점 |
| ------ | ---------- | -------- | ---- | ---------- | --------- |
| `1d` | 최근 거래일 | `F` | 60s | 390 | 390 |
| `1w` | `D-6일` | `D` | 600s | 39 | 273 |
| `1m` | `(D-1개월)+1일` | `D` | 3600s | 7 | 217 |
| `3m` | `(D-3개월)+1일` | `D` | 86400s | 1 | 92 |
| `1y` | `(D-1년)+1일` | `D` | 86400s | 1 | 366 |

- 최대 지점은 주말까지 넣어 센 값이다. 달을 뺄 때 그 날짜가 없으면 그 달의 말일로 한다 (3/31 → 2/28, 시작일 3/1).
- **최근 거래일**: `max(tlast_over_time(kr_stock_price S [14d]))`의 KST 날짜. 없으면 `400d`로 다시 찾고, 그래도 없으면 `times=[]`로 끝낸다.
- **1분·10분·1시간**: `start = F의 장 시작 + step`, `end = E의 장 시작 + K*step`, `K = ceil((종료-시작)/step)`. step이 24시간의 약수라 모든 날의 칸이 `장 시작 + k*step`(k=1..K)에 떨어진다. 09:00 칸은 만들지 않는다. 장 시간 밖의 지점은 API가 버린다.
- 1시간 간격의 마지막 지점은 16:00(구간 15:00~16:00)이고, 응답에서는 15:30으로 적는다.
- **1일**: `start = (F+1일) 00:00 KST`, `end = (E+1일) 00:00 KST`. 지점 `T`는 `T-1일` 날짜의 하루 전체이며 `last_over_time`이 곧 그날 마지막 값이다.
- 진행 중인 칸은 `end`가 미래가 된다. VM이 미래 지점도 계산하는 것을 시험용 VM으로 확인했다 (9장 V4).

### 과거 기준일 (`base_date`, #83)

`base_date`가 없거나 오늘이면 `D=오늘`이고 **두 경우의 쿼리와 시각이 완전히 같다**. `D < 오늘`이면 아래처럼 된다.

| 조회 | 현재 기준 (없음, 오늘) | 과거 기준일 |
| ---- | ---------------------- | ----------- |
| 최근 거래일 (`1d`)의 `time` | `min((D+1일) 00:00, now)`. 오늘이라서 now가 된다 | 같은 식. 과거라서 `(D+1일) 00:00`이 된다 |
| 통계의 `time` | `min((E+1일) 00:00, now)` | 같은 식. 과거라서 `(E+1일) 00:00`이 된다 |
| 칸의 `start`, `end` | 위의 표 | 같은 식 |

- 자정 경계는 지금과 같은 `(0시, 다음 날 0시]`다. VM 구간이 끝을 포함하므로 다음 날 0시 **정각**의 표본만 기준일에 들어갈 수 있으나, stock-agent는 장 중에만 수집하므로 그런 표본은 없다. 경계를 1ms 당기는 방법은 소수 초 처리를 VM으로 확인해야 하고 얻는 것이 없어 쓰지 않는다.
- 최근 거래일은 `tlast`의 KST 날짜와 `D` 중 이른 쪽으로 한다. 0시 정각의 표본이 있더라도 기준일 다음 날의 차트가 나오지 않게 한다.
- 쿼리 수는 늘지 않는다 (`1d` 최대 5회, 나머지 3회). `delayed`는 최근 시세에만 있으므로 기준일과 관계없다.
- 응답에 기준일을 더하지 않는다. 클라이언트가 요청 값으로 안다.

## 5. 기간별 시세의 쿼리

아래 세 호출을 동시에 보낸다 (`1d`는 최근 거래일 조회가 먼저라 최대 5회, 나머지는 3회). 종목은 최대 4개라 나누지 않는다.

```
# query_range (start, end, step은 4장)
last_over_time(kr_stock_price S [step])
tlast_over_time(kr_stock_price S [step])

# query: time = min((E+1일) 00:00, now)을 초 단위로 올림, R = time - (F일 00:00)의 초
union(
  label_set(max(max_over_time(kr_stock_price S [Rs])) by (code),     "stat", "high"),
  label_set(min(min_over_time(kr_stock_price S [Rs])) by (code),     "stat", "low"),
  label_set(min(tfirst_over_time(kr_stock_price S [Rs])) by (code),  "stat", "first_at"),
  label_set(max(tlast_over_time(kr_stock_price S [Rs])) by (code),   "stat", "last_at"),
  label_set(sum(count_over_time(kr_stock_price S [10d] offset Rs)) by (code), "stat", "before")
)
```

`before`는 범위 시작 전 10일의 표본 수다. `1d`에서는 쓰지 않으므로 뺀다.

## 6. 시각 축 만들기

```
1. cell[code][T] = (값, 표본 시각)   # 두 범위 조회를 (code, name, T)로 짝짓고, 같은 (code, T)는 표본 시각이 늦은 쪽
                                      # 한쪽 조회에만 있는 칸은 버린다 (두 호출 사이에 새 표본이 들어온 경우)
2. 장 시간 밖의 T를 버린다 (1일 간격은 해당 없음)
3. 자료가 있는 날 = 어느 종목이든 칸이 하나라도 있는 날    # 나머지 날은 축에 넣지 않는다 (휴장 접기)
4. 축 = 자료가 있는 날마다 k=1..K 칸을 모두 이어 붙인 것   # 값이 없는 칸도 남긴다 (장 중 누락 = null)
5. 축의 맨 앞과 맨 뒤에서 모든 종목이 null인 칸을 뺀다     # 수집 시작 전, 아직 오지 않은 시각
6. 칸의 표시 시각
   - 1일 간격: 그 칸의 표본 시각 중 최댓값
   - 그 밖: min(T, 그날 장 종료). 축의 마지막 칸만 min(T, 그날 장 종료, 그 칸의 표본 시각 최댓값)
7. prices = 축의 T마다 cell[code]의 값 또는 null
```

- 시각을 초 단위로 자르지 않는다. 14:20:00.300의 표본을 14:20:00으로 자르면 앞 칸과 겹친다.
- 장 종료를 넘겨 기록된 표본(15:30:05 등)은 1분·10분 축에서 빠지지만 `last_at`, 최고·최저, 최근 시세에는 들어간다.
- 결과가 500지점을 넘으면 설정 검증이 깨진 것이다. 잘라서 돌려주지 말고 테스트로 막는다.

## 7. `partial`

```
first_at 없음  → false
1d             → first_at > F의 장 시작 + 5분
그 밖          → first_at의 KST 날짜 > F  and  before 없음(또는 0)
```

범위 시작이 휴일이어도 그 전 10일 안에 자료가 있으면 정상으로 본다. 보관 기간이 지나 앞부분이 지워진 경우는 `before`가 없어 true가 된다.

## 8. 검증과 오류

- **코드 형식** `^[0-9A-Z]{6,9}$`: 종목 마스터의 단축코드는 최대 9자리다 **[코드: `scripts/import_stocks.py`]**. 보통 6자리이며 영문 대문자가 섞일 수 있다. 관심 종목에 형식이 다른 코드가 저장되어 있으면 최근 시세에서는 쿼리에 넣지 않고 null 항목으로 준다.
- **401** 로그인 안 함, 만료, 비활성 사용자. **422** 코드 0개나 5개 이상, 형식 오류, 지원하지 않는 기간, 잘못된 `base_date`. **404** 본인 관심 종목이 아닌 코드가 하나라도 있음 (`NotFoundError`, 관심 종목이 하나도 없을 때 포함). 관심 종목 삭제 API와 같은 코드다. **503** 2장의 VM 오류.
- 401, 422, 404이면 VM을 호출하지 않는다.

### `base_date` 검증 (#83)

`stock_prices/dependencies.py`의 의존성 함수 하나에서 검증하고, 서비스에는 검증된 `date | None`을 넘긴다. 서비스는 `HTTPException`도 422용 도메인 예외도 쓰지 않는다.

1. **형식**: 타입은 `date | None`이고, `date` 앞에 `BeforeValidator`를 두어 문자열이 `[0-9]{4}-[0-9]{2}-[0-9]{2}`와 `re.fullmatch`로 맞는지 먼저 본다. pydantic의 `date`는 기본 모드에서 숫자 타임스탬프와 0시 정각이 붙은 값(`2026-12-16T00:00:00`)도 받는다 (2026-12-24에 실행해 확인). `2026-02-30`은 형식을 통과한 뒤 `date` 파싱에서 걸린다.
2. **범위**: `2000-01-01 <= base_date <= now.date()`. `now`는 `Depends(get_now)`로 받는다. FastAPI가 한 요청 안에서 의존성 결과를 재사용하므로 **[코드]** 서비스의 `now`와 같은 값이고, 검증과 조회 사이에 자정이 지나도 어긋나지 않는다. `ge`/`le`에 오늘을 넣으면 앱을 시작한 날로 굳으므로 쓰지 않는다.
3. **오류**: 범위 밖이면 `RequestValidationError([{"type": "value_error", "loc": ("query", "base_date"), "msg": "...", "input": "2026-12-25"}])`를 던진다. FastAPI 기본 핸들러가 다른 422와 같은 모양(`detail` 배열)으로 바꾸므로 **[코드]** `main.py`는 고치지 않는다.

- **순서**: 라우터 함수에서 `user: CurrentUserDep`를 이 의존성보다 앞에 둔다. FastAPI는 적힌 순서대로 의존성을 풀고 쿼리 인자의 오류는 그 뒤에 모으므로 **[코드]** 401이 422보다 먼저다. 404는 서비스에서 나므로 422 다음이다.
- `codes`와 `base_date`의 범위가 함께 틀리면 본문에는 `base_date` 오류만 나온다. 클라이언트는 상태 코드로만 판단하므로 문제없다.
- **호환과 배포**: 선택 인자만 늘어 기존 클라이언트를 깨지 않는다. 이전 API는 모르는 인자를 무시해 과거 날짜에도 현재 차트를 준다 **[추정]**. API를 web보다 먼저 또는 함께 배포하고, 되돌릴 때는 web을 먼저 되돌린다.

### `base_date` 시험 항목

가짜 VM으로 확인한다. 기존 시험의 기대값은 고치지 않는다.

1. 다섯 기간 모두 `base_date=오늘`과 인자 없음의 VM 요청(`vm.forms`)과 응답이 같다. 동시에 보내는 호출은 순서를 정렬해 비교한다. 오늘이 휴장일인 `1d`도 본다.
2. 기준일 2026-12-16의 시작일이 기획서 7장의 2와 같고, 모든 호출의 `time`과 `end`가 `12-17 00:00`을 넘지 않는다.
3. 12-16 장 중의 표본은 들어가고 12-17 장 중의 표본은 들어가지 않는다. `3m`의 가격과 `high`·`low`·`last_at`, `1d`의 날짜를 각각 본다.
4. `1d`에서 12-19는 12-18의 자료를 주고, 12-19 이후에 표본이 있어도 같다. 14일보다 오래된 자료는 400일 조회로 찾는다. 이전 자료가 없으면 200과 빈 `times`다.
5. 422와 VM 호출 0회: 내일, `1999-12-31`, `2026-02-30`, 빈 값, `20261216`, `1797379200`, `2026-12-16T00:00:00`, `2026-12-16` 뒤의 줄바꿈, `２０２６-12-16`(전각 숫자). `2000-01-01`은 200이다. 본문의 `detail`은 배열이다.
6. now가 KST 00:00:30(UTC로는 전날)일 때 KST 오늘은 200, 내일은 422다.
7. 비로그인에 잘못된 `base_date`는 401, 남의 종목에 잘못된 `base_date`는 422, 남의 종목에 올바른 `base_date`는 404이고, 모두 VM을 호출하지 않는다.
8. 과거 기준일의 VM 호출은 `1d` 최대 5회, 나머지 3회다. `partial`은 기준일의 범위로 계산한다.

실제 VM이 필요한 것은 9장의 V9~V10이다.

## 9. 실제 서버로 검증할 항목

| # | 확인할 것 | 다르면 |
| - | --------- | ------ |
| V1 | API 컨테이너에서 `VM_URL`에 접속되고 계정이 맞는지, POST 조회가 되는지 | 설정 수정 |
| V2 (확인됨) | 수집이 끊긴 구간에서 `last_over_time(...[60s])`에 값이 없는지 | `tlast_over_time` 값이 구간 밖이면 버린다 |
| V3 (확인됨) | `nocache=1`일 때 응답 시각이 `start + n*step` 그대로인지. 특히 1일 간격(KST 0시 = 15:00 UTC) | `offset`으로 경계를 맞춘다 |
| V4 (확인됨) | 장 중에 `end`가 미래여도 진행 중인 칸이 나오는지 | `end`를 지난 칸까지로 줄이고, 진행 중인 칸은 `time=now`, 구간 `now-칸 시작`으로 즉시 조회한다 |
| V5 (확인됨) | `union`, `label_set`, `tfirst_over_time`, `tlast_over_time`, `offset` 조합이 그 VM 버전에서 동작하는지 | stat마다 따로 호출한다 |
| V6 (확인됨) | `tlast_over_time`이 ms까지 주는지, 새 표본이 몇 초 안에 조회되는지 | `rate_at` 비교를 초 단위로 바꾼다 |
| V7 | 서버의 `-retentionPeriod`, `-search.maxQueryLen`, `-dedup.minScrapeInterval` | 묶음 크기 조정 |
| V8 | 4종목 1개월 응답이 2초 이내(95%)인지, 1년과 400일 조회 시간 | 400일 구간을 줄인다 |
| V9 (#83) | 보관 기간 밖의 기준일(`2000-01-01`)이 오류가 아니라 빈 결과인지 (`-denyQueriesOutsideRetention`이 꺼져 있는지) | 그 설정을 끈다. 켜져 있으면 503이 된다 |
| V10 (#83) | 과거 기준일의 4종목 1개월 응답이 2초 이내(95%)인지 | V8과 함께 판단한다 |

2026-12-23에 시험용 VM v1.159.0(단일 노드)에 가상 시세를 넣어 V2~V6을 확인했다. 개발 서버의 VM 버전은 아직 모르므로 배포 뒤 V1, V7, V8과 함께 다시 본다.

- V3: `nocache=1`이면 칸 경계가 KST 0시로 유지되고, 빼면 09:00으로 밀린다.
- V4: 17:45에 `end`를 18:00으로 조회하면 18:00 칸에 17:44의 값이 나온다. 표본이 없는 미래 칸은 나오지 않는다.
- V6: 시각은 ms까지 나온다. 새 표본은 약 3초, 처음 보는 시계열은 약 7초 뒤에 조회되었다.

가짜 VM 테스트로는 V1~V10을 확인할 수 없다. 가짜 응답으로는 6장과 7장의 계산, 이름이 다른 시계열 합치기, 오류 변환을 확인한다.

## 10. 알려진 한계

- API는 휴장일을 모른다. 개장일에 하루 종일 수집하지 못하면 휴장일처럼 접히고 `delayed`도 false다.
- `STOCK_MARKET_OPEN/CLOSE`가 stock-agent 설정과 다르면 칸이 빠지거나 지연을 잘못 판단한다.
- 자정 경계는 `(0시, 다음 날 0시]`라 0시 정각의 표본은 전날에 들어간다. 장 중에만 수집하므로 실제 영향은 없다 (#83).
- VM 보관 기간이 지난 자료는 나오지 않는다. 액면분할 등은 보정하지 않는다.
