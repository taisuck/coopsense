import { useMemo, useState } from 'react'
import { Alert, Badge, Card } from 'react-bootstrap'
import { PagePagination } from '../../shared/components/PagePagination.tsx'
import { PageHeader } from '../../shared/components/PageHeader.tsx'
import { LoadError, Loading } from '../../shared/components/QueryState.tsx'
import { StockSearch } from './components/StockSearch.tsx'
import { WatchlistTable } from './components/WatchlistTable.tsx'
import { useAddWatchlistStock, useRemoveWatchlistStock, useStocks, useWatchlist } from './hooks/useWatchlist.ts'
import { PAGE_SIZE, type Stock } from './types.ts'

export default function WatchlistPage() {
  const stocks = useStocks()
  const watchlist = useWatchlist()
  const addStock = useAddWatchlistStock()
  const removeStock = useRemoveWatchlistStock()
  const [page, setPage] = useState(0)
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null)

  // 최근에 등록한 종목이 위에 오도록 뒤집는다.
  const items = useMemo(() => [...(watchlist.data ?? [])].reverse(), [watchlist.data])
  const registered = useMemo(() => new Set(items.map((s) => s.code)), [items])

  const total = items.length
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const current = Math.min(page, pageCount - 1)
  const rows = items.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE)
  const range = total ? `${current * PAGE_SIZE + 1}–${current * PAGE_SIZE + rows.length} / 전체 ${total}종목` : '0종목'

  const add = async (stock: Stock) => {
    setMessage(null)
    try {
      await addStock.mutateAsync(stock.code)
      setPage(0)
      setMessage({ tone: 'success', text: `${stock.name}을(를) 관심주식으로 등록했습니다.` })
    } catch (error) {
      setMessage({ tone: 'danger', text: (error as Error).message })
      throw error
    }
  }

  const remove = async (stock: Stock) => {
    setMessage(null)
    try {
      await removeStock.mutateAsync(stock.code)
      setMessage({ tone: 'success', text: `${stock.name}을(를) 관심주식에서 삭제했습니다.` })
    } catch (error) {
      setMessage({ tone: 'danger', text: (error as Error).message })
    }
  }

  return (
    <>
      <PageHeader title="관심주식" description="한국투자증권 종목을 검색해 관심주식으로 등록하고 관리합니다" />
      <Card as="section" className="border-0 shadow-sm">
        <Card.Body className="p-4 d-flex flex-column gap-4">
          {stocks.isError ? (
            <LoadError error={stocks.error} onRetry={() => void stocks.refetch()} />
          ) : (
            <StockSearch stocks={stocks.data ?? []} registered={registered} pending={addStock.isPending} onAdd={add} />
          )}
          {message && (
            <Alert variant={message.tone} dismissible onClose={() => setMessage(null)} className="mb-0" role={message.tone === 'danger' ? 'alert' : 'status'}>
              {message.text}
            </Alert>
          )}
          <div className="d-flex flex-column gap-3">
            <h2 className="h6 fw-bold mb-0">
              관심주식 목록{' '}
              <Badge bg="primary-subtle" text="primary-emphasis">
                {total}
              </Badge>
            </h2>
            {watchlist.isError ? (
              <LoadError error={watchlist.error} onRetry={() => void watchlist.refetch()} />
            ) : watchlist.isPending ? (
              <Loading />
            ) : total === 0 ? (
              <p className="text-center text-body-secondary my-4">등록된 관심주식이 없습니다. 위에서 종목을 검색해 등록하세요.</p>
            ) : (
              <>
                <WatchlistTable rows={rows} removing={removeStock.isPending ? (removeStock.variables ?? null) : null} onRemove={(stock) => void remove(stock)} />
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                  <span className="small text-body-secondary">{range}</span>
                  <PagePagination page={current} pageCount={pageCount} onChange={setPage} />
                </div>
              </>
            )}
          </div>
        </Card.Body>
      </Card>
    </>
  )
}
