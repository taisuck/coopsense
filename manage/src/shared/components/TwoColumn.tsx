import type { ReactNode } from 'react'

// 넓은 왼쪽(2) + 좁은 오른쪽(1) 배치. 좁은 화면에서는 위아래로 쌓인다.
export function TwoColumn({ main, side, align = 'stretch' }: { main: ReactNode; side: ReactNode; align?: 'stretch' | 'start' }) {
  return (
    <div className={`d-flex flex-wrap gap-3 align-items-${align}`}>
      <div className="d-grid" style={{ flex: '2 1 520px', minWidth: 0 }}>
        {main}
      </div>
      <div className="d-grid" style={{ flex: '1 1 300px', minWidth: 0 }}>
        {side}
      </div>
    </div>
  )
}
