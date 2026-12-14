import { useEffect, useState } from 'react'

// 입력이 멈춘 뒤 delay(ms)가 지나야 값이 바뀐다. 검색어로 API를 너무 자주 부르지 않게 한다.
export function useDebouncedValue<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return debounced
}
