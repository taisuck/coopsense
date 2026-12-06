import { Badge, Button, Form, InputGroup } from 'react-bootstrap'
import { Icon } from '../../../shared/components/Icon.tsx'
import { SectionCard } from '../../../shared/components/SectionCard.tsx'
import { GOOGLE_SCOPES, REDIRECT_URI } from '../data.ts'

export function ProviderSettingsForm() {
  const redirectUri = REDIRECT_URI

  return (
    <SectionCard title="Google 연동 정보">
      <div className="d-flex flex-column gap-3">
        <Form.Group controlId="client-id">
          <Form.Label>Client ID</Form.Label>
          <Form.Control className="font-monospace" placeholder="[CLIENT_ID]" />
        </Form.Group>
        <Form.Group controlId="client-secret">
          <Form.Label>Client Secret</Form.Label>
          <InputGroup>
            <Form.Control type="password" placeholder="저장된 값은 다시 표시하지 않습니다" autoComplete="off" />
            <Button variant="outline-secondary">재발급 값 등록</Button>
          </InputGroup>
        </Form.Group>
        <Form.Group controlId="redirect-uri">
          <Form.Label>Redirect URI</Form.Label>
          <InputGroup>
            <Form.Control className="font-monospace" value={redirectUri} readOnly />
            <Button
              variant="outline-secondary"
              aria-label="Redirect URI 복사"
              onClick={() => void navigator.clipboard?.writeText(redirectUri)}
            >
              <Icon name="clipboard" />
            </Button>
          </InputGroup>
          <Form.Text>제공자 콘솔에 같은 주소를 등록하세요.</Form.Text>
        </Form.Group>
        <fieldset>
          <legend className="form-label fs-6">요청 권한 (Scope)</legend>
          <div className="d-flex flex-wrap gap-2">
            {GOOGLE_SCOPES.map((s) => (
              <Badge key={s} bg="secondary-subtle" text="secondary-emphasis" className="fs-6 fw-normal font-monospace">
                {s}
              </Badge>
            ))}
          </div>
        </fieldset>
        <div className="d-flex gap-2">
          <Button variant="outline-primary" className="d-inline-flex align-items-center gap-2">
            <Icon name="plug" />
            <span>연결 테스트</span>
          </Button>
        </div>
      </div>
    </SectionCard>
  )
}
