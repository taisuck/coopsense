import { Table } from 'react-bootstrap'
import type { Stock } from '../types.ts'

export function WatchlistTable({ rows }: { rows: Stock[] }) {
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
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id}>
              <td className="fw-medium">{s.name}</td>
              <td className="text-body-secondary num">{s.code}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  )
}
