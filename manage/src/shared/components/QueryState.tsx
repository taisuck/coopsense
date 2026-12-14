import { Alert, Button, Spinner } from 'react-bootstrap'

// 데이터를 불러오는 중이거나 실패했을 때 보여줄 공통 표시
export function Loading({ label = '불러오는 중' }: { label?: string }) {
  return (
    <div className="d-flex justify-content-center py-4">
      <Spinner animation="border" variant="primary" role="status" size="sm">
        <span className="visually-hidden">{label}</span>
      </Spinner>
    </div>
  )
}

export function LoadError({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  return (
    <Alert variant="danger" className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-0">
      <span>{error.message}</span>
      {onRetry && (
        <Button size="sm" variant="outline-danger" onClick={onRetry}>
          다시 시도
        </Button>
      )}
    </Alert>
  )
}
