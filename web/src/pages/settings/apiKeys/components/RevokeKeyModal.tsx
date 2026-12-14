import Modal from 'react-bootstrap/Modal'
import { useRevokeApiKey } from '../hooks.ts'
import type { ApiKey } from '../types.ts'

// 키 삭제 확인. 삭제(폐기)하면 그 키로 들어오는 요청은 바로 거절된다.
export function RevokeKeyModal({ apiKey, onClose }: { apiKey: ApiKey | null; onClose: () => void }) {
  const revoke = useRevokeApiKey()

  const close = () => {
    revoke.reset()
    onClose()
  }

  return (
    <Modal show={apiKey !== null} onHide={close} centered contentClassName="rounded-4 border-0">
      <Modal.Header closeButton className="border-0 pb-0">
        <Modal.Title as="h2" className="cs-h2" style={{ fontSize: 18 }}>
          키 삭제
        </Modal.Title>
      </Modal.Header>
      <Modal.Body className="d-flex flex-column gap-3">
        <p className="m-0" style={{ fontSize: 14, lineHeight: 1.6 }}>
          <strong>{apiKey?.name}</strong> 키를 삭제할까요? 이 키를 쓰는 연동은 바로 동작하지 않으며, 되돌릴 수 없습니다.
        </p>
        {revoke.isError && (
          <div className="cs-notice is-error" role="alert">
            {revoke.error.message}
          </div>
        )}
        <div className="cs-form-actions">
          <button type="button" className="cs-btn" onClick={close}>
            취소
          </button>
          <button
            type="button"
            className="cs-btn is-dark"
            style={{ background: '#e5484d' }}
            disabled={revoke.isPending}
            onClick={() => apiKey && revoke.mutate(apiKey.id, { onSuccess: close })}
          >
            삭제
          </button>
        </div>
      </Modal.Body>
    </Modal>
  )
}
