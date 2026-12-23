// 가격과 등락률 표시. 한국 관례대로 오르면 빨강(▲), 내리면 파랑(▼)이다.
export const RISE = '#d92d33'
export const FALL = '#1f5fd1'
export const FLAT = '#3b3b3b'

export const formatPrice = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`

// 등락률은 모두 비율(0.012 = 1.2%)로 받는다. 화면에 0.00%로 보이는 값은 변동 없음으로 다룬다.
export const formatPercent = (p: number) => `${(Math.abs(p) * 100).toFixed(2)}%`
export const isFlat = (p: number) => formatPercent(p) === '0.00%'

export function formatChange(p: number): string {
  if (isFlat(p)) return '0.00%'
  return `${p > 0 ? '▲' : '▼'} ${formatPercent(p)}`
}

export const changeColor = (p: number) => (isFlat(p) ? FLAT : p > 0 ? RISE : FALL)
export const changeBackground = (p: number) => (isFlat(p) ? '#f5f5f5' : p > 0 ? '#fde9e9' : '#e7eefc')

// 차트 축 눈금: +3.2%처럼 부호를 붙인다.
export const formatAxis = (v: number) => `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`
