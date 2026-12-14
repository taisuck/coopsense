# stock-agent 이미지
# 빌드 (stock-agent 폴더에서): docker build -t coopsense-stock-agent .
# config.yml은 이미지에 넣지 않는다. 실행할 때 /app/config/config.yml로 마운트한다.

# 1단계: 빌드
FROM golang:1.24 AS build
WORKDIR /src

# 의존성만 먼저 받아, 코드만 바뀌었을 때는 이 레이어를 재사용한다.
COPY go.mod go.sum ./
RUN go mod download

COPY src ./src
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/stockagent ./src
# 실행 이미지에는 셸이 없으므로 쓰기용 폴더를 여기서 만들어 옮긴다.
RUN mkdir -p /out/data /out/logs

# 2단계: 실행 (CA 인증서가 들어 있고 셸은 없는 최소 이미지, UID 65532로 실행)
FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /app
COPY --from=build /out/stockagent /app/stockagent
# 볼륨이 이 폴더의 소유자(nonroot)를 물려받아 토큰 캐시와 로그를 쓸 수 있게 한다.
COPY --from=build --chown=65532:65532 /out/data /app/data
COPY --from=build --chown=65532:65532 /out/logs /app/logs

# 토큰 캐시(kis.token_cache_path)는 /app/data 아래로 두고 볼륨으로 연결한다.
VOLUME ["/app/data", "/app/logs"]

ENTRYPOINT ["/app/stockagent", "-config", "/app/config/config.yml", "-log-dir", "/app/logs"]
