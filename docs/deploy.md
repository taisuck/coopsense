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
