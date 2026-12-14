import { Alert, Button } from 'react-bootstrap'
import type { UserStatus } from '../../../shared/types/user.ts'
import { useBulkStatus } from '../hooks/useUserMutations.ts'
import { useUserFilterStore } from '../stores/useUserFilterStore.ts'

// 선택한 회원을 한 번에 활성화/비활성화한다. 일부 실패하면 사유를 보여준다.
export function BulkActions() {
  const { selected, setSelected } = useUserFilterStore()
  const bulk = useBulkStatus()

  const run = (status: UserStatus) =>
    bulk.mutate({ user_ids: selected, status }, { onSuccess: (result) => setSelected(result.failed.map((f) => f.user_id)) })

  const failed = bulk.data?.failed ?? []

  return (
    <>
      {selected.length > 0 && (
        <div className="d-flex align-items-center gap-2 ms-auto">
          <span className="small fw-bold">{selected.length}명 선택</span>
          <Button size="sm" variant="outline-secondary" disabled={bulk.isPending} onClick={() => run('active')}>
            활성화
          </Button>
          <Button size="sm" variant="outline-danger" disabled={bulk.isPending} onClick={() => run('disabled')}>
            비활성화
          </Button>
        </div>
      )}
      {bulk.isError && (
        <Alert variant="danger" className="w-100 mb-0 py-2">
          {bulk.error.message}
        </Alert>
      )}
      {failed.length > 0 && (
        <Alert variant="warning" className="w-100 mb-0 py-2">
          {failed.length}명은 바꾸지 못했습니다: {[...new Set(failed.map((f) => f.reason))].join(', ')}
        </Alert>
      )}
    </>
  )
}
