# 개발계 배포

`main`에 병합되면 `.github/workflows/deploy-dev.yml`이 개발 서버의 self-hosted runner에서 이미지를 빌드하고 다시 띄운다. Actions 화면에서 직접 실행할 수도 있다.

1. `/opt/coopsense/config/`의 `app.env`, `stock-agent.yml`을 작업 폴더로 복사한다.
2. API 베이스 이미지를 준비한다 (`scripts/build-api-base.sh`).
3. `docker compose up -d --build`로 빌드하고 다시 띄운다.

## 배포 전에 넣을 설정: 시세 조회 (#65)

병합하기 전에 서버의 `/opt/coopsense/config/app.env`에 아래 키를 넣는다. 실제 값은 저장소에 적지 않는다.

| 키 | 값 |
|---|---|
| `VM_URL` | VictoriaMetrics 기본 주소. `/api/v1/...` 경로와 계정은 넣지 않는다 |
| `VM_USERNAME`, `VM_PASSWORD` | HTTP Basic 계정. 인증이 없는 서버면 비운다 |

- API는 컨테이너에서 실행되므로 기본값 `http://localhost:8428`은 API 컨테이너 자신을 가리킨다. VictoriaMetrics가 같은 서버에 있다면 호스트 이름으로 `host.docker.internal`을 쓴다. 다른 서버라면 컨테이너에서 그 이름을 풀 수 있어야 한다.
- 값이 없거나 틀려 VictoriaMetrics를 조회하지 못하면 시세 API(`/stock-prices/*`)만 503이고 나머지는 동작한다.
- 단, `VM_URL`에 계정을 넣으면(`@` 포함) API 전체가 시작되지 않는다.
- 나머지 키(`VM_TIMEOUT_SECONDS`, `STOCK_MARKET_OPEN`, `STOCK_MARKET_CLOSE`)는 기본값이 있다. 장 시각은 `stock-agent.yml`의 `market.open`/`close`와 같아야 한다.

배포 뒤 확인할 항목은 [stock-prices.md](stock-prices.md) 9장에 있다.

## 배포 전에 넣을 설정: stock-agent API 키 (#67)

관심 종목 API가 로그인 쿠키나 API 키를 반드시 요구하므로, 병합하기 전에 서버의 `/opt/coopsense/config/stock-agent.yml`에 `api.api_key`가 있는지 확인한다. 실제 값은 저장소에 적지 않는다.

- 키에는 `watchlist:read` 권한이 있어야 한다. **키 주인의 관심 종목**을 수집하므로, 수집할 종목을 등록한 계정으로 발급한다.
- 키가 비어 있으면 stock-agent가 시작되지 않고 로그에 `api.api_key는 반드시 있어야 합니다`가 남는다.
- 키가 틀리거나 만료·폐기되었으면 stock-agent는 실행되지만 종목 목록을 받지 못해 수집하지 않는다. 로그에 `수집할 종목 목록 조회 실패`가 남는다. 만료일이 있는 키는 만료 전에 바꾼다.

## 배포 전후에 할 일: 시세 MCP (#91)

병합하기 전:

