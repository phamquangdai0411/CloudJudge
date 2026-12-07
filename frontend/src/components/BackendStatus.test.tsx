import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BackendStatus } from './BackendStatus'

const healthy = {
  status: 'ok',
  service: 'cloudjudge-backend',
  version: '0.1.0',
  uptimeSeconds: 42,
  timestamp: '2026-01-01T00:00:00.000Z',
}

function mockFetch(...responses: Array<() => Promise<Response>>) {
  const fn = vi.fn<typeof fetch>()
  for (const r of responses) fn.mockImplementationOnce(r)
  vi.stubGlobal('fetch', fn)
  return fn
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('BackendStatus', () => {
  it('hiển thị thông tin khi Backend hoạt động', async () => {
    const fetchMock = mockFetch(async () => Response.json(healthy))
    render(<BackendStatus />)

    expect(await screen.findByText('Hoạt động bình thường')).toBeInTheDocument()
    expect(screen.getByText('cloudjudge-backend')).toBeInTheDocument()
    expect(screen.getByText('42 giây')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/health', expect.anything())
  })

  it('hiển thị lỗi khi Backend trả mã lỗi', async () => {
    mockFetch(async () => new Response('fail', { status: 503 }))
    render(<BackendStatus />)

    expect(await screen.findByText('Không kết nối được Backend')).toBeInTheDocument()
    expect(screen.getByText(/HTTP 503/)).toBeInTheDocument()
  })

  it('báo lỗi khi phản hồi sai định dạng', async () => {
    mockFetch(async () => Response.json({ hello: 'world' }))
    render(<BackendStatus />)

    expect(await screen.findByText(/không đúng định dạng/)).toBeInTheDocument()
  })

  it('nút "Kiểm tra lại" gọi lại API', async () => {
    const fetchMock = mockFetch(
      async () => {
        throw new TypeError('Failed to fetch')
      },
      async () => Response.json(healthy),
    )
    render(<BackendStatus />)
    expect(await screen.findByText('Failed to fetch')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Kiểm tra lại' }))
    expect(await screen.findByText('Hoạt động bình thường')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
