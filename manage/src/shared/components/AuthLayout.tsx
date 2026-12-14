import type { ReactNode } from 'react'
import { Card } from 'react-bootstrap'
import { BrandLogo } from './BrandLogo.tsx'

// 로그인, 계정 연결, 가입 화면의 가운데 카드 배치
export function AuthLayout({ subtitle, footer, children }: { subtitle: string; footer?: ReactNode; children: ReactNode }) {
  return (
    <div className="d-flex flex-column align-items-center justify-content-center bg-body-tertiary p-3" style={{ minHeight: '100vh' }}>
      <div className="mb-2">
        <BrandLogo />
      </div>
      <p className="text-body-secondary mb-4 text-center">{subtitle}</p>
      <Card className="border-0 shadow w-100" style={{ maxWidth: 440 }}>
        <Card.Body className="p-4 d-flex flex-column gap-3">{children}</Card.Body>
      </Card>
      {footer && <p className="small text-body-secondary mt-4 mb-0 text-center">{footer}</p>}
    </div>
  )
}
