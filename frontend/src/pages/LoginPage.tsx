import { useState } from 'react'
import type { FormEvent } from 'react'
import { JudgeError, LOGIN_PATH, request } from '../lib/judge-api'
import { errorMessage } from '../lib/session'
import type { User } from '../lib/session'
import { Bolt, Cloud, HeroArt, Logo } from '../components/brand'
import { Button, ErrorBanner, PasswordField, TextField } from '../components/ui'

export function LoginPage({ notice, onLogin }: { notice: string; onLogin: (token: string, user: User) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [studentCode, setStudentCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const registering = mode === 'register'

  function switchMode(next: 'login' | 'register') {
    setMode(next)
    setError('')
    setPassword('')
  }

  /** Server messages for 403/409 are replaced by the generic request() fallbacks, so spell them out for sign-up. */
  function registerError(e: unknown): string {
    if (e instanceof JudgeError && e.status === 403) return 'Hệ thống đang tắt tự đăng ký. Vui lòng liên hệ giảng viên hoặc quản trị viên.'
    if (e instanceof JudgeError && e.status === 409) return 'Email hoặc mã sinh viên đã được sử dụng.'
    return errorMessage(e) ?? ''
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (registering && password.length < 8) {
      setError('Mật khẩu tối thiểu 8 ký tự.')
      return
    }
    setBusy(true)
    setError('')
    try {
      if (registering) {
        await request('/auth/register', '', undefined, { email, password, fullName: fullName.trim(), ...(studentCode.trim() ? { studentCode: studentCode.trim() } : {}) })
      }
      const result = await request<{ accessToken: string; user: User }>(LOGIN_PATH, '', undefined, { email, password })
      setPassword('')
      onLogin(result.accessToken, result.user)
    } catch (e) {
      setPassword('')
      setError(registering ? registerError(e) : (errorMessage(e) ?? ''))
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
              {registering ? 'Tạo tài khoản sinh viên' : 'Chào mừng trở lại'}
            </h2>
            <p className="mt-1 text-muted">{registering ? 'Đăng ký để nộp bài và xem kết quả chấm.' : 'Đăng nhập để tiếp tục luyện tập cùng CloudJudge.'}</p>
            <form className="mt-6 space-y-4" onSubmit={submit} noValidate={false}>
              {notice && !error && <ErrorBanner message={notice} tone="warning" />}
              {error && <ErrorBanner message={error} />}
              {registering && <TextField label="Họ và tên" autoComplete="name" required maxLength={120} value={fullName} onChange={(e) => setFullName(e.target.value)} />}
              <TextField label="Email" icon="mail" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ten@truong.edu.vn" />
              {registering && <TextField label="Mã sinh viên (không bắt buộc)" autoComplete="off" maxLength={20} pattern="[A-Za-z0-9]{3,20}" title="3–20 chữ hoặc số" value={studentCode} onChange={(e) => setStudentCode(e.target.value)} />}
              <PasswordField label="Mật khẩu" autoComplete={registering ? 'new-password' : 'current-password'} required minLength={registering ? 8 : undefined} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={registering ? 'Tối thiểu 8 ký tự' : 'Nhập mật khẩu'} />
              <Button type="submit" size="lg" className="w-full" busy={busy}>
                {busy ? (registering ? 'Đang tạo tài khoản…' : 'Đang đăng nhập…') : registering ? 'Đăng ký' : 'Đăng nhập'}
              </Button>
            </form>
            <p className="mt-4 text-sm">
              {registering ? 'Đã có tài khoản? ' : 'Chưa có tài khoản? '}
              <button type="button" className="font-semibold text-brand-hover underline" onClick={() => switchMode(registering ? 'login' : 'register')}>
                {registering ? 'Đăng nhập' : 'Đăng ký sinh viên'}
              </button>
            </p>
            <p className="mt-5 text-sm text-muted">Tải lại trang không làm bạn bị đăng xuất. Hãy bấm Đăng xuất khi dùng máy chung.</p>
          </section>
        </main>
      </div>
    </div>
  )
}
