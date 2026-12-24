import type { Stock } from './api/watchlistApi.ts'

export const MAX_RESULTS = 50

// 이름과 코드에서 각각 찾는다. 이어 붙여 찾으면 경계에 걸친 엉뚱한 결과가 나온다.
// 순서: 정확히 같은 것, 이름이 검색어로 시작하는 것, 나머지. 같은 순위는 받은 순서를 지킨다.
export function searchStocks(stocks: readonly Stock[], query: string): Stock[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const ranked: Stock[][] = [[], [], []]
  for (const stock of stocks) {
    const name = stock.name.toLowerCase()
    const code = stock.code.toLowerCase()
    if (name === q || code === q) ranked[0].push(stock)
    else if (name.startsWith(q)) ranked[1].push(stock)
    else if (name.includes(q) || code.includes(q)) ranked[2].push(stock)
  }
  return ranked.flat()
}
