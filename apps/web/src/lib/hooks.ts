import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { can, deliveryTeamCode, normalizeSettings, primaryRole, type AppSettings, type Permission } from '@cs/shared';
import type { EngineState } from '@cs/sync-engine';
import { db, engine, getSession, onSession, tb, type AttendanceRow, type DrcRow, type NoteRow, type Reference, type SessionState, type SlipRow, type WorkerRow, type WorkReportRow } from './services';

export function useSession(): SessionState {
  return useSyncExternalStore(onSession as (cb: () => void) => () => void, getSession, getSession);
}

export function useSyncState(): EngineState {
  const [s, setS] = useState(engine.getState());
  useEffect(() => {
    const off = engine.subscribe(setS);
    return () => {
      off();
    };
  }, []);
  return s;
}

/** Người dùng hiện tại + kiểm tra quyền. */
export function useAuth() {
  const s = useSession();
  const user = s.status === 'authenticated' || s.status === 'expired' ? s.session.user : null;
  const role = user ? primaryRole(user) : 'other';
  return {
    user,
    can: (p: Permission) => can(user, p),
    /** Xem/ghi dữ liệu mọi tổ (Admin; KHĐT chỉ đọc để chọn phiếu giao nhận). */
    isAdmin: can(user, 'scope.all_teams'),
    /** Vai trò: admin · team (Tổ trưởng) · group (Nhóm trưởng) · station (Phòng KHĐT) */
    role,
    teamCode: user?.teamCode ?? null,
    pcFrom: user?.pcFrom ?? null,
    pcTo: user?.pcTo ?? null,
  };
}

/** Cấu hình số phiếu/ngày + khung giờ (bản lưu trên máy, mặc định giống mockup). */
export function useSettings(): AppSettings {
  return normalizeSettings(useReference().settings);
}

/** Nhãn số phần cây (mockup V21: "Phần cây số N"). */
export function pcLabel(w: { pc: number } | null | undefined) {
  return w ? `Phần cây số ${w.pc}` : '?';
}

export function useReference(): Reference {
  const ref = useLiveQuery(() => db.getMeta<Reference>('reference'), []);
  return ref ?? { teams: [], vehicles: [], companies: [] };
}

export type { WorkerRow, WorkReportRow, AttendanceRow, SlipRow, NoteRow, DrcRow };

const byPc = (a: { teamCode: string; pc: number }, b: { teamCode: string; pc: number }) =>
  a.teamCode.localeCompare(b.teamCode, undefined, { numeric: true }) || a.pc - b.pc;

/** Danh sách nhân công (đã lọc theo phạm vi quyền ở server), sắp theo tổ/PC. */
export function useWorkers(team?: string | null): WorkerRow[] | undefined {
  return useLiveQuery(async () => {
    const rows = (team ? await tb.worker.where('teamCode').equals(team).toArray() : await tb.worker.toArray()) as WorkerRow[];
    return rows.sort(byPc);
  }, [team ?? '']);
}

export function useWorkerMap() {
  const workers = useWorkers();
  return new Map((workers ?? []).map((w) => [w.id, w]));
}

export function useSlips(): SlipRow[] | undefined {
  return useLiveQuery(() => tb.latex_slip.toArray() as Promise<SlipRow[]>, []);
}
export function useNotes(): NoteRow[] | undefined {
  return useLiveQuery(() => tb.generated_note.toArray() as Promise<NoteRow[]>, []);
}

/** Số mutation đang chờ theo entityId (để hiện trạng thái đồng bộ từng dòng). */
export function useOutboxIndex() {
  return useLiveQuery(async () => {
    const m = new Map<string, string>();
    for (const o of await db.outbox.toArray()) m.set(o.entityId, o.status);
    return m;
  }, []);
}

export function useDrc(): DrcRow[] | undefined {
  return useLiveQuery(() => tb.drc_measurement.toArray() as Promise<DrcRow[]>, []);
}

export function teamLabel(code: string | null | undefined) {
  return code ? `Tổ ${code}` : 'Tất cả tổ';
}
/** Mã tổ trong phiếu/báo cáo (T01, BR1). */
export const teamShort = deliveryTeamCode;
