import symbolUrl from '../assets/symbol.svg'
import wordmarkUrl from '../assets/wordmark.svg'

// coopsense 로고. 심볼(고리)과 글자(워드마크)를 나란히 둔다.
export function BrandLogo({ symbolSize = 30, wordmarkHeight = 22 }: { symbolSize?: number; wordmarkHeight?: number }) {
  return (
    <>
      <img src={symbolUrl} alt="" style={{ width: symbolSize, height: symbolSize, display: 'block' }} />
      <img src={wordmarkUrl} alt="coopsense" style={{ height: wordmarkHeight, width: 'auto', display: 'block' }} />
    </>
  )
}
