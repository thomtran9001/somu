/**
 * Ghi dữ liệu cục bộ (Local First): ghi bản ghi vào IndexedDB + tạo mutation trong outbox
 * trong CÙNG một transaction -> không bao giờ có dữ liệu cục bộ mà thiếu mutation (hoặc ngược lại).
 */
import type { SyncEntity } from '@cs/shared';
import { waitingStatus } from './dexie-store';
import { ENTITY_TABLES, stripMeta, type LocalDb, type LocalRow } from './local-db';
import type { OutboxItem } from './types';

export type LocalOp =
  | { entity: SyncEntity; op: 'upsert'; data: { id: string } & Record<string, unknown> }
  | { entity: SyncEntity; op: 'delete'; id: string }
  /** Cập nhật bản ghi cục bộ mà KHÔNG tạo mutation (server sẽ tự xử lý, ví dụ xóa dây chuyền). */
  | { entity: SyncEntity; op: 'local'; data: ({ id: string } & Record<string, unknown>) | null; id: string };

const uuid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : fallbackUuid());
function fallbackUuid() {
  const b = new Uint8Array(16);
  for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export class LocalRepo {
  constructor(
    private db: LocalDb,
    private onChange: () => void = () => {},
  ) {}

  private tables() {
    return [this.db.outbox, this.db.conflicts, this.db.meta, ...ENTITY_TABLES.map((e) => this.db.table_(e))];
  }

  /** Thực hiện nhiều thao tác nguyên tử. */
  async apply(ops: LocalOp[]): Promise<void> {
    await this.db.transaction('rw', this.tables(), async () => {
      for (const op of ops) await this.applyOne(op);
    });
    this.onChange();
  }

  save(entity: SyncEntity, data: { id: string } & Record<string, unknown>) {
    return this.apply([{ entity, op: 'upsert', data }]);
  }
  remove(entity: SyncEntity, id: string) {
    return this.apply([{ entity, op: 'delete', id }]);
  }

  private async applyOne(op: LocalOp) {
    const table = this.db.table_(op.entity);
    if (op.op === 'local') {
      if (op.data) {
        const row = await table.get(op.id);
        await table.put({ ...(row ?? { _version: 0, _status: 'synced', _server: null }), ...op.data, id: op.id, _updatedAt: Date.now() } as LocalRow);
      } else await table.delete(op.id);
      return;
    }
    const id = op.op === 'upsert' ? op.data.id : op.id;
    const row = await table.get(id);
    const version = row?._version ?? 0;
    const items = await this.db.outbox.where('entityId').equals(id).sortBy('seq');
    const inFlight = items.some((i) => i.status === 'syncing' || i.attempts > 0);
    const last = items[items.length - 1];

    if (op.op === 'delete') {
      if (!row) return;
      if (version === 0 && !inFlight) {
        // Chưa từng lên server: xóa hẳn, không gửi gì
        await this.db.outbox.bulkDelete(items.map((i) => i.seq!));
        await this.db.conflicts.where('entityId').equals(id).delete();
        await table.delete(id);
        return;
      }
      await this.enqueue(op.entity, 'delete', id, undefined, version, last, inFlight);
      await table.delete(id); // ẩn khỏi giao diện ngay; tombstone do outbox mang theo
      return;
    }

    const next: LocalRow = {
      ...(op.data as object),
      id,
      _version: version,
      _status: last?.status === 'conflict' ? 'conflict' : waitingStatus(version),
      _error: last?.status === 'conflict' ? row?._error : null,
      _server: row?._server ?? null,
      _updatedAt: Date.now(),
    } as LocalRow;
    await table.put(next);
    await this.enqueue(op.entity, 'upsert', id, op.data, version, last, inFlight);
  }

  /**
   * Gộp vào mutation chưa gửi nếu có (giảm số request, giữ thứ tự),
   * ngược lại thêm mutation mới vào cuối hàng đợi.
   */
  private async enqueue(entity: SyncEntity, kind: 'upsert' | 'delete', id: string, payload: unknown, version: number, last: OutboxItem | undefined, inFlight: boolean) {
    const now = Date.now();
    if (last && !inFlight && (last.status === 'pending' || last.status === 'failed' || last.status === 'conflict')) {
      await this.db.outbox.update(last.seq!, {
        op: kind,
        payload,
        mutationId: uuid(), // nội dung đổi -> idempotency key mới (chưa từng gửi)
        status: last.status === 'conflict' ? 'conflict' : 'pending',
        attempts: 0,
        nextAttemptAt: now,
        clientTs: new Date().toISOString(),
        lastError: last.status === 'conflict' ? last.lastError : undefined,
      });
      return;
    }
    await this.db.outbox.add({
      mutationId: uuid(),
      entity,
      op: kind,
      entityId: id,
      baseVersion: version,
      payload,
      clientTs: new Date().toISOString(),
      status: 'pending',
      attempts: 0,
      nextAttemptAt: now,
      createdAt: now,
    });
  }

  // ------------------------------------------------------------- Xung đột / lỗi

  /**
   * keep_server: bỏ thay đổi cục bộ, nhận bản server.
   * keep_local : gửi lại bản cục bộ với force=true dựa trên version server mới nhất.
   */
  async resolveConflict(conflictId: string, resolution: 'keep_server' | 'keep_local') {
    const db = this.db;
    await db.transaction('rw', this.tables(), async () => {
      const c = await db.conflicts.get(conflictId);
      if (!c) return;
      const table = db.table_(c.entity);
      const items = await db.outbox.where('entityId').equals(c.entityId).sortBy('seq');
      const srv = c.serverRecord;
      if (resolution === 'keep_server') {
        await db.outbox.bulkDelete(items.map((i) => i.seq!));
        if (c.kind === 'duplicate_key' || !srv?.data) await table.delete(c.entityId);
        if (srv?.data) await table.put({ ...(srv.data as object), id: srv.id, _version: srv.version, _status: 'synced', _error: null, _server: srv.data, _updatedAt: Date.now() } as LocalRow);
      } else {
        const item = items.find((i) => i.conflictId === conflictId) ?? items[0];
        if (!item) return;
        let entityId = c.entityId;
        let payload = item.payload as Record<string, unknown> | undefined;
        if (c.kind === 'duplicate_key' && srv) {
          // Ghi bản của tôi lên bản ghi đang có trên server (cùng ngày/tổ/loại)
          entityId = srv.id;
          payload = payload ? { ...payload, id: srv.id } : payload;
          const row = await table.get(c.entityId);
          await table.delete(c.entityId);
          if (payload) await table.put({ ...(row ? stripMeta(row) : {}), ...payload, id: srv.id, _version: srv.version, _status: 'pending', _error: null, _server: srv.data, _updatedAt: Date.now() } as LocalRow);
        } else {
          await table.update(c.entityId, { _status: 'pending', _error: null, _version: srv?.version ?? 0 });
        }
        for (const it of items) {
          await db.outbox.update(it.seq!, {
            entityId,
            payload: it === item ? payload : it.payload,
            baseVersion: srv?.version ?? 0,
            force: true,
            mutationId: uuid(),
            status: 'pending',
            attempts: 0,
            nextAttemptAt: Date.now(),
            conflictId: undefined,
            lastError: undefined,
          });
        }
      }
      await db.conflicts.delete(conflictId);
    });
    this.onChange();
  }

  /** Bỏ mutation bị từ chối: khôi phục bản server (hoặc xóa nếu chưa từng lên server). */
  async discardFailed(entity: SyncEntity, id: string) {
    const db = this.db;
    await db.transaction('rw', this.tables(), async () => {
      const items = await db.outbox.where('entityId').equals(id).toArray();
      await db.outbox.bulkDelete(items.map((i) => i.seq!));
      const table = db.table_(entity);
      const row = await table.get(id);
      const server = row?._server;
      if (server) await table.put({ ...(server as object), id, _version: row!._version, _status: 'synced', _error: null, _server: server, _updatedAt: Date.now() } as LocalRow);
      else await table.delete(id);
    });
    this.onChange();
  }

  /** Thử gửi lại mutation lỗi (sau khi đã sửa nguyên nhân, ví dụ danh mục được bổ sung). */
  async retryFailed(id: string) {
    await this.db.transaction('rw', this.tables(), async () => {
      const items = await this.db.outbox.where('entityId').equals(id).toArray();
      for (const it of items) if (it.status === 'failed') await this.db.outbox.update(it.seq!, { status: 'pending', attempts: 0, nextAttemptAt: Date.now(), mutationId: uuid() });
    });
    this.onChange();
  }
}
