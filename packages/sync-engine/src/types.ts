import type { Mutation, MutationResult, PullResponse, PushRequest, PushResponse, SyncEntity, SyncRecord } from '@cs/shared';

export type OutboxStatus = 'pending' | 'syncing' | 'failed' | 'conflict';

/** Một mutation chờ gửi trong hàng đợi `sync_queue` (outbox). */
export interface OutboxItem extends Mutation {
  /** Thứ tự tạo (tự tăng) — đảm bảo gửi theo đúng thứ tự phụ thuộc. */
  seq?: number;
  status: OutboxStatus;
  attempts: number;
  /** epoch ms — chưa tới thời điểm thì chưa gửi lại (exponential backoff). */
  nextAttemptAt: number;
  lastError?: string;
  conflictId?: string;
  createdAt: number;
}

/** Lưu trữ cục bộ mà engine cần. Ứng dụng web cài đặt bằng Dexie (IndexedDB). */
export interface SyncStore {
  /** Các mutation sẵn sàng gửi (status=pending, tới hạn), theo thứ tự seq, bỏ qua entity đang bị chặn. */
  getReadyOutbox(limit: number, now: number): Promise<OutboxItem[]>;
  markSyncing(items: OutboxItem[]): Promise<void>;
  /** Ứng dụng bị tắt giữa chừng: đưa các mục 'syncing' về 'pending' khi khởi động. */
  resetSyncing(): Promise<void>;
  /** Áp dụng kết quả PUSH (cập nhật bản ghi cục bộ + outbox) trong một transaction. */
  applyPushResult(item: OutboxItem, result: MutationResult): Promise<void>;
  /** Lỗi tạm thời: trả về pending với backoff. */
  markRetry(items: OutboxItem[], error: string, backoff: (attempts: number) => number): Promise<void>;
  getCursor(): Promise<string>;
  /** Áp dụng một trang PULL + lưu cursor trong cùng transaction. */
  applyPull(changes: SyncRecord[], cursor: string): Promise<void>;
  getScopeKey(): Promise<string | null>;
  setScopeKey(key: string): Promise<void>;
  /** Phạm vi quyền thay đổi: xóa dữ liệu đã tải về (giữ outbox), cursor = 0. */
  resetPulledData(): Promise<void>;
  countUnsynced(): Promise<{ pending: number; failed: number; conflict: number }>;
}

export class NetworkError extends Error {}
export class AuthError extends Error {}
export class ServerError extends Error {}

export interface SyncTransport {
  /** Kiểm tra kết nối thực tế tới backend (không chỉ dựa vào navigator.onLine). */
  ping(): Promise<boolean>;
  push(req: PushRequest): Promise<PushResponse>;
  pull(cursor: string, limit: number): Promise<PullResponse>;
}

export type EngineState = {
  /** Backend có phản hồi hay không (kết quả ping/request gần nhất). */
  reachable: boolean;
  syncing: boolean;
  lastSyncAt: number | null;
  lastError: string | null;
  pending: number;
  failed: number;
  conflict: number;
  /** Cần đăng nhập lại (refresh token hết hạn/thu hồi). */
  authRequired: boolean;
};

export type { SyncEntity };
