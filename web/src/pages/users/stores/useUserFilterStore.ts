import { create } from 'zustand'
import type { RoleFilter, StatusTab } from '../types.ts'

interface UserFilterState {
  tab: StatusTab
  query: string
  role: RoleFilter
  page: number
  selected: string[]
  setTab: (tab: StatusTab) => void
  setQuery: (query: string) => void
  setRole: (role: RoleFilter) => void
  setPage: (page: number) => void
  toggleSelected: (id: string) => void
  setSelected: (ids: string[]) => void
  reset: () => void
}

const INITIAL = { tab: 'all' as StatusTab, query: '', role: '' as RoleFilter, page: 0, selected: [] as string[] }

// 사용자 목록의 탭, 검색어, 역할 필터, 페이지, 선택 상태. 조건이 바뀌면 첫 페이지로 가고 선택을 비운다.
export const useUserFilterStore = create<UserFilterState>((set) => ({
  ...INITIAL,
  setTab: (tab) => set({ tab, page: 0, selected: [] }),
  setQuery: (query) => set({ query, page: 0, selected: [] }),
  setRole: (role) => set({ role, page: 0, selected: [] }),
  setPage: (page) => set({ page, selected: [] }),
  toggleSelected: (id) =>
    set((s) => ({ selected: s.selected.includes(id) ? s.selected.filter((x) => x !== id) : [...s.selected, id] })),
  setSelected: (selected) => set({ selected }),
  reset: () => set(INITIAL),
}))
