import type { ReactNode } from 'react'
import { Card } from 'react-bootstrap'

// 제목이 있는 흰색 카드. action은 제목 오른쪽에 둔다.
export function SectionCard({ title, action, children }: { title: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <Card as="section" className="border-0 shadow-sm">
      <Card.Body className="p-4">
        <div className="d-flex justify-content-between align-items-center mb-3">
          <h2 className="h6 fw-bold mb-0">{title}</h2>
          {action}
        </div>
        {children}
      </Card.Body>
    </Card>
  )
}
