# 프로젝트 규칙

## Git

- `main` 브랜치에 직접 푸시하지 않는다. 강제 푸시와 브랜치 삭제도 하지 않는다.
- `main`에 직접 커밋하지 않는다. 변경은 작업 브랜치에서 커밋하고 푸시한다.
- `main`에는 PR(Pull Request)을 통해서만 반영한다.
- 브랜치 이름은 `feature_{이슈번호}_{이슈이름}` 형식을 따른다.
- 이슈 브랜치는 이슈에 담당자를 지정하면 자동으로 생성된다. 이미 있으면 그 브랜치를 사용한다.

## 기능 개발 전체 절차

"$ARGUMENTS" 기능을 아래 순서로 진행한다.

1. product-planner: 기획서 작성 → 사용자 승인 대기
2. ui-designer: 화면 명세
3. api-architect: DB 스키마, OpenAPI → 사용자 승인 대기
4. api-writer, web-writer, stock-agent-writer, manage-writer: 병렬 구현
5. code-reviewer: 검토, 문제가 있으면 해당 writer에게 재작업 (최대 2회)
6. doc-writer: 문서 갱신

각 단계에는 이전 산출물의 파일 경로를 전달한다.
