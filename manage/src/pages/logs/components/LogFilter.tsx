import type { SyntheticEvent } from 'react'
import { Button, Col, Form, Row } from 'react-bootstrap'
import type { DateError } from '../logFilter.ts'
import { LOG_LEVELS, type LogFilterValues } from '../types.ts'

interface Props {
  values: LogFilterValues
  // 바뀌면 날짜 칸을 새로 그린다. 일부만 입력한 날짜는 값이 ''이라 상태만 비워서는 지워지지 않는다.
  resetCount: number
  dateError: DateError | null
  // 날짜 안내의 id
  dateErrorId: string
  onChange: (patch: Partial<LogFilterValues>) => void
  onReset: () => void
}

export function LogFilter({ values, resetCount, dateError, dateErrorId, onChange, onReset }: Props) {
  // 빈 칸에서 날짜를 일부만 입력하면 change가 오지 않으므로 칸을 벗어날 때(blur)도 읽는다.
  const readFrom = (e: SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    onChange({ dateFrom: e.currentTarget.value, badFrom: e.currentTarget.validity.badInput })
  const readTo = (e: SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    onChange({ dateTo: e.currentTarget.value, badTo: e.currentTarget.validity.badInput })

  const invalidProps = (invalid = false) => ({
    isInvalid: invalid,
    'aria-invalid': invalid || undefined,
    'aria-describedby': invalid ? dateErrorId : undefined,
  })

  return (
    <Form role="search" aria-label="로그 필터" noValidate onSubmit={(e) => e.preventDefault()}>
      <Row className="g-3">
        <Form.Group as={Col} xs={12} sm={6} xl={2} controlId="log-level">
          <Form.Label>수준</Form.Label>
          <Form.Select value={values.level} onChange={(e) => onChange({ level: e.target.value as LogFilterValues['level'] })}>
            <option value="">전체</option>
            {LOG_LEVELS.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </Form.Select>
        </Form.Group>
        <Form.Group as={Col} xs={12} sm={6} xl={3} controlId="log-date-from">
          <Form.Label>시작일</Form.Label>
          <Form.Control key={resetCount} type="date" value={values.dateFrom} onChange={readFrom} onBlur={readFrom} {...invalidProps(dateError?.from)} />
        </Form.Group>
        <Form.Group as={Col} xs={12} sm={6} xl={3} controlId="log-date-to">
          <Form.Label>종료일</Form.Label>
          <Form.Control key={resetCount} type="date" value={values.dateTo} onChange={readTo} onBlur={readTo} {...invalidProps(dateError?.to)} />
        </Form.Group>
        <Form.Group as={Col} xs={12} sm={6} xl={4} controlId="log-q">
          <Form.Label>검색어</Form.Label>
          <Form.Control
            type="search"
            maxLength={100}
            placeholder="문장, 로거, 예외, 경로"
            value={values.q}
            onChange={(e) => onChange({ q: e.target.value })}
          />
        </Form.Group>
      </Row>
      <div className="d-flex justify-content-end mt-3">
        <Button type="button" variant="outline-secondary" onClick={onReset}>
          초기화
        </Button>
      </div>
    </Form>
  )
}
