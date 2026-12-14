// 가격과 등락률 표시. 한국 관례대로 오르면 빨강(▲), 내리면 파랑(▼)이다.
export const RISE = '#d92d33'
export const FALL = '#1f5fd1'

export const formatPrice = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`

export function formatChange(p: number): string {
  const t = `${(Math.abs(p) * 100).toFixed(2)}%`
  return p > 0 ? `▲ ${t}` : p < 0 ? `▼ ${t}` : '0.00%'
}

export const changeColor = (p: number) => (p >= 0 ? RISE : FALL)

// 차트 축 눈금: +3.2%처럼 부호를 붙인다.
export const formatAxis = (v: number) => `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`
