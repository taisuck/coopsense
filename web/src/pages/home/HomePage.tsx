import { Container } from 'react-bootstrap'

// 초기화 확인용 첫 화면. 실제 페이지를 만들면 교체한다.
export default function HomePage() {
  return (
    <Container className="py-5">
      <h1>coopsense</h1>
      <p className="text-secondary">사내 문서 기반 질의응답 서비스</p>
    </Container>
  )
}
