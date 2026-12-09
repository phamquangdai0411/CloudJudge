import { useState } from 'react'
import type { FormEvent } from 'react'
import { LOGIN_PATH, request } from '../lib/judge-api'
import { errorMessage } from '../lib/session'
import type { User } from '../lib/session'
import { Bolt, Cloud, HeroArt, Logo } from '../components/brand'
import { Button, ErrorBanner, PasswordField, TextField } from '../components/ui'

export function LoginPage({ notice, onLogin }: { notice: string; onLogin: (token: string, user: User) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await request<{ accessToken: string; user: User }>(LOGIN_PATH, '', undefined, { email, password })
      setPassword('')
      onLogin(result.accessToken, result.user)
    } catch (e) {
      setPassword('')
      setError(errorMessage(e) ?? '')
      setBusy(false)
    }
  }

  return (
    <div className="login-page relative min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        <Cloud className="absolute -left-10 top-24 w-48 opacity-80" />
        <Cloud className="absolute bottom-10 left-1/3 hidden w-64 lg:block" />
        <Cloud className="absolute -right-8 top-8 w-40 opacity-70" />
      </div>
      <div className="relative mx-auto grid min-h-screen max-w-6xl items-center gap-8 px-4 py-8 lg:grid-cols-[1.1fr_1fr] lg:gap-12 lg:px-8">
        <header className="flex flex-col gap-6">
          <Logo />
          <div>
            <h1 className="text-3xl font-extrabold leading-tight tracking-tight text-ink sm:text-4xl lg:text-5xl">
              Lập trình hôm nay.
              <span className="block text-brand">
                Bứt phá ngày mai.
                <Bolt className="ml-2 inline h-8 align-[-0.15em] lg:hidden" />
              </span>
            </h1>
            <p className="mt-3 max-w-md text-muted lg:mt-4 lg:text-lg">Nộp bài C, C++ và Python; hệ thống chấm tự động và trả kết quả từng test.</p>
            <div className="mt-6 hidden lg:block">
              <HeroArt />
            </div>
          </div>
        </header>
        <main className="w-full">
          <section className="mx-auto w-full max-w-md rounded-3xl border border-line bg-white p-6 shadow-lifted sm:p-8" aria-labelledby="login-title">
            <h2 id="login-title" className="text-2xl font-bold text-ink sm:text-3xl">
              Chào mừng trở lại
            </h2>
            <p className="mt-1 text-muted">Đăng nhập để tiếp tục luyện tập cùng CloudJudge.</p>
            <form className="mt-6 space-y-4" onSubmit={submit} noValidate={false}>
              {notice && !error && <ErrorBanner message={notice} tone="warning" />}
              {error && <ErrorBanner message={error} />}
              <TextField label="Email" icon="mail" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ten@truong.edu.vn" />
              <PasswordField label="Mật khẩu" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Nhập mật khẩu" />
              <Button type="submit" size="lg" className="w-full" busy={busy}>
                {busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
              </Button>
            </form>
            <p className="mt-5 text-sm text-muted">Phiên đăng nhập chỉ được giữ trong bộ nhớ của tab này: tải lại trang hoặc khi phiên hết hạn, bạn cần đăng nhập lại.</p>
          </section>
        </main>
      </div>
    </div>
  )
}
