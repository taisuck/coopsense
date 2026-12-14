import { useState, type FormEvent } from 'react'
import Modal from 'react-bootstrap/Modal'
import { Icon } from '../../../../shared/components/Icon.tsx'
import { useCreateApiKey } from '../hooks.ts'

// 새 키 만들기: 이름을 받아 발급하고, 원문 키를 이 창에서 한 번만 보여준다.
export function CreateKeyModal({ show, onClose }: { show: boolean; onClose: () => void }) {
  const [name, setName] = useState('')
  const [copied, setCopied] = useState(false)
  const create = useCreateApiKey()
  const created = create.data

  const close = () => {
    setName('')
    setCopied(false)
    create.reset()
    onClose()
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (name.trim()) create.mutate(name.trim())
  }

  const copy = async () => {
    if (!created) return
    await navigator.clipboard.writeText(created.key)
    setCopied(true)
  }

  return (
    <Modal show={show} onHide={close} centered contentClassName="rounded-4 border-0">
      <Modal.Header closeButton className="border-0 pb-0">
        <Modal.Title as="h2" className="cs-h2" style={{ fontSize: 18 }}>
          {created ? '키가 만들어졌습니다' : '새 키 만들기'}
        </Modal.Title>
      </Modal.Header>
      <Modal.Body className="d-flex flex-column gap-3">
        {created ? (
          <>
            <div className="cs-notice is-accent">
              <span className="cs-notice-icon">
                <Icon name="info" />
              </span>
              <span>이 키는 지금 한 번만 보입니다. 안전한 곳에 바로 저장하세요.</span>
            </div>
            <div className="d-flex align-items-center gap-2">
              <code className="cs-mono flex-grow-1 text-break p-3 rounded-3" style={{ background: '#f5f5f5', color: '#141414', fontSize: 13 }}>
                {created.key}
              </code>
              <button type="button" className="cs-icon-btn is-sm" aria-label="새 키 복사" title="복사" onClick={copy}>
                <Icon name="copy" size={16} />
              </button>
            </div>
            {copied && (
              <p role="status" className="cs-muted m-0">
                복사했습니다.
              </p>
            )}
            <div className="cs-form-actions">
              <button type="button" className="cs-btn is-dark" onClick={close}>
                확인
              </button>
            </div>
          </>
        ) : (
          <form className="d-flex flex-column gap-3" onSubmit={onSubmit}>
            <label className="cs-field">
              키 이름
              <input
                className="cs-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={50}
                placeholder="예: n8n 자동화"
                autoFocus
              />
              <span className="cs-help">읽기 권한(주식, 관심 주식, 피드)으로 발급하고 만료되지 않습니다.</span>
            </label>
            {create.isError && (
              <div className="cs-notice is-error" role="alert">
                {create.error.message}
              </div>
            )}
            <div className="cs-form-actions">
              <button type="button" className="cs-btn" onClick={close}>
                취소
              </button>
              <button type="submit" className="cs-btn is-dark" disabled={!name.trim() || create.isPending}>
                만들기
              </button>
            </div>
          </form>
        )}
      </Modal.Body>
    </Modal>
  )
}
