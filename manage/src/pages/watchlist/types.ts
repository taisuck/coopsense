// 주식 종목 (docs/openapi.yml의 Stock)
export interface Stock {
  id: string
  name: string
  code: string
}

// 관심주식 목록 한 페이지의 종목 수
export const PAGE_SIZE = 5

// 검색 목록에 한 번에 보여줄 종목 수
export const SEARCH_LIMIT = 8
