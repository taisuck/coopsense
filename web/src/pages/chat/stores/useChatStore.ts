import { create } from 'zustand'
import { HttpError } from '../../../shared/api/httpClient.ts'
import { streamAnswer } from '../api/chatApi.ts'

export interface ChatMessage {
  id: number
  role: 'user' | 'assistant'
  text: string
  // 답변이 참고한 문서 페이지 번호
  sources?: number[]
  error?: string
}

interface ChatState {
  messages: ChatMessage[]
  draft: string
  pending: boolean
  setDraft: (draft: string) => void
  send: () => Promise<void>
  reset: () => void
}

let nextId = 1

// 답변을 받지 못했을 때 보여줄 문구
function errorText(error: unknown): string {
  if (error instanceof HttpError && error.status === 401) return '로그인이 만료되었습니다. 다시 로그인해 주세요.'
  if (error instanceof TypeError) return '서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.'
  return (error as Error).message || '답변을 받지 못했습니다.'
}
let controller: AbortController | null = null

// 대화 내용. 다른 화면에 다녀와도 남도록 페이지 밖(스토어)에 둔다. 새로고침하면 사라진다.
export const useChatStore = create<ChatState>((set, get) => ({
  messages: [],
  draft: '',
  pending: false,

  setDraft: (draft) => set({ draft }),

  send: async () => {
    const question = get().draft.trim()
    if (!question || get().pending) return

    const answerId = nextId + 1
    nextId += 2
    set((s) => ({
      draft: '',
      pending: true,
      messages: [
        ...s.messages,
        { id: answerId - 1, role: 'user', text: question },
        { id: answerId, role: 'assistant', text: '' },
      ],
    }))

    const update = (patch: (m: ChatMessage) => Partial<ChatMessage>) =>
      set((s) => ({ messages: s.messages.map((m) => (m.id === answerId ? { ...m, ...patch(m) } : m)) }))

    controller = new AbortController()
    try {
      const finished = await streamAnswer(
        question,
        (event) => {
          if (event.type === 'token') update((m) => ({ text: m.text + event.content }))
          else if (event.type === 'sources') update(() => ({ sources: event.pages }))
        },
        controller.signal,
      )
      if (!finished) update(() => ({ error: '답변이 중간에 끊겼습니다. 다시 질문해 주세요.' }))
    } catch (error) {
      if ((error as Error).name !== 'AbortError') {
        update(() => ({ error: errorText(error) }))
      }
    } finally {
      controller = null
      set({ pending: false })
    }
  },

  // 새 대화: 받는 중인 답변을 멈추고 내용을 비운다.
  reset: () => {
    controller?.abort()
    controller = null
    set({ messages: [], draft: '', pending: false })
  },
}))
