import type { Me } from '../types/user.ts'

// 프로필 사진이 있으면 사진을, 없으면 이름의 첫 글자를 보여준다.
export function UserAvatar({ me, size = 40, fontSize = 14 }: { me: Me | null | undefined; size?: number; fontSize?: number }) {
  const initial = (me?.name || me?.email || '나').trim().charAt(0).toUpperCase()
  return (
    <span className="cs-avatar" style={{ width: size, height: size, fontSize }} title={me?.email ?? undefined}>
      {me?.picture ? <img src={me.picture} alt="" referrerPolicy="no-referrer" /> : initial}
    </span>
  )
}
