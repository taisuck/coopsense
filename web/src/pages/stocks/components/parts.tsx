import type { CSSProperties } from 'react'
import styles from '../StocksPage.module.css'

// 주식 화면의 여러 곳에서 쓰는 작은 표시 요소

// 비교 번호. 색을 구분하기 어려워도 번호로 카드, 범례, 선, 표를 이어 볼 수 있다.
export function LineNo({ no, color, className = '', style }: { no: number; color: string; className?: string; style?: CSSProperties }) {
  return (
    <span aria-hidden="true" className={`${styles.lineNo} ${className}`} style={{ borderColor: color, ...style }}>
      {no}
    </span>
  )
}

export function NoValue() {
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="cs-sr-only">값 없음</span>
    </>
  )
}

// 불러오는 중인 값의 자리
export function LoadingBar({ width, height = 12 }: { width: number; height?: number }) {
  return <span aria-hidden="true" className={`cs-hatch ${styles.bar}`} style={{ width, height }} />
}

export function RetryButton({ retrying, onRetry }: { retrying: boolean; onRetry: () => void }) {
  return (
    <button type="button" className="cs-btn is-sm" disabled={retrying} onClick={onRetry}>
      {retrying ? '불러오는 중' : '다시 시도'}
    </button>
  )
}
