/**
 * Giao thức đồng bộ (docs/OFFLINE_SYNC.md).
 *
 * PUSH  POST /v1/sync/push  { deviceId, mutations[] }  -> { results[] }
 * PULL  GET  /v1/sync/pull?cursor=N&limit=M            -> { changes[], cursor, hasMore, scopeKey }
 */
import { z } from 'zod';
import { SYNC_ENTITIES, type SyncEntity } from './constants';

export const mutationSchema = z.object({
  /** Idempotency key: UUID do client sinh, giữ nguyên khi retry. */
  mutationId: z.uuid(),
  entity: z.enum(SYNC_ENTITIES),
  op: z.enum(['upsert', 'delete']),
  entityId: z.uuid(),
  /** Version server mà client dựa vào khi sửa. 0 = bản ghi mới. */
  baseVersion: z.number().int().min(0),
  /** Bỏ qua kiểm tra version (chỉ dùng khi người dùng chọn "Dùng bản của tôi" để giải quyết xung đột). */
  force: z.boolean().optional(),
  payload: z.unknown().optional(),
  clientTs: z.string(),
});
export type Mutation = z.infer<typeof mutationSchema>;

export const pushRequestSchema = z.object({
  deviceId: z.string().min(8).max(100),
  mutations: z.array(mutationSchema).min(1).max(200),
});
export type PushRequest = z.infer<typeof pushRequestSchema>;

export type MutationStatus =
  /** Đã áp dụng (hoặc đã áp dụng trước đó — trùng idempotency key). */
  | 'applied'
  /** Version không khớp hoặc trùng khóa nghiệp vụ: cần người dùng quyết định. */
  | 'conflict'
  /** Dữ liệu không hợp lệ / không có quyền / vi phạm quy tắc. Không retry tự động. */
  | 'rejected'
  /** Lỗi tạm thời phía server. Retry với backoff. */
  | 'error';

export interface MutationResult {
  mutationId: string;
  entityId: string;
  status: MutationStatus;
  /** Bản ghi chính thức trên server sau khi áp dụng (đã cấp số chính thức) hoặc bản server khi xung đột. */
  record?: SyncRecord | null;
  conflictId?: string;
  conflictKind?: 'version' | 'duplicate_key' | 'deleted';
  message?: string;
  /** true nếu mutation này đã được xử lý trước đó (retry sau khi mất response). */
  duplicate?: boolean;
}

export interface PushResponse {
  results: MutationResult[];
  serverTime: string;
}

/** Bản ghi đồng bộ (aggregate) gửi từ server. */
export interface SyncRecord<E extends SyncEntity = SyncEntity> {
  entity: E;
  id: string;
  version: number;
  updatedAt: string;
  updatedBy: string | null;
  deletedAt: string | null;
  /** null khi bản ghi đã xóa hoặc ra khỏi phạm vi quyền (tombstone). */
  data: Record<string, unknown> | null;
}

export interface PullResponse {
  changes: SyncRecord[];
  cursor: string;
  hasMore: boolean;
  scopeKey: string;
  serverTime: string;
}

export interface ConflictInfo {
  id: string;
  entity: SyncEntity;
  entityId: string;
  kind: 'version' | 'duplicate_key' | 'deleted';
  localData: unknown;
  serverRecord: SyncRecord | null;
  createdAt: string;
}

export const resolveConflictSchema = z.object({
  resolution: z.enum(['keep_server', 'keep_local']),
});
