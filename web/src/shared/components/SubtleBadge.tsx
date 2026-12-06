import type { ReactNode } from 'react'
import { Badge } from 'react-bootstrap'

export type Tone = 'primary' | 'secondary' | 'success' | 'warning' | 'danger'

// 연한 배경 + 진한 글자 배지 (bg-*-subtle, text-*-emphasis)
export function SubtleBadge({ tone, pill, className, children }: { tone: Tone; pill?: boolean; className?: string; children: ReactNode }) {
  return (
    <Badge bg={`${tone}-subtle`} text={`${tone}-emphasis`} pill={pill} className={className}>
      {children}
    </Badge>
  )
}
