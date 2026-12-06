import { Alert, Form } from 'react-bootstrap'
import { AuthLayout } from '../../shared/components/AuthLayout.tsx'
import { BrandSymbol } from '../../shared/components/BrandLogo.tsx'
import { Icon } from '../../shared/components/Icon.tsx'
import { LinkButton } from '../../shared/components/LinkButton.tsx'
import { ProviderLogo } from '../../shared/components/ProviderLogo.tsx'
import { SubtleBadge } from '../../shared/components/SubtleBadge.tsx'
import { ROUTES } from '../../shared/constants/routes.ts'

// 소셜 인증 후 같은 이메일의 기존 계정이 있을 때 연결을 확인한다.
export default function SocialLinkPage({ showError = false }: { showError?: boolean }) {
  return (
    <AuthLayout subtitle="Google 인증이 완료되었습니다" footer="연결한 계정은 사용자 상세 화면에서 해제할 수 있습니다">
      <div className="text-center">
        <div className="d-flex justify-content-center align-items-center gap-3 mb-3">
          <ProviderLogo provider="google" size={48} />
          <span className="text-body-secondary">
            <Icon name="arrow-left-right" size={22} />
          </span>
          <BrandSymbol size={52} label="coopsense" />
        </div>
        <h1 className="h4 fw-bold">기존 계정에 연결할까요?</h1>
        <p className="text-body-secondary mb-0">같은 이메일로 가입된 계정이 있습니다.</p>
      </div>
      {showError && (
        <Alert variant="danger" className="d-flex gap-2 mb-0">
          <Icon name="exclamation-triangle" />
          <span>비밀번호가 일치하지 않습니다. 다시 입력해 주세요.</span>
        </Alert>
      )}
      <div className="border rounded-3 p-3 d-flex align-items-center gap-3">
        <span
          className="d-inline-flex align-items-center justify-content-center rounded-circle bg-primary-subtle text-primary-emphasis fw-bold flex-shrink-0"
          style={{ width: 44, height: 44 }}
          aria-hidden="true"
        >
          김
        </span>
        <div className="flex-grow-1">
          <div className="fw-bold">김민준</div>
          <div className="small text-body-secondary">minjun.kim@example.com</div>
        </div>
        <SubtleBadge tone="success">이메일 인증됨</SubtleBadge>
      </div>
      <Form.Group controlId="link-password">
        <Form.Label>본인 확인용 비밀번호</Form.Label>
        <Form.Control type="password" placeholder="기존 계정 비밀번호" autoComplete="current-password" />
      </Form.Group>
      <LinkButton to={ROUTES.dashboard} size="lg" className="fs-6">
        확인하고 계정 연결
      </LinkButton>
      <LinkButton to={ROUTES.login} variant="outline-secondary">
        취소하고 로그인으로 돌아가기
      </LinkButton>
    </AuthLayout>
  )
}
