# coopsense

웹 프론트 페이지입니다. React + Bootstrap

## 기술 스택

- TypeScript
- React, React-Bootstrap
- zustand, React-Query
- lodash

## 명령어

- 서버 실행: `npm run dev`
- 테스트: `pytest`
- 코드 검사 (템플릿에 lint 스크립트가 있을 때): `npm run lint`
- 린트/포맷: `ruff check .` / `ruff format .`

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
