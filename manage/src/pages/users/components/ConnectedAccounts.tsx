import { ListGroup } from 'react-bootstrap'
import type { IdentityRead } from '../../../shared/api/adminUsersApi.ts'
import { ProviderLogo } from '../../../shared/components/ProviderLogo.tsx'
import { SectionCard } from '../../../shared/components/SectionCard.tsx'
import { PROVIDERS, type LogoProvider } from '../../../shared/constants/providers.ts'
import { formatDate, formatDateTime } from '../../../shared/utils/format.ts'

export function ConnectedAccounts({ identities }: { identities: IdentityRead[] }) {
  return (
    <SectionCard title="연결된 소셜 계정">
      {identities.length === 0 ? (
        <p className="text-body-secondary mb-0">연결된 소셜 계정이 없습니다.</p>
      ) : (
        <ListGroup variant="flush">
          {identities.map((idt) => {
            const info = PROVIDERS[idt.provider as LogoProvider]
            return (
              <ListGroup.Item key={idt.id} className="px-0 d-flex align-items-center gap-3">
                {info && <ProviderLogo provider={info.id} size={36} />}
                <div className="flex-grow-1 text-truncate">
                  <div className="fw-medium">{info?.name ?? idt.provider}</div>
                  <div className="small text-body-secondary text-truncate">
                    {formatDate(idt.created_at)} 연결 · 최근 로그인 {formatDateTime(idt.last_login_at)}
                  </div>
                </div>
              </ListGroup.Item>
            )
          })}
        </ListGroup>
      )}
    </SectionCard>
  )
}
