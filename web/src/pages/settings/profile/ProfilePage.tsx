import { Icon } from '../../../shared/components/Icon.tsx'
import { UserAvatar } from '../../../shared/components/UserAvatar.tsx'
import { useMe } from '../../../shared/hooks/useMe.ts'

// 설정 · 프로필 수정. 프로필을 바꾸는 API가 아직 없어 내 정보를 보여주기만 하고 저장은 막아 둔다.
export default function ProfilePage() {
  const { data: me } = useMe()

  return (
    <main className="cs-main">
      <div className="cs-page-head">
        <h1>프로필 수정</h1>
        <p>대화와 공유 화면에 보이는 내 정보를 바꿉니다.</p>
      </div>
      <form className="d-flex flex-column" style={{ gap: 28, maxWidth: 640 }} onSubmit={(e) => e.preventDefault()}>
        <div className="cs-notice">
          <span className="cs-notice-icon">
            <Icon name="info" />
          </span>
          <span>프로필 저장 기능은 준비 중입니다. 지금은 Google 계정의 정보를 그대로 보여줍니다.</span>
        </div>
        <div className="d-flex align-items-center flex-wrap" style={{ gap: 18 }}>
          <UserAvatar me={me} size={72} fontSize={26} />
          <div className="d-flex flex-wrap" style={{ gap: 8 }}>
            <button type="button" className="cs-btn" disabled>
              사진 변경
            </button>
            <button type="button" className="cs-btn is-danger" disabled>
              사진 삭제
            </button>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 18 }}>
          <label className="cs-field">
            이름
            <input type="text" className="cs-input" defaultValue={me?.name ?? ''} placeholder="이름" disabled />
          </label>
          <label className="cs-field">
            표시 이름
            <input type="text" className="cs-input" placeholder="대화에 보일 이름" disabled />
          </label>
        </div>
        <label className="cs-field">
          이메일
          <input type="email" className="cs-input" value={me?.email ?? ''} readOnly />
          <span className="cs-help">Google 계정의 이메일입니다. Google에서 바꾸면 다음 로그인 때 반영됩니다.</span>
        </label>
        <label className="cs-field">
          소개
          <textarea className="cs-input" rows={3} placeholder="간단한 소개" disabled />
        </label>
        <div className="cs-form-actions">
          <button type="button" className="cs-btn" disabled>
            취소
          </button>
          <button type="submit" className="cs-btn is-dark" disabled>
            저장
          </button>
        </div>
      </form>
    </main>
  )
}
