import { initialOf } from '../utils/format.ts'

// 사용자 프로필 사진. 사진이 없으면 이름 첫 글자를 보여준다.
export function UserAvatar({ name, email, picture, size = 36 }: { name: string | null; email: string | null; picture: string | null; size?: number }) {
  if (picture) {
    return <img src={picture} alt="" width={size} height={size} className="rounded-circle flex-shrink-0" referrerPolicy="no-referrer" />
  }
  return (
    <span
      className="d-inline-flex align-items-center justify-content-center rounded-circle bg-secondary-subtle fw-bold flex-shrink-0"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {initialOf(name, email)}
    </span>
  )
}
