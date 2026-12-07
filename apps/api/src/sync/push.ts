/**
 * Xử lý PUSH: mỗi mutation chạy trong một transaction riêng, tuần tự theo thứ tự client gửi.
 *
 * 1. Idempotency: mutation_id đã có trong sync_operations -> trả lại kết quả cũ (duplicate=true).
 * 2. Khóa SYNC_WRITE_LOCK (pg_advisory_xact_lock) -> các commit diễn ra theo đúng thứ tự seq.
 * 3. Kiểm tra quyền chức năng + phạm vi tổ.
 * 4. Validate payload (Zod, cùng schema với client).
 * 5. Optimistic concurrency: baseVersion phải bằng version hiện tại (trừ khi force).
 * 6. Kiểm tra trùng khóa nghiệp vụ (báo công theo ngày, phiếu chốt công theo loại).
 * 7. Áp dụng, ghi sync_changes + audit_logs + sync_operations trong cùng transaction.
 */
import { eq, sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { SYNC_WRITE_LOCK, tables as t, type Database } from '@cs/database';
import { inScope, type Mutation, type MutationResult, type SyncRecord, type UserScope } from '@cs/shared';
import { BusinessError, pgMessage, zodMessage } from '../lib/errors';
import { handlers, tableName } from './handlers';
import { loadOne, lockRow, logChange, toRecord, type Tx } from './records';

interface PushCtx {
  db: Database;
  scope: UserScope;
  deviceId: string;
  ip?: string;
  log: FastifyBaseLogger;
  timeZone: string;
}

class Outcome extends Error {
  constructor(public result: Omit<MutationResult, 'mutationId' | 'entityId'>) {
    super(result.status);
  }
}

export async function processPush(ctx: PushCtx, mutations: Mutation[]): Promise<MutationResult[]> {
  const results: MutationResult[] = [];
  for (const m of mutations) {
    results.push(await processOne(ctx, m));
  }
  await ctx.db.update(t.devices).set({ lastPushAt: new Date().toISOString(), lastSeenAt: new Date().toISOString() }).where(eq(t.devices.id, ctx.deviceId));
  return results;
}

async function currentRecord(db: Database | Tx, m: Mutation, scope: UserScope): Promise<SyncRecord | null> {
  const l = await loadOne(db, m.entity, m.entityId);
  return l ? toRecord(m.entity, l, inScope(scope, l.teamCode)) : null;
}

async function processOne(ctx: PushCtx, m: Mutation): Promise<MutationResult> {
  const base = { mutationId: m.mutationId, entityId: m.entityId };
  // 1. Idempotency (đọc nhanh ngoài transaction)
  const prev = await ctx.db.select().from(t.syncOperations).where(eq(t.syncOperations.mutationId, m.mutationId));
  if (prev[0]) {
    const stored = (prev[0].result ?? {}) as MutationResult;
    return { ...stored, ...base, duplicate: true, record: await currentRecord(ctx.db, m, ctx.scope) };
  }

  try {
    return await ctx.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${SYNC_WRITE_LOCK})`);
      // Kiểm tra lại idempotency sau khi giữ khóa (hai request trùng chạy song song)
      const again = await tx.select().from(t.syncOperations).where(eq(t.syncOperations.mutationId, m.mutationId));
      if (again[0]) return { ...((again[0].result ?? {}) as MutationResult), ...base, duplicate: true, record: await currentRecord(tx, m, ctx.scope) };

      const finish = async (r: Omit<MutationResult, 'mutationId' | 'entityId'>): Promise<MutationResult> => {
        const result: MutationResult = { ...base, ...r };
        const { record: _omit, ...stored } = result;
        await tx.insert(t.syncOperations).values({
          mutationId: m.mutationId,
          userId: ctx.scope.userId,
          deviceId: ctx.deviceId,
          entity: m.entity,
          entityId: m.entityId,
          op: m.op,
          status: r.status,
          result: stored,
        });
        return result;
      };

      try {
        const h = handlers[m.entity];
        // 3. Quyền chức năng
        const perm = m.op === 'delete' ? h.deletePerm : h.writePerm;
        if (!ctx.scope.permissions.includes(perm)) throw new Outcome({ status: 'rejected', message: 'Bạn không có quyền thực hiện thao tác này' });

        await lockRow(tx, tableName[m.entity], m.entityId);
        const existing = await loadOne(tx, m.entity, m.entityId);
        if (existing && !inScope(ctx.scope, existing.teamCode)) throw new Outcome({ status: 'rejected', message: 'Bản ghi không thuộc phạm vi tổ của bạn' });

        const now = new Date().toISOString();
        const applyCtx = { tx, scope: ctx.scope, now, clientTs: m.clientTs, timeZone: ctx.timeZone };

        if (m.op === 'delete') {
          if (!existing || existing.meta.deletedAt) return finish({ status: 'applied', record: existing ? toRecord(m.entity, existing) : null });
          if (!m.force && m.baseVersion !== existing.meta.version) {
            throw await conflictOutcome(tx, ctx, m, 'version', toRecord(m.entity, existing));
          }
          const affected = await tx.transaction(async (sp) => h.remove({ ...applyCtx, tx: sp }, existing));
          for (const a of affected) await logChange(tx, a.entity, a.id, a.teams);
          await audit(tx, ctx, 'delete', m, existing.data, null);
          return finish({ status: 'applied', record: toRecord(m.entity, (await loadOne(tx, m.entity, m.entityId))!) });
        }

        // 4. Validate
        const parsed = h.schema.safeParse(m.payload);
        if (!parsed.success) throw new Outcome({ status: 'rejected', message: zodMessage(parsed.error) });
        const p = parsed.data as { id: string };
        if (p.id !== m.entityId) throw new Outcome({ status: 'rejected', message: 'ID bản ghi không khớp' });
        if (!inScope(ctx.scope, h.teamOf(p))) throw new Outcome({ status: 'rejected', message: 'Bản ghi không thuộc phạm vi tổ của bạn' });

        // 5. Optimistic concurrency
        if (existing && !m.force) {
          if (existing.meta.deletedAt) throw await conflictOutcome(tx, ctx, m, 'deleted', toRecord(m.entity, existing));
          if (m.baseVersion !== existing.meta.version) throw await conflictOutcome(tx, ctx, m, 'version', toRecord(m.entity, existing));
        }
        // 6. Trùng khóa nghiệp vụ
        if (h.duplicateOf) {
          const dupId = await h.duplicateOf(tx, p, existing);
          if (dupId) {
            const dup = await loadOne(tx, m.entity, dupId);
            throw await conflictOutcome(tx, ctx, m, 'duplicate_key', dup ? toRecord(m.entity, dup) : null);
          }
        }

        // 7. Áp dụng
        const affected = await tx.transaction(async (sp) => h.upsert({ ...applyCtx, tx: sp }, p, existing));
        for (const a of affected) await logChange(tx, a.entity, a.id, a.teams);
        const after = (await loadOne(tx, m.entity, m.entityId))!;
        await audit(tx, ctx, existing ? 'update' : 'create', m, existing?.data ?? null, after.data);
        return finish({ status: 'applied', record: toRecord(m.entity, after) });
      } catch (err) {
        if (err instanceof Outcome) return finish(err.result);
        if (err instanceof BusinessError) return finish({ status: 'rejected', message: err.message });
        const pg = pgMessage(err);
        if (pg) return finish({ status: 'rejected', message: pg });
        throw err;
      }
    });
  } catch (err) {
    ctx.log.error({ err, mutationId: m.mutationId }, 'push mutation failed');
    return { ...base, status: 'error', message: 'Lỗi tạm thời trên server, sẽ thử lại' };
  }
}

async function conflictOutcome(tx: Tx, ctx: PushCtx, m: Mutation, kind: 'version' | 'duplicate_key' | 'deleted', serverRecord: SyncRecord | null) {
  const [row] = await tx
    .insert(t.syncConflicts)
    .values({
      entity: m.entity,
      entityId: m.entityId,
      kind,
      userId: ctx.scope.userId,
      deviceId: ctx.deviceId,
      mutationId: m.mutationId,
      localData: (m.payload ?? null) as object,
      serverRecord: serverRecord as unknown as object,
    })
    .returning({ id: t.syncConflicts.id });
  const message =
    kind === 'duplicate_key'
      ? 'Đã có bản ghi trùng (cùng ngày/tổ/loại) trên server'
      : kind === 'deleted'
        ? 'Bản ghi đã bị xóa trên server'
        : 'Bản ghi đã được người khác sửa trên server';
  return new Outcome({ status: 'conflict', conflictKind: kind, conflictId: row.id, record: serverRecord, message });
}

async function audit(tx: Tx, ctx: PushCtx, action: string, m: Mutation, before: unknown, after: unknown) {
  await tx.insert(t.auditLogs).values({
    userId: ctx.scope.userId,
    deviceId: ctx.deviceId,
    action,
    entity: m.entity,
    entityId: m.entityId,
    before: before as object,
    after: after as object,
    ip: ctx.ip,
  });
}
