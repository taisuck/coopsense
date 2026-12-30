import { Badge } from 'react-bootstrap'
import { SubtleBadge, type Tone } from '../../../shared/components/SubtleBadge.tsx'

const TONE: Record<string, Tone | undefined> = { INFO: 'primary', WARNING: 'warning', ERROR: 'danger' }

export function LogLevelBadge({ level }: { level: string }) {
  if (level === 'CRITICAL') return <Badge bg="danger">{level}</Badge>
  return <SubtleBadge tone={TONE[level] ?? 'secondary'}>{level}</SubtleBadge>
}
