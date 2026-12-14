# coopsense

웹 프론트 페이지입니다. React + Bootstrap

## 기술 스택

- TypeScript
- React, React-Bootstrap
- zustand, React-Query
- lodash

## 명령어 (manage 폴더 C:\workspace\coopsense\manage 에서 실행)

- 패키지 설치: `npm install`
- 개발 서버 실행: `npm run dev` (http://localhost:5173, `/api` 요청은 백엔드 localhost:8000으로 전달)
- 빌드 (타입 검사 포함): `npm run build`
- 빌드 결과 미리보기: `npm run preview`
- 코드 검사: `npm run lint` (oxlint)
- 테스트: `npm test` (Vitest, 한 번 실행) / `npm run test:watch` (파일이 바뀔 때마다 다시 실행)

## 테스트

- Vitest + React Testing Library + jsdom을 쓴다. 공통 설정은 `src/test/setup.ts`에 있다.
- 테스트 파일은 대상 파일 옆에 `{이름}.test.ts(x)`로 둔다. (예: `HomePage.tsx` → `HomePage.test.tsx`)
- 테스트에서 실제 백엔드를 부르지 않는다. `fetch`는 `vi.stubGlobal`로 가짜로 바꾼다.

## 환경 설정

- 설정은 `manage/.env`에서 읽는다. 처음에는 `.env.example`을 복사해 만든다.
- `.env`는 절대 커밋하지 않는다. 새 키를 추가하면 `.env.example`과 `src/vite-env.d.ts`의 타입도 같이 갱신한다.
- `VITE_`로 시작하는 키만 브라우저 코드(`import.meta.env`)에 들어가고 사용자에게 그대로 보인다. 비밀 값은 넣지 않는다.
- 필요한 키: `VITE_API_BASE_URL`(API 기본 경로), `DEV_SERVER_PORT`, `DEV_PROXY_TARGET`(개발 서버 전용)

## Docker

- `Dockerfile`은 `npm run build` 결과(`dist`)를 nginx로 서빙한다. nginx 설정은 `conf/nginx.conf.template`이다.
- nginx는 `/api/` 요청을 docker compose 서비스 이름 `api`(포트 8000)로 넘기고, 없는 경로는 `index.html`로 보낸다 (SPA 라우팅).
- 백엔드 이름은 요청할 때 Docker 내장 DNS(`127.0.0.11`)로 찾으므로, compose처럼 사용자 정의 네트워크에서 `api`와 함께 띄워야 한다.
- `VITE_` 값은 빌드할 때 코드에 박힌다.

```
docker build -t coopsense-manage .
docker compose up -d --build manage   # 루트에서 실행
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
│  ├─ users/
│  │  ├─ UserListPage.tsx        # 라우트 진입점, 조립 담당
│  │  ├─ UserDetailPage.tsx
│  │  ├─ api/
│  │  │  ├─ userApi.ts
│  │  │  └─ userKeys.ts
│  │  ├─ hooks/
│  │  │  ├─ useUsers.ts
│  │  │  └─ useUpdateUser.ts
│  │  ├─ components/
│  │  │  ├─ UserTable.tsx
│  │  │  └─ UserFilter.tsx
│  │  ├─ stores/
│  │  │  └─ useUserFilterStore.ts
│  │  └─ types.ts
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

- 페이지 간 참조 금지: pages/orders에서 pages/users 내부 파일을 import하지 않습니다.
- 공통화 기준: 처음에는 페이지 폴더에 두고, 두 번째 페이지에서 필요해지면 shared로 옮깁니다.
- 단방향: shared는 pages를 참조하지 않습니다.
- 폴더 생성: api, hooks, stores는 필요한 페이지에만 만듭니다.
