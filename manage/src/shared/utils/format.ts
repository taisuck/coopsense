// 날짜를 'YYYY-MM-DD HH:mm' (한국 시간)로 보여준다. 값이 없으면 '-'.
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export function formatDate(value: string | null | undefined): string {
  return formatDateTime(value).slice(0, 10)
}

// 날짜를 'YYYY-MM-DD HH:mm:ss' (한국 시간)로 보여준다. 값이 없으면 '-'.
export function formatDateTimeSeconds(value: string | null | undefined): string {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date)
}

// 1/1000초까지 보여준다. 'YYYY-MM-DD HH:mm:ss.SSS' (한국 시간)
export function formatDateTimeMillis(value: string | null | undefined): string {
  const text = formatDateTimeSeconds(value)
  if (!value || text === '-') return text
  return `${text}.${String(new Date(value).getUTCMilliseconds()).padStart(3, '0')}`
}

// 이름 첫 글자 (아바타용). 이름이 없으면 이메일 첫 글자.
export function initialOf(name: string | null, email: string | null): string {
  return (name || email || '?').trim().charAt(0).toUpperCase()
}
