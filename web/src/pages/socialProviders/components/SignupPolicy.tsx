import { useState } from 'react'
import { Form } from 'react-bootstrap'
import { SectionCard } from '../../../shared/components/SectionCard.tsx'
import { POLICIES, type PolicyId } from '../data.ts'

export function SignupPolicy() {
  const [policy, setPolicy] = useState<Record<PolicyId, boolean>>({ autoSignup: true, needApproval: true, linkSameEmail: true })

  return (
    <SectionCard title="가입 · 연결 정책">
      <div className="d-flex flex-column gap-3">
        {POLICIES.map((p) => (
          <Form.Check key={p.id} type="switch" id={`policy-${p.id}`}>
            <Form.Check.Input checked={policy[p.id]} onChange={() => setPolicy((s) => ({ ...s, [p.id]: !s[p.id] }))} />
            <Form.Check.Label className="fw-medium">{p.label}</Form.Check.Label>
            <Form.Text as="div">{p.help}</Form.Text>
          </Form.Check>
        ))}
        <Form.Group controlId="allowed-domain">
          <Form.Label>허용 이메일 도메인</Form.Label>
          <Form.Control defaultValue="example.com" />
        </Form.Group>
        <Form.Group controlId="default-role">
          <Form.Label>신규 가입 기본 역할</Form.Label>
          <Form.Select>
            <option>일반</option>
            <option>개발자</option>
            <option>매니저</option>
          </Form.Select>
        </Form.Group>
      </div>
    </SectionCard>
  )
}
