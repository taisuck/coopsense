import { useEffect } from 'react'
import { onSessionExpired } from '../../../shared/api/httpClient.ts'
import { useMe } from '../../../shared/hooks/useMe.ts'
import { useChatStore } from '../stores/useChatStore.ts'

export const DRAFT_KEY = 'coopsense.chat.draft'

// 로그인이 만료되면 로그인 화면으로 바로 이동하고, 구글 로그인을 거치면 페이지가 새로 열려 스토어가 비워진다.
// 입력 중이던 질문을 이 탭에 잠시 두었다가, 같은 사용자가 채팅 화면에 돌아오면 한 번 되살린다.
export function useDraftRescue() {
  const userId = useMe().data?.id
  useEffect(() => {
    if (!userId) return
    const saved = take()
    const { draft, setDraft } = useChatStore.getState()
    if (saved?.userId === userId && !draft) setDraft(saved.draft)

    return onSessionExpired(() => {
      const { draft } = useChatStore.getState()
      if (!draft.trim()) return
      try {
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ userId, draft }))
      } catch {
        // 저장소를 쓸 수 없으면 되살리지 않는다.
      }
    })
  }, [userId])
}

function take(): { userId: string; draft: string } | null {
  try {
    const text = sessionStorage.getItem(DRAFT_KEY)
    sessionStorage.removeItem(DRAFT_KEY)
    return text ? JSON.parse(text) : null
  } catch {
    return null
  }
}
