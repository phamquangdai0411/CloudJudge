import { useState } from 'react'
import type { CSSProperties, FormEvent } from 'react'
import { JudgeError, LOGIN_PATH, request } from '../lib/judge-api'
import { errorMessage } from '../lib/session'
import type { User } from '../lib/session'
import { Logo, LogoMark } from '../components/brand'
import { LoginScene, RegisterScene } from '../components/scene/illustrations'
import { Button, ErrorBanner, Icon, PasswordField, TextField } from '../components/ui'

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
    <div className="login-page relative min-h-screen">
      <div className="px-3 pt-3 sm:px-6">
        <div className="glass mx-auto flex h-16 max-w-7xl items-center rounded-[1.75rem] px-4 sm:h-[4.5rem] sm:px-6">
          <Logo />
        </div>
      </div>
      <div className="relative mx-auto grid max-w-7xl items-center gap-6 px-4 pb-10 pt-6 sm:px-6 lg:min-h-[calc(100vh-6rem)] lg:grid-cols-[1.1fr_1fr] lg:gap-10">
        <header className="reveal">
          {registering ? (
            <>
              <h1 className="hero-title text-3xl sm:text-4xl lg:text-5xl">
                Nền tảng luyện tập lập trình dành cho <span className="text-brand">sinh viên</span>
              </h1>
              <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 font-medium text-sky-ink sm:text-lg">
                <span>Luyện tập</span>
                <span aria-hidden="true">•</span>
                <span>Nộp bài</span>
                <span aria-hidden="true">•</span>
                <span>Nhận kết quả tự động</span>
              </p>
            </>
          ) : (
            <>
              <h1 className="hero-title text-4xl sm:text-5xl lg:text-6xl">
                Lập trình hôm nay.
                <span className="block text-brand">Bứt phá ngày mai.</span>
              </h1>
              <p className="mt-3 max-w-md text-sky-ink sm:text-lg">Nộp bài C, C++ và Python; hệ thống chấm tự động và trả kết quả từng test.</p>
            </>
          )}
          <div className="mx-auto mt-2 hidden max-w-xl lg:block">{registering ? <RegisterScene className="w-full" /> : <LoginScene className="w-full" />}</div>
        </header>
        <main className="w-full">
          <section className="glass reveal mx-auto w-full max-w-md rounded-[2rem] p-6 sm:p-9" style={{ '--i': 2 } as CSSProperties} aria-labelledby="login-title">
            <div className="flex flex-col items-center text-center">
              <LogoMark className="h-14 w-14" />
              <h2 id="login-title" className="mt-2 text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
                {registering ? 'Tạo tài khoản sinh viên' : 'Chào mừng trở lại'}
              </h2>
              <p className="mt-1 text-muted">{registering ? 'Đăng ký để nộp bài và xem kết quả chấm.' : 'Đăng nhập để tiếp tục luyện tập cùng CloudJudge.'}</p>
            </div>
            <form className="mt-6 space-y-4" onSubmit={submit} noValidate={false}>
              {notice && !error && <ErrorBanner message={notice} tone="warning" />}
              {error && <ErrorBanner message={error} />}
              {registering && <TextField label="Họ và tên" icon="user" autoComplete="name" required maxLength={120} value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Nhập họ và tên của bạn" />}
              <TextField label="Email" icon="mail" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ten@truong.edu.vn" />
              {registering && <TextField label="Mã sinh viên (không bắt buộc)" icon="cap" autoComplete="off" maxLength={20} pattern="[A-Za-z0-9]{3,20}" title="3–20 chữ hoặc số" value={studentCode} onChange={(e) => setStudentCode(e.target.value)} placeholder="Nhập mã sinh viên (nếu có)" />}
              <PasswordField label="Mật khẩu" autoComplete={registering ? 'new-password' : 'current-password'} required minLength={registering ? 8 : undefined} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={registering ? 'Tối thiểu 8 ký tự' : 'Nhập mật khẩu'} />
              <Button type="submit" size="lg" className="mt-2 w-full" busy={busy}>
                {busy ? (registering ? 'Đang tạo tài khoản…' : 'Đang đăng nhập…') : registering ? 'Đăng ký' : 'Đăng nhập'}
                {!busy && registering && <Icon name="arrowRight" className="h-5 w-5" />}
              </Button>
            </form>
            <p className="mt-5 text-center">
              {registering ? 'Đã có tài khoản? ' : 'Chưa có tài khoản? '}
              <button type="button" className="rounded font-bold text-brand-hover underline-offset-4 hover:underline" onClick={() => switchMode(registering ? 'login' : 'register')}>
                {registering ? 'Đăng nhập' : 'Đăng ký sinh viên'}
              </button>
            </p>
            <p className="mt-4 text-center text-sm text-muted">Tải lại trang không làm bạn bị đăng xuất. Hãy bấm Đăng xuất khi dùng máy chung.</p>
          </section>
        </main>
      </div>
    </div>
  )
}
