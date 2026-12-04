import { Pagination } from 'react-bootstrap'

// 현재 페이지 앞뒤로 최대 5개 번호를 보여준다. page는 0부터 센다.
export function UserPagination({ page, pageCount, onChange }: { page: number; pageCount: number; onChange: (page: number) => void }) {
  const start = Math.max(0, Math.min(page - 2, pageCount - 5))
  const pages = Array.from({ length: Math.min(5, pageCount) }, (_, i) => start + i)

  return (
    <nav aria-label="페이지">
      <Pagination size="sm" className="mb-0">
        <Pagination.Prev disabled={page === 0} onClick={() => onChange(page - 1)}>
          이전
        </Pagination.Prev>
        {pages.map((p) => (
          <Pagination.Item key={p} active={p === page} onClick={() => onChange(p)}>
            {p + 1}
          </Pagination.Item>
        ))}
        <Pagination.Next disabled={page >= pageCount - 1} onClick={() => onChange(page + 1)}>
          다음
        </Pagination.Next>
      </Pagination>
    </nav>
  )
}
