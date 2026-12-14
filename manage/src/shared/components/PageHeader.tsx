import type { ReactNode } from 'react'

// 관리 화면 상단 제목, 설명, 오른쪽 버튼 영역
export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
      <div>
        <h1 className="h3 fw-bold mb-1">{title}</h1>
        {description && <p className="text-body-secondary mb-0">{description}</p>}
      </div>
      {actions && <div className="d-flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}
