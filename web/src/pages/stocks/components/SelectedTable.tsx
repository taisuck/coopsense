import type { ComparedStock } from '../types.ts'
import { changeColor, formatChange, formatPrice } from '../format.ts'

// 비교 중인 종목의 현재가와 기간 등락, 최고, 최저
export function SelectedTable({ stocks }: { stocks: ComparedStock[] }) {
  return (
    <div className="cs-table-wrap">
      <table className="cs-table" style={{ minWidth: 560 }}>
        <thead>
          <tr>
            <th scope="col">종목</th>
            <th scope="col" className="is-right">현재가</th>
            <th scope="col" className="is-right">기간 등락</th>
            <th scope="col" className="is-right">기간 최고</th>
            <th scope="col" className="is-right">기간 최저</th>
          </tr>
        </thead>
        <tbody>
          {stocks.length === 0 && (
            <tr>
              <td colSpan={5} className="cs-muted">
                선택한 종목이 없습니다.
              </td>
            </tr>
          )}
          {stocks.map((s) => {
            const change = s.returns[s.returns.length - 1]
            return (
              <tr key={s.code}>
                <td style={{ padding: '12px 16px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 500 }}>
                    <span style={{ width: 10, height: 10, borderRadius: 3, background: s.color }} />
                    {s.name}
                  </span>{' '}
                  <span className="cs-mono" style={{ fontSize: 12, color: '#3b3b3b' }}>
                    {s.code}
                  </span>
                </td>
                <td className="is-right cs-num" style={{ padding: '12px 16px' }}>
                  {formatPrice(s.prices[s.prices.length - 1])}
                </td>
                <td className="is-right cs-num" style={{ padding: '12px 16px', color: changeColor(change), fontWeight: 500 }}>
                  {formatChange(change)}
                </td>
                <td className="is-right cs-num" style={{ padding: '12px 16px' }}>
                  {formatPrice(Math.max(...s.prices))}
                </td>
                <td className="is-right cs-num" style={{ padding: '12px 16px' }}>
                  {formatPrice(Math.min(...s.prices))}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
