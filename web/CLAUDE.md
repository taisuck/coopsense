# coopsense

웹 프론트 페이지입니다. React + Bootstrap

## 기술 스택

- TypeScript
- React, React-Bootstrap
- zustand, React-Query
- lodash

## 명령어 (web 폴더 C:\workspace\coopsense\web 에서 실행)

- 패키지 설치: `npm install`
- 개발 서버 실행: `npm run dev` (http://localhost:5174, `/api` 요청은 백엔드 localhost:8000으로, `/mqtt` WebSocket은 MQTT 브로커 ws://localhost:9001로 전달)
- 빌드 (타입 검사 포함): `npm run build`
- 빌드 결과 미리보기: `npm run preview`
- 코드 검사: `npm run lint` (oxlint)
- 테스트: `npm test` (Vitest, 한 번 실행) / `npm run test:watch` (파일이 바뀔 때마다 다시 실행)

## 테스트

- Vitest + React Testing Library + jsdom을 쓴다. 공통 설정은 `src/test/setup.ts`에 있다.
- 테스트 파일은 대상 파일 옆에 `{이름}.test.ts(x)`로 둔다. (예: `HomePage.tsx` → `HomePage.test.tsx`)
- 테스트에서 실제 백엔드를 부르지 않는다. `fetch`는 `vi.stubGlobal`로 가짜로 바꾼다.

## 환경 설정

- 설정은 `web/.env`에서 읽는다. 처음에는 `.env.example`을 복사해 만든다.
- `.env`는 절대 커밋하지 않는다. 새 키를 추가하면 `.env.example`과 `src/vite-env.d.ts`의 타입도 같이 갱신한다.
- `VITE_`로 시작하는 키만 브라우저 코드(`import.meta.env`)에 들어가고 사용자에게 그대로 보인다. 비밀 값은 넣지 않는다.
- 필요한 키: `VITE_API_BASE_URL`(API 기본 경로), `DEV_SERVER_PORT`, `DEV_PROXY_TARGET`, `DEV_MQTT_PROXY_TARGET`(개발 서버 전용)
  - `DEV_MQTT_PROXY_TARGET`: 개발 서버가 `/mqtt` WebSocket을 넘길 브로커의 websockets 리스너 주소 (기본 `ws://localhost:9001`, 경로 `/mqtt`는 그대로 붙는다). `vite.config.ts`의 `/mqtt` 프록시(`ws: true`)가 쓴다.

## 채팅 실시간 알림 (MQTT)

- 채팅 화면(`src/pages/chat/`)은 히스토리(`GET /chat/messages`)가 원본이고, MQTT는 빠른 알림이다. 자세한 흐름은 `../docs/mqtt.md`, 화면 명세는 `../docs/ui/49-mqtt-async-chat.md`
- 브라우저는 `POST /chat/mqtt-credentials`로 받은 계정으로 같은 출처 `/mqtt`(https면 `wss://<host>/mqtt`, 개발은 `ws://localhost:5174/mqtt`)에 접속한다. 응답의 `url`이 있으면 그것을 쓴다 (`defaultMqttUrl`).
- MQTT 클라이언트는 `mqtt` 패키지(mqtt.js)이고 채팅 화면에 들어갈 때만 동적 import 한다 (`src/pages/chat/mqtt/mqttClient.ts`). 테스트에서는 이 모듈을 `vi.mock`으로 가짜로 바꾼다.
- 브라우저 코드에 `ws://` 주소를 박지 않는다 (HTTPS에서 혼합 콘텐츠로 차단됨).

## Docker

- `Dockerfile`은 `npm run build` 결과(`dist`)를 nginx로 서빙한다. nginx 설정은 `conf/nginx.conf.template`이다.
- nginx는 `/api/` 요청을 docker compose 서비스 이름 `api`(포트 8000)로 넘기고, 없는 경로는 `index.html`로 보낸다 (SPA 라우팅).
- 백엔드 이름은 요청할 때 Docker 내장 DNS(`127.0.0.11`)로 찾으므로, compose처럼 사용자 정의 네트워크에서 `api`와 함께 띄워야 한다.
- nginx는 `location = /mqtt`를 MQTT 브로커(공용 Mosquitto)의 WebSocket 리스너로 넘긴다. `Upgrade`, `Connection: upgrade`, `Sec-WebSocket-Protocol`(서브프로토콜 `mqtt`)을 전달하고, 읽기·쓰기 타임아웃은 1시간이다.
  - **배포 때 바꿀 값**: `conf/nginx.conf.template`의 `set $mqtt_upstream ...;` 한 줄. 지금 값(`http://host.docker.internal:9001`)은 자리 표시용이다. 실제 브로커 WebSocket 리스너의 IP나 DNS 이름으로 바꾼다.
  - 이 이름도 `resolver`(Docker DNS)로 찾는다. resolver는 `/etc/hosts`(compose의 `extra_hosts`)를 보지 않으므로 Linux에서는 `host.docker.internal`을 못 찾을 수 있다.
  - 브로커를 찾지 못해도 nginx는 뜨고 `/mqtt`만 502가 된다. 이때 채팅 화면은 미완료 질문이 있으면 30초 간격 히스토리 재조회로 답변을 받는다.
  - TLS는 앞단에서 종료한다. 앞단 프록시도 `/mqtt`의 WebSocket 업그레이드 헤더를 넘겨야 한다 (`../docs/mqtt.md`).
- `VITE_` 값은 빌드할 때 코드에 박힌다.

```
docker build -t coopsense-web .
docker compose up -d --build web   # 루트에서 실행
```

## 폴더 구조 (pages 단위)

```
src/
├─ app/                          # 앱 초기화
│  ├─ App.tsx
│  ├─ providers.tsx
│  ├─ router.tsx
│  └─ queryClient.ts
├─ pages/
│  └─ login/
│     ├─ LoginPage.tsx
│     ├─ api/
│     └─ components/
└─ shared/                       # 두 개 이상의 페이지에서 쓰는 것
   ├─ api/httpClient.ts
   ├─ components/                # AppLayout, AppModal, DataTable
   ├─ hooks/                     # useDebouncedValue
   ├─ stores/                    # useAuthStore, useUiStore
   ├─ types/
   ├─ utils/
   └─ styles/
```

- 공통화 기준: 처음에는 페이지 폴더에 두고, 두 번째 페이지에서 필요해지면 shared로 옮깁니다.
- 단방향: shared는 pages를 참조하지 않습니다.
- 폴더 생성: api, hooks, stores는 필요한 페이지에만 만듭니다.
