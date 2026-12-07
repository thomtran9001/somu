/**
 * Database cục bộ (IndexedDB qua Dexie). Đây là database CHÍNH khi offline — không dùng localStorage.
 * Mỗi bảng nghiệp vụ lưu bản ghi aggregate + metadata đồng bộ (_version, _status, _server...).
 */
import Dexie, { type Table } from 'dexie';
import type { SyncEntity, SyncRecord, SyncStatus } from '@cs/shared';
import type { OutboxItem } from './types';

export interface LocalMeta {
  id: string;
  /** Version server mà bản ghi cục bộ dựa trên (0 = chưa từng lên server). */
  _version: number;
  _status: SyncStatus;
  _error?: string | null;
  /** Bản server gần nhất (để hoàn tác/so sánh khi xung đột). */
  _server?: Record<string, unknown> | null;
  _updatedAt: number;
}
export type LocalRow<T = Record<string, unknown>> = T & LocalMeta;

export interface LocalConflict {
  /** conflictId do server cấp. */
  id: string;
  entity: SyncEntity;
  entityId: string;
  kind: 'version' | 'duplicate_key' | 'deleted';
  localData: unknown;
  serverRecord: SyncRecord | null;
  message?: string;
  createdAt: number;
}

export interface KV {
  key: string;
  value: unknown;
}

export class LocalDb extends Dexie {
  worker!: Table<LocalRow, string>;
  work_report!: Table<LocalRow, string>;
  attendance_sheet!: Table<LocalRow, string>;
  latex_slip!: Table<LocalRow, string>;
  generated_note!: Table<LocalRow, string>;
  drc_measurement!: Table<LocalRow, string>;
  /** Hàng đợi đồng bộ (sync_queue). */
  outbox!: Table<OutboxItem, number>;
  conflicts!: Table<LocalConflict, string>;
  meta!: Table<KV, string>;

  constructor(name = 'caosu-local') {
    super(name);
    this.version(1).stores({
      worker: 'id, teamCode, pc, code, _status',
      work_report: 'id, teamCode, reportDate, _status',
      attendance_sheet: 'id, workDate, teamCode, _status',
      latex_slip: 'id, slipDate, teamCode, deliveryCode, _status',
      generated_note: 'id, noteDate, teamCode, code, _status',
      outbox: '++seq, &mutationId, entityId, status, entity',
      conflicts: 'id, entityId, entity',
      meta: 'key',
    });
    // V21: phiếu đo DRC
    this.version(2).stores({ drc_measurement: 'id, measureDate, deliveryId, sample, _status' });
  }

  table_(entity: SyncEntity): Table<LocalRow, string> {
    return this[entity];
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    return (await this.meta.get(key))?.value as T | undefined;
  }
  async setMeta(key: string, value: unknown) {
    await this.meta.put({ key, value });
  }
}

export const ENTITY_TABLES: SyncEntity[] = ['worker', 'work_report', 'attendance_sheet', 'latex_slip', 'generated_note', 'drc_measurement'];

/** Loại bỏ metadata, trả về payload thuần. */
export function stripMeta<T extends Record<string, unknown>>(row: LocalRow<T>): T {
  const { _version, _status, _error, _server, _updatedAt, ...data } = row as LocalRow<Record<string, unknown>>;
  return data as unknown as T;
}
