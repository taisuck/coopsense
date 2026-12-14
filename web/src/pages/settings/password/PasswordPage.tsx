import { Icon } from '../../../shared/components/Icon.tsx'

// 설정 · 비밀번호. 이메일 로그인과 비밀번호 API가 아직 없어 입력을 막아 둔다.
export default function PasswordPage() {
  return (
    <main className="cs-main">
      <div className="cs-page-head">
        <h1>비밀번호</h1>
        <p>이메일 로그인에 쓰는 비밀번호를 만들거나 바꿉니다.</p>
      </div>
      <form className="d-flex flex-column" style={{ gap: 22, maxWidth: 520 }} onSubmit={(e) => e.preventDefault()}>
        <div className="cs-notice">
          <span className="cs-notice-icon">
            <Icon name="info" />
          </span>
          <span>
            Google로 로그인하는 계정은 비밀번호 없이 로그인합니다. 이메일로도 로그인하려면 여기서 비밀번호를 만드세요. (준비 중)
          </span>
        </div>
        <label className="cs-field">
          현재 비밀번호
          <input type="password" className="cs-input" autoComplete="current-password" disabled />
        </label>
        <label className="cs-field">
          새 비밀번호
          <input type="password" className="cs-input" autoComplete="new-password" disabled />
          <span className="cs-help">8자 이상, 문자와 숫자를 섞어 주세요.</span>
        </label>
        <label className="cs-field">
          새 비밀번호 확인
          <input type="password" className="cs-input" autoComplete="new-password" disabled />
        </label>
        <div className="cs-form-actions">
          <button type="button" className="cs-btn" disabled>
            취소
          </button>
          <button type="submit" className="cs-btn is-dark" disabled>
            비밀번호 변경
          </button>
        </div>
      </form>
    </main>
  )
}
