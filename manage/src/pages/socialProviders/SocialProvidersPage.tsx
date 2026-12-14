import { useState } from 'react'
import { Button, Card, Form } from 'react-bootstrap'
import { Icon } from '../../shared/components/Icon.tsx'
import { LinkButton } from '../../shared/components/LinkButton.tsx'
import { PageHeader } from '../../shared/components/PageHeader.tsx'
import { ProviderLogo } from '../../shared/components/ProviderLogo.tsx'
import { SubtleBadge } from '../../shared/components/SubtleBadge.tsx'
import { TwoColumn } from '../../shared/components/TwoColumn.tsx'
import { ROUTES } from '../../shared/constants/routes.ts'
import { ProviderSettingsForm } from './components/ProviderSettingsForm.tsx'
import { SignupPolicy } from './components/SignupPolicy.tsx'

export default function SocialProvidersPage() {
  const [enabled, setEnabled] = useState(true)

  return (
    <>
      <PageHeader
        title="소셜 인증 설정"
        description="Google OAuth 2.0 / OpenID Connect 연동을 관리합니다 (예시 데이터, 저장 API 준비 중)"
        actions={
          <>
            <LinkButton to={ROUTES.login} variant="outline-secondary" className="d-inline-flex align-items-center gap-2">
              <Icon name="eye" />
              <span>로그인 화면 보기</span>
            </LinkButton>
            <Button>설정 저장</Button>
          </>
        }
      />
      <Card className="border-0 shadow-sm">
        <Card.Body className="p-4 d-flex align-items-center gap-3">
          <ProviderLogo provider="google" size={44} />
          <div className="flex-grow-1">
            <div className="fw-bold">Google 로그인</div>
            <SubtleBadge tone={enabled ? 'success' : 'secondary'}>{enabled ? '사용 중' : '사용 안 함'}</SubtleBadge>
          </div>
          <Form.Check
            type="switch"
            className="mb-0"
            aria-label="Google 로그인 사용"
            checked={enabled}
            onChange={() => setEnabled((v) => !v)}
          />
        </Card.Body>
      </Card>
      <TwoColumn main={<ProviderSettingsForm />} side={<SignupPolicy />} />
    </>
  )
}
