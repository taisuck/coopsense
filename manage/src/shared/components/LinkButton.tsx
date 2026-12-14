import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

// 화면 이동용 버튼 모양 링크 (react-router Link + Bootstrap 버튼 클래스)
export function LinkButton({
  to,
  variant = 'primary',
  size,
  className = '',
  ariaLabel,
  children,
}: {
  to: string
  variant?: string
  size?: 'sm' | 'lg'
  className?: string
  ariaLabel?: string
  children: ReactNode
}) {
  const classes = ['btn', `btn-${variant}`, size && `btn-${size}`, className].filter(Boolean).join(' ')
  return (
    <Link to={to} className={classes} aria-label={ariaLabel}>
      {children}
    </Link>
  )
}
