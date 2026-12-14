// Bootstrap Icons 글꼴 아이콘. name은 https://icons.getbootstrap.com 의 이름이다.
export function Icon({ name, size = 16 }: { name: string; size?: number }) {
  return (
    <i
      className={`bi bi-${name} d-inline-flex flex-shrink-0`}
      style={{ fontSize: size, lineHeight: 1 }}
      aria-hidden="true"
    />
  )
}
