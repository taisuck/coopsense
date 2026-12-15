# manage 이미지
# 빌드 (manage 폴더에서): docker build -t coopsense-manage .
# 실행: 루트의 docker-compose.yml로 api와 함께 띄운다.
#   nginx는 /api/ 요청을 compose 서비스 이름 api(포트 8000)로 넘긴다.

# 1단계: 빌드
FROM node:22-alpine AS build
WORKDIR /src

# package-lock.json 기준으로 그대로 설치한다 (의존성 레이어 캐시)
COPY package.json package-lock.json ./
RUN npm config set fetch-retries 5 \
 && npm config set fetch-retry-mintimeout 20000 \
 && npm config set fetch-retry-maxtimeout 120000 \
 && npm config set fetch-timeout 600000
RUN npm ci

COPY . .
# VITE_ 값은 빌드할 때 코드에 박힌다. 바꾸려면 --build-arg로 넘긴다.
ARG VITE_API_BASE_URL=/api/v1
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
RUN npm run build

# 2단계: 실행
FROM nginx:1.29-alpine
COPY conf/nginx.conf.template /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist /usr/share/nginx/html
EXPOSE 80
