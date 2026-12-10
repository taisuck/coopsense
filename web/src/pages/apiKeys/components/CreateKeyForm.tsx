import { useState, type FormEvent } from 'react'
import { Alert, Button, Card, Form } from 'react-bootstrap'
import { EXPIRY_OPTIONS, SCOPE_PRESETS, type ApiKeyCreate } from '../types.ts'

interface Props {
  pending: boolean
  error: Error | null
  onCancel: () => void
  onCreate: (body: ApiKeyCreate) => void
}

// 새 API 키 이름, 권한, 만료를 정한다.
export function CreateKeyForm({ pending, error, onCancel, onCreate }: Props) {
  const [name, setName] = useState('')
  const [preset, setPreset] = useState(0)
  const [expiry, setExpiry] = useState(1)
  const trimmed = name.trim()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!trimmed) return
    onCreate({ name: trimmed, scopes: SCOPE_PRESETS[preset].scopes, expires_in_days: EXPIRY_OPTIONS[expiry].days })
  }

  return (
    <Card as="section" className="border-0 shadow-sm">
      <Card.Body as={Form} onSubmit={submit} className="p-4 d-flex flex-column gap-3">
        <h2 className="h6 fw-bold mb-0">새 API 키</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
          <Form.Group controlId="ak-name">
            <Form.Label className="small fw-medium">이름</Form.Label>
            <Form.Control placeholder="예: 운영 서버" maxLength={50} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </Form.Group>
          <Form.Group controlId="ak-scope">
            <Form.Label className="small fw-medium">권한</Form.Label>
            <Form.Select value={preset} onChange={(e) => setPreset(Number(e.target.value))}>
              {SCOPE_PRESETS.map((p, i) => (
                <option key={p.label} value={i}>
                  {p.label}
                </option>
              ))}
            </Form.Select>
            <Form.Text className="small">{SCOPE_PRESETS[preset].scopes.join(', ')}</Form.Text>
          </Form.Group>
          <Form.Group controlId="ak-exp">
            <Form.Label className="small fw-medium">만료</Form.Label>
            <Form.Select value={expiry} onChange={(e) => setExpiry(Number(e.target.value))}>
              {EXPIRY_OPTIONS.map((o, i) => (
                <option key={o.label} value={i}>
                  {o.label}
                </option>
              ))}
            </Form.Select>
          </Form.Group>
        </div>
        {error && (
          <Alert variant="danger" className="mb-0 py-2">
            {error.message}
          </Alert>
        )}
        <div className="d-flex gap-2 justify-content-end">
          <Button variant="light" onClick={onCancel}>
            취소
          </Button>
          <Button type="submit" disabled={!trimmed || pending}>
            키 생성
          </Button>
        </div>
      </Card.Body>
    </Card>
  )
}
