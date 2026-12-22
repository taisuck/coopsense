import { useNavigate } from 'react-router-dom'
import { Icon } from '../../../shared/components/Icon.tsx'
import { ROUTES } from '../../../shared/constants/routes.ts'

// 입력 영역 위 안내 (4.11~4.15). 한 번에 하나만 보인다.
export type NoticeKind = 'conflict' | 'busy' | 'invalid' | 'network' | 'session'

const TEXT: Record<NoticeKind, string> = {
  conflict: '아직 답변을 기다리는 질문이 있습니다. 답변이 끝나면 다시 보내 주세요.',
  busy: '지금은 질문이 많아 받을 수 없습니다. 잠시 후 다시 시도해 주세요.',
  invalid: '질문을 보낼 수 없습니다. 빈 질문이 아닌지, 2,000자를 넘지 않는지 확인해 주세요.',
  network: '질문을 보내지 못했습니다. 연결을 확인하고 다시 시도해 주세요.',
  session: '로그인이 만료되었습니다. 다시 로그인해 주세요.',
}

export function ComposerNotice({ kind }: { kind: NoticeKind }) {
  const navigate = useNavigate()
  if (kind === 'conflict') {
    return (
      <div className="cs-notice is-accent" role="status">
        <span className="cs-notice-icon">
          <Icon name="info" size={18} />
        </span>
        <span>{TEXT.conflict}</span>
      </div>
    )
  }
  return (
    <div className="cs-notice is-error" role="alert" style={{ alignItems: 'center' }}>
      <span style={{ flex: 1 }}>{TEXT[kind]}</span>
      {kind === 'session' && (
        <button type="button" className="cs-btn is-sm is-dark" onClick={() => navigate(ROUTES.login)}>
          다시 로그인
        </button>
      )}
    </div>
  )
}
