/** Cài đặt SyncStore trên IndexedDB (Dexie). */
import type { MutationResult, SyncRecord } from '@cs/shared';
import { ENTITY_TABLES, type LocalDb, type LocalRow } from './local-db';
import type { OutboxItem, SyncStore } from './types';

const ALL_TABLES = (db: LocalDb) => [db.outbox, db.conflicts, db.meta, ...ENTITY_TABLES.map((e) => db.table_(e))];

/** Trạng thái hiển thị của bản ghi khi còn mutation chờ gửi. */
export function waitingStatus(version: number) {
  return version > 0 ? ('pending' as const) : ('local_only' as const);
}

export class DexieSyncStore implements SyncStore {
  constructor(private db: LocalDb) {}

  async getReadyOutbox(limit: number, now: number): Promise<OutboxItem[]> {
    const all = await this.db.outbox.orderBy('seq').toArray();
    const blocked = new Set<string>();
    const out: OutboxItem[] = [];
    for (const it of all) {
      if (blocked.has(it.entityId)) continue;
      // Mỗi entity chỉ gửi mục đầu tiên trong một lô (các mục sau cần baseVersion mới)
      blocked.add(it.entityId);
      if (it.status !== 'pending' || it.nextAttemptAt > now) continue;
      out.push(it);
      if (out.length >= limit) break;
    }
    return out;
  }

  async markSyncing(items: OutboxItem[]) {
    await this.db.transaction('rw', ALL_TABLES(this.db), async () => {
      for (const it of items) {
        await this.db.outbox.update(it.seq!, { status: 'syncing' });
        await this.db.table_(it.entity).update(it.entityId, { _status: 'syncing' });
      }
    });
  }

  async resetSyncing() {
    await this.db.transaction('rw', ALL_TABLES(this.db), async () => {
      const items = await this.db.outbox.where('status').equals('syncing').toArray();
      for (const it of items) {
        await this.db.outbox.update(it.seq!, { status: 'pending' });
        const row = await this.db.table_(it.entity).get(it.entityId);
        if (row) await this.db.table_(it.entity).update(it.entityId, { _status: waitingStatus(row._version) });
      }
    });
  }

  async markRetry(items: OutboxItem[], error: string, backoff: (attempts: number) => number) {
    await this.db.transaction('rw', ALL_TABLES(this.db), async () => {
      for (const it of items) {
        const cur = await this.db.outbox.get(it.seq!);
        if (!cur) continue;
        const attempts = cur.attempts + 1;
        await this.db.outbox.update(it.seq!, { status: 'pending', attempts, nextAttemptAt: Date.now() + backoff(attempts), lastError: error });
        const row = await this.db.table_(it.entity).get(it.entityId);
        if (row) await this.db.table_(it.entity).update(it.entityId, { _status: waitingStatus(row._version) });
      }
    });
  }

  async applyPushResult(item: OutboxItem, r: MutationResult) {
    const db = this.db;
    await db.transaction('rw', ALL_TABLES(db), async () => {
      const table = db.table_(item.entity);
      const cur = await db.outbox.get(item.seq!);
      if (!cur) return;
      const row = await table.get(item.entityId);

      if (r.status === 'applied') {
        await db.outbox.delete(item.seq!);
        const rest = await db.outbox.where('entityId').equals(item.entityId).sortBy('seq');
        const rec = r.record;
        const newVersion = rec?.version ?? row?._version ?? 0;
        // Rebase các mutation sau của cùng bản ghi lên version mới
        for (const later of rest) {
          if (later.status === 'pending' || later.status === 'failed') await db.outbox.update(later.seq!, { baseVersion: newVersion });
        }
        if (rest.length) {
          if (row) await table.update(item.entityId, { _version: newVersion, _server: rec?.data ?? null, _status: 'pending' });
          return;
        }
        if (!rec || !rec.data) {
          await table.delete(item.entityId);
          return;
        }
        // Server có thể đã cấp lại ID phiếu/mã chuyến -> lấy bản chính thức
        await table.put({ ...(rec.data as object), id: rec.id, _version: rec.version, _status: 'synced', _error: null, _server: rec.data, _updatedAt: Date.now() } as LocalRow);
        return;
      }

      if (r.status === 'conflict') {
        await db.outbox.update(item.seq!, { status: 'conflict', conflictId: r.conflictId, lastError: r.message });
        if (row) await table.update(item.entityId, { _status: 'conflict', _error: r.message ?? null, _server: r.record?.data ?? row._server ?? null });
        await db.conflicts.put({
          id: r.conflictId ?? item.mutationId,
          entity: item.entity,
          entityId: item.entityId,
          kind: r.conflictKind ?? 'version',
          localData: item.op === 'delete' ? null : item.payload,
          serverRecord: r.record ?? null,
          message: r.message,
          createdAt: Date.now(),
        });
        return;
      }

      // rejected
      await db.outbox.update(item.seq!, { status: 'failed', lastError: r.message ?? 'Bị từ chối' });
      if (row) await table.update(item.entityId, { _status: 'failed', _error: r.message ?? 'Bị từ chối' });
    });
  }

  async getCursor() {
    return (await this.db.getMeta<string>('cursor')) ?? '0';
  }

  async applyPull(changes: SyncRecord[], cursor: string) {
    const db = this.db;
    await db.transaction('rw', ALL_TABLES(db), async () => {
      for (const c of changes) {
        const table = db.table_(c.entity);
        const hasLocal = (await db.outbox.where('entityId').equals(c.id).count()) > 0;
        if (hasLocal) {
          // Không ghi đè thay đổi chưa đồng bộ; chỉ cập nhật bản server để so sánh/hoàn tác
          const row = await table.get(c.id);
          if (row) await table.update(c.id, { _server: c.data });
          const conflicts = await db.conflicts.where('entityId').equals(c.id).toArray();
          for (const k of conflicts) await db.conflicts.update(k.id, { serverRecord: c });
          continue;
        }
        if (!c.data) await table.delete(c.id);
        else await table.put({ ...(c.data as object), id: c.id, _version: c.version, _status: 'synced', _error: null, _server: c.data, _updatedAt: Date.now() } as LocalRow);
      }
      await db.setMeta('cursor', cursor);
      await db.setMeta('lastPullAt', Date.now());
    });
  }

  async getScopeKey() {
    return (await this.db.getMeta<string>('scopeKey')) ?? null;
  }
  async setScopeKey(key: string) {
    await this.db.setMeta('scopeKey', key);
  }

  async resetPulledData() {
    const db = this.db;
    await db.transaction('rw', ALL_TABLES(db), async () => {
      const keep = new Set((await db.outbox.toArray()).map((o) => o.entityId));
      for (const e of ENTITY_TABLES) {
        const ids = (await db.table_(e).toCollection().primaryKeys()) as string[];
        await db.table_(e).bulkDelete(ids.filter((id) => !keep.has(id)));
      }
      await db.setMeta('cursor', '0');
    });
  }

  async countUnsynced() {
    const all = await this.db.outbox.toArray();
    return {
      pending: all.filter((o) => o.status === 'pending' || o.status === 'syncing').length,
      failed: all.filter((o) => o.status === 'failed').length,
      conflict: all.filter((o) => o.status === 'conflict').length,
    };
  }
}
