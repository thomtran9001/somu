import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}
export const badRequest = (msg: string, details?: unknown) => new AppError(400, 'bad_request', msg, details);
export const unauthorized = (msg = 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn') => new AppError(401, 'unauthorized', msg);
export const forbidden = (msg = 'Bạn không có quyền thực hiện thao tác này') => new AppError(403, 'forbidden', msg);
export const notFound = (msg = 'Không tìm thấy dữ liệu') => new AppError(404, 'not_found', msg);
export const conflict = (msg: string) => new AppError(409, 'conflict', msg);

/** Lỗi vi phạm quy tắc nghiệp vụ trong khi áp dụng mutation (-> status "rejected"). */
export class BusinessError extends Error {}

export function zodMessage(err: ZodError): string {
  return err.issues.map((i) => i.message).join('; ');
}

/** Map lỗi unique/check của PostgreSQL sang thông báo thân thiện. */
export function pgCode(err: unknown): string | undefined {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code ?? e?.cause?.code;
}

export function pgMessage(err: unknown): string | null {
  // Drizzle bọc lỗi pg trong DrizzleQueryError (lỗi gốc ở .cause)
  const raw = err as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } };
  const e = raw?.code ? raw : (raw?.cause ?? raw);
  if (e?.code === '23505') {
    const map: Record<string, string> = {
      workers_code_uq: 'Mã nhân viên đã tồn tại',
      workers_team_pc_uq: 'Số phần cây đã tồn tại trong tổ',
      workers_personnel_uq: 'Số thứ tự nhân viên đã tồn tại',
      work_reports_team_date_uq: 'Tổ đã có báo công trong ngày này',
      attendance_sheet_uq: 'Ngày này đã có phiếu chốt công cùng loại',
      latex_slips_code_uq: 'ID phiếu giao nhận đã tồn tại',
      generated_notes_code_uq: 'ID phiếu phát sinh đã tồn tại',
      latex_lines_slip_worker_garden_uq: 'Trùng công nhân và vườn trong phiếu',
      users_username_lower_uq: 'Tên đăng nhập đã tồn tại',
    };
    return map[e.constraint ?? ''] ?? 'Dữ liệu bị trùng';
  }
  if (e?.code === '23503') return 'Dữ liệu tham chiếu không tồn tại';
  if (e?.code === '23514') return 'Dữ liệu vi phạm ràng buộc nghiệp vụ';
  return null;
}

export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({ error: err.code, message: err.message, details: err.details });
    }
    if (err instanceof ZodError) {
      return reply.status(400).send({ error: 'validation', message: zodMessage(err), details: err.issues });
    }
    const pg = pgMessage(err);
    if (pg) return reply.status(409).send({ error: 'constraint', message: pg });
    const e = err as { statusCode?: number; message?: string; code?: string };
    if (e.statusCode && e.statusCode < 500) {
      return reply.status(e.statusCode).send({ error: e.code ?? 'error', message: e.message });
    }
    req.log.error({ err }, 'Unhandled error');
    return reply.status(500).send({ error: 'internal', message: 'Lỗi hệ thống, vui lòng thử lại' });
  });
}
