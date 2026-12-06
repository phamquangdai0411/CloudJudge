import type { z } from 'zod';
import { HttpError } from './error-handler.js';

/** Kiểm tra dữ liệu theo schema zod; sai thì ném 400 VALIDATION_ERROR kèm danh sách lỗi theo trường. */
export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      'Dữ liệu không hợp lệ',
      result.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
    );
  }
  return result.data;
}
