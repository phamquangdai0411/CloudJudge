import type { ErrorRequestHandler, RequestHandler } from 'express';

/** Định dạng lỗi chuẩn của API: { error: { code, message } } — xem docs/api.md. */
export interface ApiErrorBody {
  error: { code: string; message: string; requestId?: string; details?: unknown };
}

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const notFoundHandler: RequestHandler = (req, res) => {
  const body: ApiErrorBody = {
    error: { code: 'NOT_FOUND', message: `Không tìm thấy tài nguyên: ${req.method} ${req.path}` },
  };
  res.status(404).json(body);
};

export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, _next) => {
  const requestId = typeof req.id === 'string' ? req.id : undefined;

  if (err instanceof HttpError) {
    const body: ApiErrorBody = { error: { code: err.code, message: err.message, requestId } };
    if (err.details !== undefined) body.error.details = err.details;
    res.status(err.status).json(body);
    return;
  }

  // Lỗi JSON body không hợp lệ / quá lớn do express.json() ném ra
  if (isBodyParserError(err) && err.type === 'entity.too.large') {
    res.status(413).json({
      error: { code: 'PAYLOAD_TOO_LARGE', message: 'Dữ liệu gửi lên quá lớn', requestId },
    });
    return;
  }
  if (isBodyParserError(err)) {
    res.status(err.status).json({
      error: { code: 'BAD_REQUEST', message: 'Body của request không hợp lệ', requestId },
    });
    return;
  }

  req.log.error({ err }, 'Unhandled error');
  // Không lộ chi tiết lỗi nội bộ ra ngoài
  res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'Đã xảy ra lỗi hệ thống', requestId },
  });
};

function isBodyParserError(err: unknown): err is { status: number; type: string } {
  return (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    'status' in err &&
    typeof (err as { status: unknown }).status === 'number' &&
    (err as { status: number }).status >= 400 &&
    (err as { status: number }).status < 500
  );
}
