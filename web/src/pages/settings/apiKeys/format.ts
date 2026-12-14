// 만든 날: 2026.12.10
export function formatDate(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`
}

// 마지막 사용: 방금 전, 3분 전, 2시간 전, 어제, 5일 전, 그보다 오래되면 날짜
export function formatLastUsed(iso: string | null, now: Date = new Date()): string {
  if (!iso) return '사용 안 함'
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / 60000)
  if (minutes < 1) return '방금 전'
  if (minutes < 60) return `${minutes}분 전`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}시간 전`
  const days = Math.floor(hours / 24)
  if (days === 1) return '어제'
  if (days < 30) return `${days}일 전`
  return formatDate(iso)
}
