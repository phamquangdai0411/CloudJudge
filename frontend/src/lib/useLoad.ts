import { useCallback, useEffect, useState } from 'react'
import { errorMessage, useSession } from './session'

/** GET `path` through the session (null = do not load). Keeps the last data while a new path loads. */
export function useLoad<T>(path: string | null) {
  const { api } = useSession()
  const [version, setVersion] = useState(0)
  const key = `${path}|${version}`
  const [state, setState] = useState<{ key: string; data?: T; error: string }>({ key: '', error: '' })
  useEffect(() => {
    if (path === null) return
    const controller = new AbortController()
    api<T>(path, controller.signal)
      .then((data) => setState({ key, data, error: '' }))
      .catch((e: unknown) => {
        const message = errorMessage(e)
        if (message && !controller.signal.aborted) setState({ key, error: message })
      })
    return () => controller.abort()
  }, [api, path, key])
  const loading = path !== null && state.key !== key
  return { data: state.data, error: loading ? '' : state.error, loading, reload: useCallback(() => setVersion((v) => v + 1), []) }
}

/** Runs a mutation, tracking busy/error; resolves true on success so callers can reload or reset forms. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = useCallback(async (action: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true)
    setError('')
    try {
      await action()
      return true
    } catch (e) {
      const message = errorMessage(e)
      if (message) setError(message)
      return false
    } finally {
      setBusy(false)
    }
  }, [])
  return { run, busy, error, clearError: () => setError('') }
}
