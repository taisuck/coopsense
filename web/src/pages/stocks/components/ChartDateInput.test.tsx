import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ChartDateInput } from './ChartDateInput.tsx'

const onChange = vi.fn<(date: string | null) => void>()

function Harness({ initial }: { initial: string | null }) {
  const [date, setDate] = useState(initial)
  return (
    <ChartDateInput
      baseDate={date}
      onChange={(next) => {
        onChange(next)
        setDate(next)
      }}
    />
  )
}

const open = (initial: string | null = null) => render(<Harness initial={initial} />)
const input = () => screen.getByLabelText<HTMLInputElement>('기준일')
const type = (value: string) => fireEvent.change(input(), { target: { value } })
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms))
const resetButton = () => screen.queryByRole('button', { name: '현재로' })

// userEvent는 타이머를 기다리므로 가짜 시계도 실제 시간만큼 흐르게 한다.
async function openFocused(initial: string) {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.now() })
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  open(initial)
  await user.click(input())
  return user
}

// 일부만 입력한 상태. jsdom에는 없어 validity를 바꾼다.
function typePartially() {
  Object.defineProperty(input(), 'validity', { configurable: true, value: { badInput: true } })
  type('')
}

beforeEach(() => {
  onChange.mockClear()
  vi.useFakeTimers({ now: new Date('2026-12-24T14:20:30+09:00') })
})
afterEach(() => {
  vi.useRealTimers()
})

it('현재 기준에서는 KST 오늘을 보여주고, 오늘을 골라도 현재 기준이다', () => {
  const { rerender } = open()
  expect(input()).toHaveValue('2026-12-24')
  expect(input()).toHaveAttribute('min', '2000-01-01')
  expect(input()).toHaveAttribute('max', '2026-12-24')
  expect(resetButton()).not.toBeInTheDocument()
  type('2026-12-23')
  type('2026-12-24')
  pass(600)
  expect(onChange.mock.calls).toEqual([[null]])
  expect(resetButton()).not.toBeInTheDocument()

  vi.setSystemTime(new Date('2026-12-25T00:00:10+09:00'))
  rerender(<Harness initial={null} />)
  expect(input()).toHaveValue('2026-12-25')
  expect(input()).toHaveAttribute('max', '2026-12-25')
})

it('입력이 600ms 동안 멈추면 한 번 적용한다', () => {
  open()
  type('2026-12-01')
  pass(599)
  type('2026-12-16')
  pass(599)
  expect(onChange).not.toHaveBeenCalled()
  pass(1)
  expect(onChange.mock.calls).toEqual([['2026-12-16']])
  fireEvent.blur(input())
  pass(600)
  expect(onChange).toHaveBeenCalledTimes(1)
})

it.each([
  ['Enter', () => fireEvent.keyDown(input(), { key: 'Enter' })],
  ['blur', () => fireEvent.blur(input())],
])('%s는 바로 적용하고 타이머로 다시 적용하지 않는다', (_, commit) => {
  open()
  type('2026-12-16')
  commit()
  expect(onChange.mock.calls).toEqual([['2026-12-16']])
  pass(600)
  expect(onChange).toHaveBeenCalledTimes(1)
})

it.each([
  ['2026-12-25', '아직 오지 않은 날짜입니다. 12/24 (목)까지 고를 수 있습니다.'],
  ['1999-12-31', '2000/1/1부터 고를 수 있습니다.'],
  ['0002-12-16', '2000/1/1부터 고를 수 있습니다.'],
])('범위 밖의 값(%s)은 적용하지 않고 벗어날 때 이유를 알린다', (value, message) => {
  open('2026-12-16')
  type(value)
  pass(600)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  fireEvent.blur(input())
  expect(screen.getByRole('alert')).toHaveTextContent(message)
  expect(input()).toHaveValue(value)
  expect(input()).toBeInvalid()
  expect(input()).toHaveAccessibleDescription(message)
  expect(onChange).not.toHaveBeenCalled()

  type('2026-12-17')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(input()).toBeValid()
})

it('비우면 현재 기준이고, 벗어나면 오늘이 다시 보인다', () => {
  open('2026-12-16')
  type('')
  pass(600)
  expect(onChange.mock.calls).toEqual([[null]])
  expect(input()).toHaveValue('')
  fireEvent.blur(input())
  expect(input()).toHaveValue('2026-12-24')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('일부만 입력한 값은 빈 값으로 보지 않는다', () => {
  open('2026-12-16')
  typePartially()
  pass(600)
  expect(onChange).not.toHaveBeenCalled()
  fireEvent.keyDown(input(), { key: 'Enter' })
  expect(screen.getByRole('alert')).toHaveTextContent('날짜를 확인해 주세요. 일부만 입력했거나 없는 날짜입니다.')
  expect(onChange).not.toHaveBeenCalled()
})

it('"현재로"는 기다리던 값과 오류를 지우고 초점을 입력으로 옮긴다', () => {
  open('2026-12-16')
  type('2026-12-30')
  fireEvent.blur(input())
  expect(screen.getByRole('alert')).toBeInTheDocument()
  type('2026-12-10')
  fireEvent.click(resetButton()!)
  expect(input()).toHaveFocus()
  expect(input()).toHaveValue('2026-12-24')
  expect(resetButton()).not.toBeInTheDocument()
  pass(600)
  expect(onChange.mock.calls).toEqual([[null]])

  type('2026-12-30')
  fireEvent.keyDown(input(), { key: 'Enter' })
  expect(screen.getByRole('alert')).toBeInTheDocument()
})

it.each([
  ['비운 값', ''],
  ['오늘', '2026-12-24'],
  ['다른 과거 날짜', '2026-12-10'],
])('입력(%s) 뒤 바로 "현재로"를 클릭하면 현재 기준만 적용하고 초점이 입력에 있다', async (_, value) => {
  const user = await openFocused('2026-12-16')
  type(value)
  await user.click(resetButton()!)
  expect(input()).toHaveFocus()
  expect(input()).toHaveValue('2026-12-24')
  pass(600)
  expect(onChange.mock.calls).toEqual([[null]])
})

it.each(['', '2026-12-24'])('"%s"을 넣고 Tab으로 벗어나 "현재로"가 사라지면 초점이 입력에 남는다', async (value) => {
  const user = await openFocused('2026-12-16')
  type(value)
  await user.tab()
  expect(resetButton()).not.toBeInTheDocument()
  expect(input()).toHaveFocus()
  expect(input()).toHaveValue('2026-12-24')
  expect(onChange.mock.calls).toEqual([[null]])
})

it('다른 과거 날짜를 넣고 Tab을 누르면 적용하고 "현재로"로 간다', async () => {
  const user = await openFocused('2026-12-16')
  type('2026-12-10')
  await user.tab()
  expect(onChange.mock.calls).toEqual([['2026-12-10']])
  expect(resetButton()).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(input()).toHaveFocus()
  expect(onChange).toHaveBeenLastCalledWith(null)
})

it('화면을 떠나면 기다리던 값을 적용하지 않는다', () => {
  const { unmount } = open()
  type('2026-12-16')
  unmount()
  pass(600)
  expect(onChange).not.toHaveBeenCalled()
})
