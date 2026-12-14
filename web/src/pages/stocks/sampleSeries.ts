// 시세 API가 아직 없어 화면을 채우는 예시 시세를 만든다. 종목코드가 같으면 늘 같은 값이 나온다.
// 실제 시세가 아니다. 화면에도 '예시 데이터'라고 표시한다.

export const SERIES_LENGTH = 250 // 약 1년치 거래일

export function sampleSeries(code: string): number[] {
  let seed = 0
  for (const ch of code) seed = (seed * 31 + ch.charCodeAt(0)) % 233280
  const rnd = () => {
    seed = (seed * 9301 + 49297) % 233280
    return seed / 233280
  }
  const base = 10000 + Math.floor(rnd() * 300) * 1000
  const out: number[] = []
  let v = base
  for (let i = 0; i < SERIES_LENGTH; i++) {
    v = v * (1 + (rnd() - 0.485) * 0.032)
    out.push(v)
  }
  // 마지막 값이 base가 되도록 맞춘다.
  const k = base / out[out.length - 1]
  return out.map((y) => y * k)
}
