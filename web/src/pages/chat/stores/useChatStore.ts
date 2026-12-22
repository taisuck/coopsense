import { create } from 'zustand'

// 입력 중인 질문. 다른 화면에 다녀와도 남도록 페이지 밖(스토어)에 둔다. 새로고침하면 사라진다.
// 대화 기록은 서버(GET /chat/messages)가 원본이고 React Query 캐시에 둔다.
interface ChatState {
  draft: string
  setDraft: (draft: string) => void
  reset: () => void
}

export const useChatStore = create<ChatState>((set) => ({
  draft: '',
  setDraft: (draft) => set({ draft }),
  reset: () => set({ draft: '' }),
}))
