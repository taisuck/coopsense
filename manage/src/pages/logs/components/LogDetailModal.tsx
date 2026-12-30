import type { ReactNode } from 'react'
import { Button, Modal } from 'react-bootstrap'
import { formatDateTimeMillis } from '../../../shared/utils/format.ts'
import type { LogLocation, LogRead } from '../types.ts'
import { LogLevelBadge } from './LogLevelBadge.tsx'

const TITLE_ID = 'log-detail-title'

// 예: app/routers/chat/worker.py:132 (run)
function locationText(location: LogLocation): string {
  if (!location.file) return ''
  const place = `${location.file}:${location.line}`
  return location.function ? `${place} (${location.function})` : place
}

// 상세 항목 하나. 내용이 없으면 이름까지 숨긴다.
function Item({ name, mono, children }: { name: string; mono?: boolean; children: ReactNode }) {
  if (!children) return null
  return (
    <>
      <dt className="col-sm-3">{name}</dt>
      <dd className={`col-sm-9 text-break${mono ? ' font-monospace' : ''}`}>{children}</dd>
    </>
  )
}

function LogDetail({ log }: { log: LogRead }) {
  const { exception, request } = log
  const causes = exception?.causes ?? []
  const frames = exception?.frames ?? []

  return (
    <dl className="row mb-0">
      <Item name="발생 시각">
        <span className="num">{formatDateTimeMillis(log.occurred_at)} (한국 시간)</span>
      </Item>
      <Item name="수준">
        <LogLevelBadge level={log.level} />
      </Item>
      <Item name="출처">{log.source}</Item>
      <Item name="로거 이름" mono>
        {log.logger}
      </Item>
      <Item name="문장">{log.message && <span style={{ whiteSpace: 'pre-wrap' }}>{log.message}</span>}</Item>
      <Item name="남긴 위치" mono>
        {locationText(log.location)}
      </Item>
      <Item name="요청" mono>
        {request && `${request.method} ${request.path}`.trim()}
      </Item>
      <Item name="예외 종류" mono>
        {(exception?.type || causes.length > 0) && (
          <>
            {exception?.type && <span className="d-block">{exception.type}</span>}
            {causes.map((cause, i) => (
              <span key={i} className="d-block">
                원인: {cause}
              </span>
            ))}
          </>
        )}
      </Item>
      <Item name="예외 위치">
        {frames.length > 0 && (
          <>
            <ol className="font-monospace ps-4 mb-0">
              {frames.map((frame, i) => (
                <li key={i}>{locationText(frame)}</li>
              ))}
            </ol>
            {exception !== null && exception.omitted_frames > 0 && (
              <span className="d-block small text-body-secondary mt-1">일부 위치는 줄였습니다.</span>
            )}
          </>
        )}
      </Item>
      <Item name="로그 ID" mono>
        {log.id}
      </Item>
    </dl>
  )
}

// 목록에서 받은 값을 그대로 보여준다. 다시 조회하지 않는다.
// 닫히는 움직임 동안 내용이 남아 있도록 show와 log를 따로 받는다.
export function LogDetailModal({ show, log, onClose }: { show: boolean; log: LogRead | null; onClose: () => void }) {
  return (
    <Modal show={show} onHide={onClose} size="lg" scrollable fullscreen="sm-down" aria-labelledby={TITLE_ID}>
      <Modal.Header closeButton closeLabel="닫기">
        <Modal.Title as="h2" className="h5" id={TITLE_ID}>
          로그 상세
        </Modal.Title>
      </Modal.Header>
      <Modal.Body tabIndex={0} role="region" aria-label="로그 상세 내용">
        <p className="small text-body-secondary">
          예외 원문은 서버 로그 파일에 있을 수 있습니다. 발생 시각과 로거 이름으로 찾아보세요.
        </p>
        {log && <LogDetail log={log} />}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="outline-secondary" onClick={onClose}>
          닫기
        </Button>
      </Modal.Footer>
    </Modal>
  )
}
