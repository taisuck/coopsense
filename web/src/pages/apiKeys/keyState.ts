import type { Tone } from '../../shared/components/SubtleBadge.tsx'
import { EXPIRING_SOON_DAYS, SCOPE_PRESETS, type ApiKey } from './types.ts'

const DAY = 86_400_000

// 폐기되지 않았어도 만료 시각이 지났으면 쓸 수 없다.
export function isExpired(key: ApiKey, now: number = Date.now()): boolean {
  return key.expires_at !== null && new Date(key.expires_at).getTime() <= now
}

export function isUsable(key: ApiKey, now: number = Date.now()): boolean {
  return key.status === 'active' && !isExpired(key, now)
}

export function isExpiringSoon(key: ApiKey, now: number = Date.now()): boolean {
  if (!isUsable(key, now) || key.expires_at === null) return false
  return new Date(key.expires_at).getTime() - now <= EXPIRING_SOON_DAYS * DAY
}

export function statusOf(key: ApiKey, now: number = Date.now()): { label: string; tone: Tone } {
  if (key.status === 'revoked') return { label: '폐기됨', tone: 'secondary' }
  if (isExpired(key, now)) return { label: '만료됨', tone: 'warning' }
  return { label: '활성', tone: 'success' }
}

// 권한 묶음과 정확히 같으면 그 이름을, 아니면 scope를 나열한다.
export function scopeOf(key: ApiKey): { label: string; tone: Tone } {
  const sorted = [...key.scopes].sort().join(',')
  const preset = SCOPE_PRESETS.find((p) => [...p.scopes].sort().join(',') === sorted)
  return preset ? { label: preset.label, tone: preset.tone } : { label: key.scopes.join(', '), tone: 'secondary' }
}

export function maskKey(key: ApiKey): string {
  return `${key.prefix}••••••••••••`
}
