#!/usr/bin/env bash
# API 베이스 이미지(app/Dockerfile.base)를 이 컴퓨터의 Docker에 준비한다.
# 내용이 같은 이미지가 이미 있으면 빌드하지 않는다. 표준 출력에는 이미지 이름만 쓴다.
set -euo pipefail
cd "$(dirname "$0")/.."

# 태그는 두 파일 내용의 해시다. Windows 체크아웃(CRLF)에서도 같은 값이 나오게 CR을 뺀다.
tag=$(cat requirements.txt app/Dockerfile.base | tr -d '\r' | sha256sum | cut -c1-12)
image="coopsense-api-base:$tag"

if docker image inspect "$image" >/dev/null 2>&1; then
  echo "베이스 이미지를 재사용한다: $image" >&2
else
  echo "베이스 이미지를 새로 빌드한다: $image" >&2
  DOCKER_BUILDKIT=1 docker build -f app/Dockerfile.base -t "$image" . >&2
fi

# API_BASE_IMAGE 없이 docker compose를 실행할 때 쓰는 기본 태그
docker tag "$image" coopsense-api-base:latest
echo "$image"
