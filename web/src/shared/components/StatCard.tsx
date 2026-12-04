import { Card } from 'react-bootstrap'
import { Icon } from './Icon.tsx'
import type { Tone } from './SubtleBadge.tsx'

export interface StatCardProps {
  label: string
  value: string | number
  caption: string
  icon: string
  tone: Tone
}

// 숫자 요약 카드
export function StatCard({ label, value, caption, icon, tone }: StatCardProps) {
  return (
    <Card className="border-0 shadow-sm">
      <Card.Body className="d-flex justify-content-between align-items-start gap-2">
        <div>
          <div className="small text-body-secondary">{label}</div>
          <div className="fs-3 fw-bold">{value}</div>
          <div className="small text-body-secondary">{caption}</div>
        </div>
        <span className={`rounded-3 bg-${tone}-subtle text-${tone}-emphasis d-inline-flex p-2`}>
          <Icon name={icon} size={22} />
        </span>
      </Card.Body>
    </Card>
  )
}

// 요약 카드를 화면 폭에 맞춰 나란히 놓는다.
export function StatGrid({ items }: { items: StatCardProps[] }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
      {items.map((item) => (
        <StatCard key={item.label} {...item} />
      ))}
    </div>
  )
}
