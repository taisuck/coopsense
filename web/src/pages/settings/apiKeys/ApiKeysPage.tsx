import { useState } from 'react'
import { Icon } from '../../../shared/components/Icon.tsx'
import { CreateKeyModal } from './components/CreateKeyModal.tsx'
import { RevokeKeyModal } from './components/RevokeKeyModal.tsx'
import { formatDate, formatLastUsed } from './format.ts'
import { useApiKeys } from './hooks.ts'
import type { ApiKey } from './types.ts'

// 설정 · API 키: 내 키 목록, 새 키 만들기, 삭제
export default function ApiKeysPage() {
  const { data: keys, isPending, isError, error } = useApiKeys()
  const [creating, setCreating] = useState(false)
  const [revoking, setRevoking] = useState<ApiKey | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  // 원문 키는 서버에 없으므로 앞부분(prefix)만 복사할 수 있다.
  const copyPrefix = async (key: ApiKey) => {
    await navigator.clipboard.writeText(key.prefix)
    setCopiedId(key.id)
  }

  return (
    <main className="cs-main">
      <div className="cs-page-head">
        <h1>API 키</h1>
        <p>coopsense API와 외부 도구를 연결할 때 쓰는 키를 관리합니다.</p>
      </div>
      <section style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <h2 className="cs-h2">내 API 키</h2>
          <button type="button" className="cs-btn is-dark" onClick={() => setCreating(true)}>
            <Icon name="plus" size={16} />새 키 만들기
          </button>
        </div>

        {isError && (
          <div className="cs-notice is-error" role="alert">
            API 키를 불러오지 못했습니다. {error.message}
          </div>
        )}

        <div className="cs-table-wrap">
          <table className="cs-table" style={{ minWidth: 640 }}>
            <thead>
              <tr>
                <th scope="col">이름</th>
                <th scope="col">키</th>
                <th scope="col">만든 날</th>
                <th scope="col">마지막 사용</th>
                <th scope="col" className="is-right">
                  작업
                </th>
              </tr>
            </thead>
            <tbody>
              {isPending && (
                <tr>
                  <td colSpan={5} className="cs-muted">
                    불러오는 중입니다.
                  </td>
                </tr>
              )}
              {keys?.length === 0 && (
                <tr>
                  <td colSpan={5} className="cs-muted">
                    아직 만든 키가 없습니다.
                  </td>
                </tr>
              )}
              {keys?.map((key) => (
                <tr key={key.id}>
                  <td style={{ fontWeight: 500 }}>{key.name}</td>
                  <td className="cs-mono" style={{ fontSize: 13, color: '#3b3b3b' }}>
                    {key.prefix}••••••••
                  </td>
                  <td className="cs-num" style={{ color: '#3b3b3b' }}>
                    {formatDate(key.created_at)}
                  </td>
                  <td style={{ color: '#3b3b3b' }}>{formatLastUsed(key.last_used_at)}</td>
                  <td className="is-right" style={{ padding: '8px 12px', whiteSpace: 'nowrap' }}>
                    <button
                      type="button"
                      className="cs-icon-btn is-sm"
                      aria-label={`${key.name} 키 앞부분 복사`}
                      title={copiedId === key.id ? '복사했습니다' : '키 앞부분 복사'}
                      onClick={() => copyPrefix(key)}
                    >
                      <Icon name="copy" size={16} />
                    </button>
                    <button
                      type="button"
                      className="cs-icon-btn is-sm is-danger"
                      aria-label={`${key.name} 키 삭제`}
                      title="삭제"
                      onClick={() => setRevoking(key)}
                    >
                      <Icon name="trash" size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="cs-notice is-accent">
          <span className="cs-notice-icon">
            <Icon name="info" />
          </span>
          <span>새 키는 만든 직후 한 번만 전체가 보입니다. 안전한 곳에 바로 저장하고, 쓰지 않는 키는 삭제하세요.</span>
        </div>
      </section>

      <CreateKeyModal show={creating} onClose={() => setCreating(false)} />
      <RevokeKeyModal apiKey={revoking} onClose={() => setRevoking(null)} />
    </main>
  )
}
