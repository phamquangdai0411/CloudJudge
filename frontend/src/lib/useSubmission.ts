import { useEffect, useState } from 'react'
import { JudgeError, terminal } from './judge-api'
import type { Submission } from './judge-api'
import { errorMessage, useSession } from './session'

export const MAX_POLLS = 120

/**
 * Polls GET /submissions/{id} until a terminal status. Same contract as before the redesign:
 * first poll after 1s, backoff ×1.3 capped at 10s (or Retry-After when larger), at most 120 polls,
 * stops on terminal status, on 401/403/404, when the id changes or the view unmounts.
 */
export function useSubmissionWatcher(id: string | null, initial: Submission | null = null) {
  const { api } = useSession()
  const [submission, setSubmission] = useState<Submission | null>(initial)
  const [error, setError] = useState('')
  const [stoppedKey, setStoppedKey] = useState('')
  // Id the API answered 403/404 for: the page shows a "not found" state instead of a bare error.
  const [goneId, setGoneId] = useState('')
  const [nonce, setNonce] = useState(0)
  const done = submission ? terminal(submission.status) : false

  useEffect(() => {
    if (!id || done) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let attempts = 0
    const key = `${id}:${nonce}`
    async function poll() {
      let retryDelay = 0
      try {
        const value = await api<Submission>('/submissions/' + id, controller.signal)
        if (controller.signal.aborted) return
        setError('')
        setSubmission(value)
        if (terminal(value.status)) return
      } catch (e) {
        if (controller.signal.aborted) return
        const message = errorMessage(e)
        if (message) setError(message)
        if (e instanceof JudgeError) retryDelay = e.retryAfter * 1000
        if (e instanceof JudgeError && [403, 404].includes(e.status)) setGoneId(id ?? '')
        if (e instanceof JudgeError && [401, 403, 404].includes(e.status)) return
      }
      if (++attempts >= MAX_POLLS) {
        setStoppedKey(key)
        return
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, Math.max(retryDelay, Math.min(10000, 1000 * 1.3 ** attempts)))
    }
    // Nothing shown yet (e.g. reopening a problem): fetch at once; otherwise keep the 1s first delay.
    timer = setTimeout(poll, submission ? 1000 : 0)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
    // `submission` is only read to choose the first delay when polling (re)starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, done, nonce, api])

  /** Manual reload: one immediate request, and polling resumes if the result is still pending. */
  async function reload() {
    if (!id) return
    try {
      const value = await api<Submission>('/submissions/' + id)
      setError('')
      setSubmission(value)
      setNonce((n) => n + 1)
    } catch (e) {
      const message = errorMessage(e)
      if (message) setError(message)
    }
  }

  return { submission, setSubmission, error, stopped: stoppedKey === `${id}:${nonce}`, notFound: !!id && goneId === id && !submission, reload }
}
