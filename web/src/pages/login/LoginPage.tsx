import { Navigate, useLocation } from 'react-router-dom'
import { authApi } from '../../shared/api/authApi.ts'
import { BrandLogo } from '../../shared/components/BrandLogo.tsx'
import { GoogleLogo, Icon } from '../../shared/components/Icon.tsx'
import { ROUTES } from '../../shared/constants/routes.ts'
import { useMe } from '../../shared/hooks/useMe.ts'
import styles from './LoginPage.module.css'

// Google 로그인 화면. 이미 로그인했으면 대시보드로 보낸다. 쓰던 중에 만료되어 왔으면(state.expired) 이유를 알린다.
export default function LoginPage() {
  const { data: me } = useMe()
  const expired = (useLocation().state as { expired?: boolean } | null)?.expired === true

  if (me) {
    return <Navigate to={ROUTES.dashboard} replace />
  }

  return (
    <div className={styles.page}>
      <main className={styles.frame}>
        <section className={styles.card}>
          <div className={styles.brand}>
            <BrandLogo symbolSize={32} wordmarkHeight={23} />
          </div>

          <div className={styles.content}>
            <span className={styles.tag}>AI 개발 어시스턴트</span>
            <div className={styles.headline}>
              <h1>
                질문하면,
                <br />
                코드로 답합니다
              </h1>
              <p>Google 계정으로 로그인하고 저장소에 대해 대화를 시작하세요. 이전 대화는 로그인하면 그대로 이어집니다.</p>
            </div>
            <div className={styles.actions}>
              {expired && (
                <div className="cs-notice is-error" role="alert">
                  로그인이 만료되었습니다. 다시 로그인해 주세요.
                </div>
              )}
              <a className={styles.googleButton} href={authApi.googleLoginUrl}>
                <GoogleLogo />
                Google로 계속하기
              </a>
              <p className={styles.hint}>처음이라면 같은 버튼으로 바로 가입됩니다.</p>
            </div>
            <div aria-hidden="true" className="cs-hatch" style={{ height: 10 }} />
            <ul className={styles.points}>
              <li>
                <span className={styles.pointIcon} style={{ background: '#ece8fd', color: '#5b3be0' }}>
                  <Icon name="lock" size={16} />
                </span>
                요청 권한은 이메일과 기본 프로필뿐입니다
              </li>
              <li>
                <span className={styles.pointIcon} style={{ background: '#edf8d4', color: '#5a7a12' }}>
                  <Icon name="chat" size={16} />
                </span>
                대화 기록은 내 계정에만 저장됩니다
              </li>
            </ul>
          </div>

          <p className={styles.footer}>계속하면 서비스 약관과 개인정보 처리방침에 동의하게 됩니다.</p>
        </section>
      </main>
    </div>
  )
}
