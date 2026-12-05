import { BackendStatus } from './components/BackendStatus'

const roles = [
  {
    title: 'Sinh viên',
    items: [
      'Đăng ký, đăng nhập',
      'Tìm kiếm, lọc bài tập theo độ khó',
      'Viết mã trực tiếp với Monaco Editor',
      'Nộp bài, theo dõi trạng thái chấm',
      'Xem điểm, thời gian chạy, bộ nhớ, lịch sử nộp',
    ],
  },
  {
    title: 'Giảng viên',
    items: [
      'Quản lý sinh viên và lớp học',
      'Quản lý đề bài, test case',
      'Theo dõi kết quả chấm',
      'Thống kê điểm và tiến độ học tập',
    ],
  },
  {
    title: 'Quản trị viên',
    items: [
      'Giám sát hàng đợi chấm bài',
      'Theo dõi trạng thái Worker',
      'Theo dõi hiệu năng hệ thống',
      'Quản lý hoạt động chấm bài',
    ],
  },
]

const stack = [
  'React + TypeScript + Vite',
  'Node.js + Express',
  'PostgreSQL',
  'Redis (hàng đợi)',
  'Python Worker + Isolate',
  'Kubernetes + HPA/KEDA',
  'Prometheus + Grafana',
  'GitHub Actions',
]

export default function App() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2">
            <img src="/favicon.svg" alt="" className="h-7 w-7" />
            <span className="text-xl font-bold tracking-tight text-slate-900">CloudJudge</span>
          </div>
          <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">
            Giai đoạn 1 — Nền móng
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-10 px-6 py-10">
        <section>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Hệ thống chấm bài lập trình tự động trên Kubernetes
          </h1>
          <p className="mt-3 max-w-3xl text-lg text-slate-600">
            CloudJudge nhận bài nộp của sinh viên, đưa vào hàng đợi và chấm trong sandbox cô lập bằng
            các Worker có khả năng tự động mở rộng theo tải.
          </p>
          <ul className="mt-5 flex flex-wrap gap-2" aria-label="Công nghệ sử dụng">
            {stack.map((item) => (
              <li
                key={item}
                className="rounded-md bg-indigo-50 px-2.5 py-1 text-sm font-medium text-indigo-700"
              >
                {item}
              </li>
            ))}
          </ul>
        </section>

        <BackendStatus />

        <section aria-labelledby="roles-title">
          <h2 id="roles-title" className="text-xl font-semibold text-slate-900">
            Chức năng theo vai trò
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Các chức năng dưới đây là phạm vi của sản phẩm và sẽ được hiện thực theo lộ trình trong{' '}
            <code className="font-mono">docs/roadmap.md</code>.
          </p>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {roles.map((role) => (
              <article
                key={role.title}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <h3 className="font-semibold text-slate-900">{role.title}</h3>
                <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-600">
                  {role.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 py-6 text-center text-sm text-slate-500">
        CloudJudge — Đồ án cuối kỳ môn Điện toán đám mây
      </footer>
    </div>
  )
}
