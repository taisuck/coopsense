import { useState } from 'react'
import { Alert, Button, Col, Form, Row } from 'react-bootstrap'
import { Link } from 'react-router-dom'
import { AuthLayout } from '../../shared/components/AuthLayout.tsx'
import { ProviderLogo } from '../../shared/components/ProviderLogo.tsx'
import { ROUTES } from '../../shared/constants/routes.ts'

const STEPS = ['소셜 인증', '추가 정보', '관리자 승인']
const CURRENT_STEP = 1

// 소셜 계정으로 처음 들어온 사용자의 추가 정보 입력
export default function SocialSignupPage() {
  const [agreed, setAgreed] = useState(false)

  return (
    <AuthLayout
      subtitle="처음 방문하셨네요"
      footer={
        <>
          이미 계정이 있다면{' '}
          <Link to={ROUTES.login} className="text-decoration-none">
            로그인
          </Link>
        </>
      }
    >
      <ol className="d-flex list-unstyled gap-2 mb-0 small" aria-label="가입 단계">
        {STEPS.map((step, i) => (
          <li
            key={step}
            className={`flex-fill border-top border-3 pt-2 ${i <= CURRENT_STEP ? 'border-primary' : 'text-body-secondary'} ${i === CURRENT_STEP ? 'fw-bold' : ''}`}
            aria-current={i === CURRENT_STEP ? 'step' : undefined}
          >
            {i + 1}. {step}
          </li>
        ))}
      </ol>
      <h1 className="h4 fw-bold mb-0">추가 정보를 입력해 주세요</h1>
      <Alert variant="light" className="border d-flex align-items-center gap-2 mb-0">
        <ProviderLogo provider="google" size={32} />
        <span className="small">Google 계정에서 이름과 이메일을 가져왔습니다.</span>
      </Alert>
      <Form.Group controlId="signup-name">
        <Form.Label>이름</Form.Label>
        <Form.Control defaultValue="이서연" readOnly />
      </Form.Group>
      <Form.Group controlId="signup-email">
        <Form.Label>이메일</Form.Label>
        <Form.Control type="email" defaultValue="seoyeon.lee@example.com" readOnly />
      </Form.Group>
      <Row className="g-2">
        <Col sm={6}>
          <Form.Group controlId="signup-dept">
            <Form.Label>부서</Form.Label>
            <Form.Select>
              <option>개발팀</option>
              <option>운영팀</option>
              <option>기획팀</option>
            </Form.Select>
          </Form.Group>
        </Col>
        <Col sm={6}>
          <Form.Group controlId="signup-phone">
            <Form.Label>연락처</Form.Label>
            <Form.Control type="tel" placeholder="010-0000-0000" />
          </Form.Group>
        </Col>
      </Row>
      <Form.Check
        id="signup-terms"
        checked={agreed}
        onChange={() => setAgreed((v) => !v)}
        label={<span className="small">이용약관 및 개인정보 처리방침에 동의합니다 (필수)</span>}
      />
      <Button size="lg" className="fs-6" disabled={!agreed}>
        가입 승인 요청
      </Button>
    </AuthLayout>
  )
}