1. `requirements.txt`가 바뀌었으므로 서버에서 [베이스 이미지를 미리 빌드](#베이스-이미지-미리-빌드하기)한다.
2. 서버의 `/opt/coopsense/config/app.env`에 `MCP_ALLOWED_HOSTS`를 넣는다. MCP 클라이언트가 접속할 호스트 이름만 적고(스킴, 포트, 경로 제외), 여러 개면 쉼표로 나눈다. 실제 값은 저장소에 적지 않는다.

`MCP_ALLOWED_HOSTS`가 없거나 틀리면 외부의 MCP 접속만 421로 거절되고 나머지는 동작한다. 로그에 `MCP_ALLOWED_HOSTS의 잘못된 항목`이 있으면 값을 고치고 다시 배포한다.

배포한 뒤 확인할 것:

- Claude Code에서 HTTPS 주소로 접속해 두 도구를 부를 수 있는지, 틀린 키로는 무엇이 보이는지 ([mcp.md](mcp.md) 2장 M7, M9, M10)
- 4종목 3개월 응답에 크기 경고가 없는지
- 실제 VictoriaMetrics에서 구간 값과 응답 시간이 맞는지 ([stock-prices.md](stock-prices.md) 11.8)

## 배포와 켜는 순서: 채팅의 시세 답변 (#94)

**끈 상태로 배포하고, 아래 확인을 모두 통과한 뒤에 켠다.** 실제 모델(`qwen2.5`), 컨테이너, nginx 경로에서는 아직 확인하지 않았다. 아래 명령도 서버에서 실행해 보지 않았다.

`requirements.txt`가 바뀌지 않았으므로 베이스 이미지는 다시 빌드하지 않는다.

### 1. 끈 상태로 배포

병합하기 전에 두 가지를 한다.

1. 채팅에 "연차 신청은 어떻게 하나요?"와 "연차 지급 대상은 누구인가요?"를 물어 답변과 참고 페이지, 걸린 시간을 적어 둔다. 배포 뒤와 비교할 때 쓴다.
2. 서버의 `/opt/coopsense/config/app.env`에 아래 키를 넣는다.

| 키 | 넣을 값 | 틀리면 |
|---|---|---|
| `CHAT_STOCK_ENABLED` | `false` | 없거나 비면 꺼진다. `true`/`false`로 읽을 수 없는 값이면 API가 시작되지 않는다 |
| `MCP_INTERNAL_URL` | `http://127.0.0.1:8000/api/v1/mcp` | 시세 답변만 꺼지고, 켜 둔 상태면 시작할 때 `MCP_INTERNAL_URL이 올바르지 않아` 경고가 남는다. 비워도 같다 |
| `CHAT_STOCK_NUM_CTX` | `8192` | 8192보다 작거나 비었거나 숫자가 아니면 API가 시작되지 않는다 |

- 키를 아예 적지 않으면 위의 값이 기본값으로 쓰인다.
- `MCP_INTERNAL_URL`은 API 컨테이너가 자기 자신을 부르는 주소다. 외부 주소나 `host.docker.internal`을 넣지 않는다. 포트는 컨테이너 안의 포트(8000)다.
- `MCP_ALLOWED_HOSTS`는 바꾸지 않는다. `127.0.0.1`과 `localhost`는 항상 허용된다.

배포한 뒤 1번의 두 질문을 다시 물어 답변과 참고 페이지가 전과 같은지, Claude Code의 MCP 접속이 되는지 본다.

### 2. 켜기 전 확인

C 번호는 [chat-stock.md](chat-stock.md) 12장의 번호다. 결과는 그 표에 적는다. 앞의 [시세 MCP 확인](#배포-전후에-할-일-시세-mcp-91)도 먼저 끝낸다. 시세 MCP의 값이 틀리면 채팅도 틀린 값을 답한다.

#### 접속 주소 (C2, C3)

API가 자기 자신의 요청과 밖에서 온 요청을 구분할 수 있는지 본다. 기능이 꺼져 있어도 확인할 수 있다. 서버에서 실행한다.

```bash
# C2: 컨테이너 안에서 자기 자신에게
docker compose -p coopsense exec -T api python -c "import httpx; print(httpx.post('http://127.0.0.1:8000/api/v1/mcp?check=self').status_code)"

# C3: 컨테이너 밖에서 게시된 포트, web nginx, manage nginx로
for t in 8000 5174 5173; do
  curl -s -o /dev/null -w "$t %{http_code}\n" -X POST "http://localhost:$t/api/v1/mcp?check=$t"
done

# API가 본 접속 주소
docker compose -p coopsense logs api | grep 'check='
```

- 응답은 모두 401이어야 한다. API 키를 넣지 않았기 때문이다.
- 로그의 접속 주소는 `check=self`만 `127.0.0.1`이고 나머지는 루프백(`127.`으로 시작하는 주소나 `::1`)이 아니어야 한다.
- 다른 PC에서도 실제로 쓰는 주소마다 `?check=` 뒤의 글자를 바꿔 같은 요청을 보내고 로그를 본다.
- 밖에서 온 요청이 하나라도 루프백으로 보이면 **켜지 않고** [mcp.md](mcp.md) 11장의 구분 조건을 다시 정한다.

#### 종목 목록과 분류 시간 (C11)

읽기만 하는 확인이다. 서버에서 실행한다.

```bash
docker compose -p coopsense exec -T api python - <<'PY'
from time import perf_counter

from pymongo import MongoClient

from app.core.config import settings
from app.routers.chat import stock_question as sq
from app.routers.stocks.repository import COMPLETE

stocks = MongoClient(settings.mongodb_url)[settings.mongodb_db].stocks
started = perf_counter()
rows = [
    (row["name"], row["code"])
    for row in stocks.find(COMPLETE, {"_id": 0, "name": 1, "code": 1})
]
loaded = perf_counter()
sq.find_stocks(sq.normalize("삼성전자 주가 알려줘"), sq.build_index(rows))
done = perf_counter()
names = {sq.normalize(name).replace(" ", "") for name, _ in rows}
print("건수", len(rows))
print(f"읽기 {(loaded - started) * 1000:.0f}ms, 찾기 {(done - loaded) * 1000:.0f}ms")
print("목록에 있지만 종목이 아닌 이름:", sorted(sq.AMBIGUOUS_NAMES - names))
print("두 글자 이하인 종목명:", sorted(n for n in names - sq.AMBIGUOUS_NAMES if len(n) <= 2))
PY
```

- 읽기나 찾기가 100ms를 넘으면 종목 이름을 메모리에 두는 방법을 검토한다.
- 마지막 줄에서 일상에서 쓰는 단어와 같은 이름을 찾아 `stock_question.py`의 `AMBIGUOUS_NAMES`에 더한다. 세 글자 이상인 이름은 이 명령으로 찾지 못한다.
- 이 명령은 `list_names()`와 같은 조회를 동기 드라이버로 한다. 실제 분류에 걸린 시간은 켠 뒤 로그의 `채팅 분류 … ms=`로 본다.

#### 실제 모델 (C8~C10, 기획서 9.2)

서버에서 켜면 모든 사용자에게 보이므로, **개발 PC에서 API를 따로 띄워** 확인한다. 개발 PC의 `app/.env`를 이렇게 맞춘다.

- `CHAT_STOCK_ENABLED=true`. API를 8000이 아닌 포트로 띄우면 `MCP_INTERNAL_URL`의 포트도 바꾼다.
- `OLLAMA_URL`, `VM_URL`, `CHROMA_DB_*`는 개발 서버가 쓰는 것과 같은 곳을 가리키게 한다. 모델과 속도가 같아야 하기 때문이다.
- **MongoDB는 서버와 다른 데이터베이스를 쓴다.** 같은 곳을 쓰면 API가 시작할 때 서버가 처리 중이던 질문을 실패로 바꾸고, 대기 중인 질문도 가져간다.
- 새 데이터베이스에는 `python -m scripts.import_stocks`로 종목을 넣고, 관심 종목에 삼성전자와 SK하이닉스를 추가한다. 두 종목의 시세가 수집되고 있어야 한다.

Ollama를 함께 쓰므로 사용자가 적은 시간에 한다. 확인할 질문은 [기획서](prd/94-chat-stock-tools.md) 9.2의 R1~R18이다. 한 번에 하나씩 묻고, 답변과 아래 로그를 표로 적는다.

```
채팅 분류 id=… 결과=시세 규칙=3 ms=4
채팅 시세 처리 id=… 도구=1 결과=ok LLM=2 LLM시간=… 도구시간=… 입력토큰=…,… 설명=사용
MCP 도구 호출: tool=get_watchlist_prices user_id=… via=chat result=ok ms=182
채팅 처리 완료 id=… 처리=…초 대기=…초 참고=0페이지
```

| 확인할 것 | 방법 | 통과 기준 |
|---|---|---|
| 도구와 인자 (C8) | 도구 이름은 `MCP 도구 호출` 로그로 본다. 인자는 로그에 없으므로 답변의 `[조회 결과]`에 적힌 종목, 기간, 날짜로 본다. R1~R5를 먼저 보고, 맞으면 나머지를 묻는다 | R1~R16의 14개 이상이 맞다. R10, R12, R13, R15, R17, R18은 모두 맞다 |
| 숫자 | 답변의 숫자를 같은 때의 주식 화면이나 MCP 결과와 비교한다 | 틀린 숫자가 0개 |
| 설명 (C8) | 설명에 다른 언어나 도구 호출을 글로 쓴 것이 없는지 본다. `설명=숫자`가 잦으면 모델이 숫자를 틀리게 적는 것이다 | 매매 의견, 예측, 지어낸 원인이 없다 |
| 입력 잘림 (C9) | `입력토큰`의 값과 Ollama 서버 로그를 본다. 가장 긴 경우를 보려고 "흐름"을 넣은 긴 질문(2,000자 가까이)도 묻는다 | 토큰 수가 `CHAT_STOCK_NUM_CTX`에 닿지 않고, Ollama 로그에 입력을 잘랐다는 기록이 없다 |
| 걸린 시간 | `채팅 처리 완료`의 `처리=`를 기획서 7장의 예상과 비교한다 | R1~R16이 모두 600초 안에 끝난다 |
| 모델을 다시 올리는지 (C10) | 문서 질문 → 시세 질문 → 같은 문서 질문 순서로 묻고 두 문서 질문의 `처리=`를 비교한다. 질문마다 Ollama 서버에서 `ollama ps`와 로그도 본다 | 문서 질문이 눈에 띄게 느려지지 않는다. 느려지면 Ollama의 기본 `num_ctx`를 맞추는 방법을 검토한다 |

하나라도 기준에 못 미치면 켜지 않는다.

### 3. 켜기

1. 서버의 `app.env`에서 `CHAT_STOCK_ENABLED=true`로 바꾼다.
2. Actions 화면에서 "개발계 배포"를 직접 실행한다. 설정 파일은 배포할 때 복사되므로, 서버의 파일만 고치거나 컨테이너만 다시 시작하면 반영되지 않는다.
3. API 로그에 `MCP_INTERNAL_URL이 올바르지 않아` 경고가 없는지 본다.
4. "내 관심 종목 지금 어때?"를 묻는다. 답변에 `[조회 결과]`가 있고 로그에 `via=chat result=ok`가 있으면 컨테이너 안의 접속과 내부 인증이 동작하는 것이다.
5. "연차 신청은 어떻게 하나요?"를 물어 답변과 걸린 시간이 켜기 전과 같은지 본다.

배포할 때 처리 중이던 질문은 실패(`server_restarted`)로 끝난다. 켤 때와 되돌릴 때 모두 같다.

### 4. 되돌리기

문서 질문이 느려지거나 답이 틀리면 `app.env`를 `CHAT_STOCK_ENABLED=false`로 바꾸고 Actions에서 다시 배포한다. 모든 질문을 문서 질문으로 처리하고 내부 인증도 꺼진다. DB는 되돌릴 것이 없다. 이미 저장된 시세 답변은 대화 기록에 남는다.

## 배포와 켜는 순서: 채팅의 이어 묻기 (#101)

**끈 상태로 배포하고, 실제 모델 확인을 통과한 뒤에 켠다.** 실제 모델(`qwen2.5`)이 질문을 잘 바꿔 쓰는지 아직 확인하지 않았다. 잘못 바꾸면 지금 되던 문서 질문의 답도 나빠진다.

`requirements.txt`와 DB는 바뀌지 않았다. 순서와 방법은 [시세 답변(#94)](#배포와-켜는-순서-채팅의-시세-답변-94)과 같고, 여기에는 다른 점만 적는다.

### 끈 상태로 배포 (#101)

서버의 `app.env`에 `CHAT_FOLLOWUP_ENABLED=false`를 넣는다. 없거나 비어도 꺼진다. `true`/`false`로 읽을 수 없는 값이면 API가 시작되지 않는다.

배포 전후에 같은 문서 질문을 물어 답변이 같은지 본다. 시세 답변을 켜 둔 서버면 시세 질문도 본다. 꺼져 있으면 로그에 `채팅 이어 묻기` 줄이 없다.

### 실제 모델 확인 (K4, K5)

K 번호는 [chat-followup.md](chat-followup.md) 10장의 번호다. 결과는 그 표에 적는다. #94의 [실제 모델](#실제-모델-c8c10-기획서-92) 절처럼 **개발 PC에서 API를 따로 띄우고, 서버와 다른 MongoDB 데이터베이스를 쓴다.** 개발 PC의 `app/.env`에 두 키를 모두 켠다.

- `CHAT_FOLLOWUP_ENABLED=true`
- `CHAT_STOCK_ENABLED=true`. 꺼져 있으면 T1 같은 시세 대화를 확인할 수 없고 T8, T9만 볼 수 있다. #94의 켜기 전 확인을 먼저 끝낸다.

| 확인할 것 | 방법 | 통과 기준 |
|---|---|---|
| 질문 바꿔 쓰기 (K5) | [기획서](prd/101-chat-previous-turn.md) 8.2의 대화 T1~T14를 한 번씩 한다. 대화마다 앞 질문부터 새로 보내고, 앞 답변이 끝난 뒤 30분 안에 이번 질문을 보낸다. 답변 첫 줄의 `이해한 질문`과 로그의 `결과=`를 표로 적는다. 첫 줄이 없으면 질문이 바뀌지 않은 것이다 | 필수 8개(T1, T6, T7, T10~T14)가 모두 맞고, 나머지 6개 중 5개 이상이 맞다. 앞에 없던 종목이나 기간을 지어낸 결과가 0개다 |
| 입력 크기 (K4) | 앞 질문 500자, 앞 답변 1,000자, 이번 질문 300자를 한국어로 채운다. 앞 답변이 짧으면 확인용 데이터베이스에서 그 메시지의 `answer`를 긴 글로 바꾼다. 로그의 `입력토큰`과 Ollama 서버 로그를 본다 | `입력토큰`이 7,680 이하이고, Ollama 로그에 입력을 잘랐다는 기록이 없다 |

```
채팅 이어 묻기 id=… 결과=바꿈 입력토큰=…
채팅 이어 묻기 id=… 결과=버림 규칙=V3 입력토큰=…
```

`결과`의 뜻은 [chat-followup.md](chat-followup.md) 9장, `규칙`은 5장에 있다.

하나라도 기준에 못 미치면 켜지 않는다. K5가 못 미치면 `followup.py`의 안내문을 고치고 14개를 모두 다시 본다.

### 켜기와 되돌리기 (#101)

1. 서버의 `app.env`에서 `CHAT_FOLLOWUP_ENABLED=true`로 바꾸고 Actions에서 "개발계 배포"를 직접 실행한다.
2. "연차 신청은 어떻게 하나요?" 다음에 "그럼 반차는?"을 묻는다. 답변 첫 줄에 `이해한 질문:`이 있고 로그에 `결과=바꿈`이 있는지 본다.
3. 시세 답변을 켜 둔 서버면 "삼성전자 시세" 다음에 "그럼 한 달은?"도 묻는다. 삼성전자가 관심 종목이어야 한다.

새 주제의 질문에 앞 대화의 말이 붙는 등 문제가 있으면 `CHAT_FOLLOWUP_ENABLED=false`로 바꾸고 다시 배포한다. 질문마다 따로 답하는 방식으로 돌아간다. DB는 되돌릴 것이 없다. 이미 저장된 답변의 `이해한 질문:` 줄은 대화 기록에 남는다.

## 배포 뒤에 할 일: 관리자 로그 조회 (#59)

배포 전에 할 일은 없다. 새 환경 변수가 없고 `requirements.txt`도 바뀌지 않았다. 컬렉션 `service_logs`와 인덱스는 API가 시작할 때 만들어진다. 아래는 아직 서버에서 확인하지 않았다.

배포한 뒤 확인할 것:

1. 관리자 화면의 "운영 › 로그"를 연다. 로그가 보이는지 본다. 배포 뒤에 난 로그만 있다. `LOG_LEVEL`이 `INFO`나 `DEBUG`면 "coopsense API 시작"이 보인다.
2. 문장에 예외 원문, 서버 주소, 계정 이름이 없는지 본다. `(서버 파일 참고)`나 `httpx.ConnectError` 같은 종류만 보여야 한다.
3. 파일 로그가 배포 뒤에도 남는지 본다. 예외 원문은 파일에만 있기 때문이다. 배포 전 날짜의 파일이 있어야 한다.

```bash
docker compose -p coopsense exec -T api ls -l /srv/logs
```

`LOG_DIR`을 따로 정하지 않았으면 파일은 `/srv/logs`에 있고, 이 폴더는 Docker 볼륨(`api-logs`)이다. 다른 값을 넣었다면 그 폴더를 본다.

되돌리기: PR을 되돌리는 PR을 `main`에 병합하면 다시 배포된다. 파일 로그는 그대로다. 이미 저장된 DB 로그는 30일이 지나면 자동으로 지워진다. DB에 원문이 저장된 것을 발견했다면 되돌린 뒤 그 기록을 `service_logs`에서 직접 지운다. 화면에는 삭제 기능이 없다.

### 로그 수준 (#111)

DB에도 `LOG_LEVEL` 이상을 저장한다. 기본값은 `INFO`다. DEBUG 로그(LLM 응답 시간 등)를 보려면 서버의 `app.env`에서 `LOG_LEVEL=DEBUG`로 바꾸고 다시 배포한다. 로그가 많아지므로 확인한 뒤 되돌린다. `WARNING`으로 두면 #59처럼 경고와 오류만 저장하지만, 콘솔과 파일의 INFO도 함께 없어진다.

#111만 되돌릴 때는 먼저 DB의 INFO와 DEBUG 로그를 지운다. 이전 코드는 이 수준을 몰라 로그 조회가 500이 된다.

```javascript
db.service_logs.deleteMany({ level: { $in: ["INFO", "DEBUG"] } })
```

자세한 내용은 [admin-logs.md](admin-logs.md)에 있다.

## API 이미지 구성

| 이미지 | 파일 | 내용 | 다시 빌드하는 때 |
|---|---|---|---|
| `coopsense-api-base:<해시>` | `app/Dockerfile.base` | 파이썬 패키지, 임베딩 모델 | `requirements.txt`나 `app/Dockerfile.base`가 바뀔 때 |
| API 이미지 | `app/Dockerfile` | 베이스 이미지 + `app/` 코드 | 배포할 때마다 |

- 베이스 이미지는 레지스트리에 올리지 않고 개발 서버의 Docker에만 둔다. 태그는 위 두 파일 내용의 해시 앞 12자리다.
- 배포 끝의 `docker image prune -f`는 태그가 없는 이미지만 지우므로 베이스 이미지는 남는다.
- 패키지가 바뀌면 바뀐 패키지만 새로 받는다. 받은 패키지와 모델이 Docker 빌드 캐시에 남기 때문이다. `docker builder prune` 등으로 캐시를 지우면 다음 베이스 빌드에서 모두 다시 받는다.
- 임베딩 모델을 바꾸면 `app/core/rag_chain.py`와 `app/Dockerfile.base`(두 곳)의 이름을 함께 고친다.
- 두 파일이 그대로면 파이썬 기본 이미지의 보안 업데이트도 반영되지 않는다. 반영하려면 서버에서 `docker pull python:3.14-slim`을 실행하고, 현재 해시 태그의 베이스 이미지를 지운 뒤 다시 배포한다.

## 베이스 이미지 미리 빌드하기

캐시가 없는 첫 빌드는 1시간 넘게 걸릴 수 있어 워크플로 제한 시간(90분)을 넘길 위험이 있다. `requirements.txt`를 크게 바꾸거나 서버를 새로 만들었을 때는 병합하기 전에 서버에서 미리 빌드한다. runner와 같은 Docker를 쓰는 계정으로 실행한다.

```bash
git clone --depth 1 -b <작업 브랜치> https://github.com/taisuck/coopsense.git ~/coopsense-base
cd ~/coopsense-base
nohup bash scripts/build-api-base.sh > build.log 2>&1 &
tail -f build.log
```

마지막 줄에 `coopsense-api-base:<해시>`가 나오면 끝난 것이다. 병합할 때 두 파일의 내용이 같으면 배포가 이 이미지를 그대로 쓴다.

## 오래된 베이스 이미지 정리

태그가 있는 이미지는 자동으로 지우지 않는다. 디스크가 부족하면 목록을 보고 쓰지 않는 태그를 지운다.

```bash
docker image ls coopsense-api-base
docker image rm coopsense-api-base:<예전 해시>
```
