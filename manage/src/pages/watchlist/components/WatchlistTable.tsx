import { Button, Table } from 'react-bootstrap'
import { Icon } from '../../../shared/components/Icon.tsx'
import type { Stock } from '../types.ts'

interface Props {
  rows: Stock[]
  // 삭제 요청 중인 종목 코드. 그 행의 버튼만 막는다.
  removing: string | null
  onRemove: (stock: Stock) => void
}

export function WatchlistTable({ rows, removing, onRemove }: Props) {
  return (
    <div className="table-responsive">
      <Table hover className="align-middle mb-0">
        <thead className="table-light">
          <tr>
            <th scope="col" className="text-nowrap">
              종목
            </th>
            <th scope="col" className="text-nowrap">
              종목코드
            </th>
            <th scope="col" className="text-nowrap text-end">
              작업
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id}>
              <td className="fw-medium">{s.name}</td>
              <td className="text-body-secondary num">{s.code}</td>
              <td className="text-nowrap text-end">
                <Button
                  size="sm"
                  variant="outline-danger"
                  className="d-inline-flex align-items-center gap-1"
                  disabled={removing === s.code}
                  aria-label={`${s.name} 삭제`}
                  onClick={() => onRemove(s)}
                >
                  <Icon name="trash" size={14} />
                  <span>삭제</span>
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  )
}
