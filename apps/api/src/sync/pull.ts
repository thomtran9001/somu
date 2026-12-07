/**
 * PULL: trả các aggregate thay đổi sau `cursor` (seq của sync_changes), lọc theo phạm vi tổ.
 * Bản ghi đã xóa hoặc đã ra khỏi phạm vi quyền -> tombstone (data = null).
 */
import { sql } from 'drizzle-orm';
import type { Database } from '@cs/database';
import { allowedTeams, inScope, scopeKey, type PullResponse, type SyncEntity, type SyncRecord, type UserScope } from '@cs/shared';
import { loaders, toRecord } from './records';

export async function processPull(db: Database, scope: UserScope, cursor: number, limit: number): Promise<PullResponse> {
  const teams = allowedTeams(scope);
  const rows = (
    await db.execute(
      teams === null
        ? sql`SELECT seq, entity, entity_id FROM sync_changes WHERE seq > ${cursor} ORDER BY seq LIMIT ${limit + 1}`
        : sql`SELECT seq, entity, entity_id FROM sync_changes WHERE seq > ${cursor} AND team_codes && ${toPgArray(teams)}::text[] ORDER BY seq LIMIT ${limit + 1}`,
    )
  ).rows as Array<{ seq: string | number; entity: SyncEntity; entity_id: string }>;

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  const nextCursor = page.length ? Number(page[page.length - 1].seq) : cursor;

  // Gộp theo entity, giữ thứ tự xuất hiện cuối cùng
  const order: Array<{ entity: SyncEntity; id: string }> = [];
  const seen = new Set<string>();
  for (let i = page.length - 1; i >= 0; i--) {
    const k = page[i].entity + ':' + page[i].entity_id;
    if (seen.has(k)) continue;
    seen.add(k);
    order.unshift({ entity: page[i].entity, id: page[i].entity_id });
  }

  const byEntity = new Map<SyncEntity, string[]>();
  for (const o of order) (byEntity.get(o.entity) ?? byEntity.set(o.entity, []).get(o.entity)!).push(o.id);
  const loaded = new Map<string, SyncRecord>();
  for (const [entity, ids] of byEntity) {
    const map = await loaders[entity](db, ids);
    for (const id of ids) {
      const l = map.get(id);
      if (!l) {
        loaded.set(entity + ':' + id, { entity, id, version: 0, updatedAt: new Date().toISOString(), updatedBy: null, deletedAt: new Date().toISOString(), data: null });
        continue;
      }
      loaded.set(entity + ':' + id, toRecord(entity, l, inScope(scope, l.teamCode)));
    }
  }

  return {
    changes: order.map((o) => loaded.get(o.entity + ':' + o.id)!),
    cursor: String(nextCursor),
    hasMore,
    scopeKey: scopeKey(scope),
    serverTime: new Date().toISOString(),
  };
}

function toPgArray(values: string[]) {
  return '{' + values.map((v) => '"' + v.replace(/(["\\])/g, '\\$1') + '"').join(',') + '}';
}
