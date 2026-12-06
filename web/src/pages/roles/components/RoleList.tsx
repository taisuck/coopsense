import { ListGroup } from 'react-bootstrap'
import { SectionCard } from '../../../shared/components/SectionCard.tsx'
import type { RoleInfo } from '../data.ts'

export function RoleList({ roles, current, onSelect }: { roles: RoleInfo[]; current: number; onSelect: (index: number) => void }) {
  return (
    <SectionCard title="역할 목록">
      <ListGroup variant="flush">
        {roles.map((r, i) => (
          <ListGroup.Item key={r.name} as="button" type="button" action active={i === current} className="rounded-2" onClick={() => onSelect(i)}>
            <span className="d-flex justify-content-between fw-bold">
              <span>{r.name}</span>
              <span>{r.members}명</span>
            </span>
            <span className="d-block small">{r.description}</span>
          </ListGroup.Item>
        ))}
      </ListGroup>
    </SectionCard>
  )
}
