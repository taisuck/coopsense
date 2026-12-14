// 로그인하면 가장 먼저 보이는 화면. 디자인에 위젯이 아직 정해지지 않아 빈 영역만 둔다.
export default function DashboardPage() {
  return (
    <main className="cs-main" style={{ gap: 24 }}>
      <div className="cs-page-head">
        <h1>대시보드</h1>
        <p>로그인하면 가장 먼저 보이는 화면입니다.</p>
      </div>
      <div className="cs-empty" style={{ flex: 1, minHeight: 520 }}>
        아직 위젯이 없습니다
      </div>
    </main>
  )
}
