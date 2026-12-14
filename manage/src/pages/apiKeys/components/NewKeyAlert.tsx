import { useState } from 'react'
import { Alert, Button, Form, InputGroup } from 'react-bootstrap'
import { Icon } from '../../../shared/components/Icon.tsx'

// 발급 직후 원문 키를 한 번만 보여준다. 닫으면 다시 볼 수 없다.
export function NewKeyAlert({ value, onDismiss }: { value: string; onDismiss: () => void }) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Alert variant="success" className="d-flex flex-column gap-2 mb-0" role="status">
      <div className="fw-bold">API 키가 생성되었습니다</div>
      <div className="small">이 키는 지금 한 번만 표시됩니다. 닫으면 다시 볼 수 없으니 안전한 곳에 복사해 두세요.</div>
      <InputGroup>
        <Form.Control readOnly className="font-monospace" aria-label="새 API 키" value={value} onFocus={(e) => e.target.select()} />
        <Button variant="success" className="d-inline-flex align-items-center gap-2" onClick={() => void copy()}>
          <Icon name="clipboard" />
          <span>{copied ? '복사됨' : '복사'}</span>
        </Button>
        <Button variant="outline-success" onClick={onDismiss}>
          닫기
        </Button>
      </InputGroup>
    </Alert>
  )
}
