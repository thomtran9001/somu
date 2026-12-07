/**
 * Khởi tạo các service dùng chung: LocalDb (IndexedDB), LocalRepo, SyncEngine, HTTP client, phiên đăng nhập.
 *
 * Phiên offline:
 * - Đăng nhập lần đầu BẮT BUỘC có mạng.
 * - Sau đó được tiếp tục làm việc offline tối đa `offlineSessionDays` ngày kể từ lần xác thực online cuối.
 * - Refresh token được mã hóa (secure.ts). Access token chỉ nằm trong bộ nhớ.
 */
import Dexie, { type Table } from 'dexie';
import { scopeKey as computeScopeKey, type AppSettings, type AttendanceSheet, type DrcMeasurement, type GeneratedNote, type LatexSlip, type UserScope, type Worker, type WorkReport } from '@cs/shared';
import { AuthError, DexieSyncStore, HttpClient, HttpError, HttpTransport, LocalDb, LocalRepo, NetworkError, SyncEngine, type LocalRow } from '@cs/sync-engine';
import { apiBase, deviceId, deviceName } from './platform';
import { seal, unseal, type Sealed } from './secure';

export interface StoredSession {
  userId: string;
  username: string;
  user: UserScope;
  scopeKey: string;
  refresh: Sealed;
  refreshExpiresAt: string;
  lastOnlineAuthAt: number;
  offlineSessionDays: number;
}

export type SessionState =
  | { status: 'loading' }
  | { status: 'anonymous'; reason?: string }
  | { status: 'expired'; session: StoredSession; reason: string }
  | { status: 'authenticated'; session: StoredSession; offline: boolean };

export interface Reference {
  teams: Array<{ code: string; name: string; companyCode: string | null; sortOrder: number }>;
  vehicles: Array<{ code: string; sortOrder: number }>;
  companies: Array<{ code: string; name: string }>;
  /** Cấu hình số phiếu/ngày + khung giờ (lưu trên máy để áp dụng khi offline). */
  settings?: AppSettings;
}

export const db = new LocalDb('caosu-local');

export type WorkerRow = LocalRow<Worker>;
export type WorkReportRow = LocalRow<WorkReport>;
export type AttendanceRow = LocalRow<AttendanceSheet>;
export type SlipRow = LocalRow<LatexSlip>;
export type NoteRow = LocalRow<GeneratedNote>;
export type DrcRow = LocalRow<DrcMeasurement>;
/** Truy cập bảng cục bộ có kiểu (UI chỉ đọc; ghi luôn đi qua repo để có outbox). */
export const tb = {
  worker: db.worker as unknown as Table<WorkerRow, string>,
  work_report: db.work_report as unknown as Table<WorkReportRow, string>,
  attendance_sheet: db.attendance_sheet as unknown as Table<AttendanceRow, string>,
  latex_slip: db.latex_slip as unknown as Table<SlipRow, string>,
  generated_note: db.generated_note as unknown as Table<NoteRow, string>,
  drc_measurement: db.drc_measurement as unknown as Table<DrcRow, string>,
};
let accessToken: string | null = null;
let current: SessionState = { status: 'loading' };
const listeners = new Set<(s: SessionState) => void>();

function setSession(s: SessionState) {
  current = s;
  listeners.forEach((l) => l(s));
}
export function getSession() {
  return current;
}
export function onSession(fn: (s: SessionState) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

let refreshing: Promise<boolean> | null = null;
async function refreshToken(): Promise<boolean> {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const s = await db.getMeta<StoredSession>('session');
    const token = await unseal(db, s?.refresh);
    if (!s || !token) return false;
    try {
      const res = await http.request<LoginResponse>('POST', '/v1/auth/refresh', { refreshToken: token, deviceId: deviceId() }, { auth: false, timeoutMs: 15000 });
      await persistLogin(res);
      return true;
    } catch (err) {
      if (err instanceof NetworkError) throw err;
      if (err instanceof AuthError || (err instanceof HttpError && err.status === 401)) return false;
      throw err;
    }
  })().finally(() => (refreshing = null));
  return refreshing;
}

export const http = new HttpClient({ baseUrl: apiBase, auth: { getAccessToken: () => accessToken, refresh: refreshToken } });
export const engine = new SyncEngine({
  store: new DexieSyncStore(db),
  transport: new HttpTransport(http, deviceId()),
  deviceId: deviceId(),
  intervalMs: 30_000,
});
export const repo = new LocalRepo(db, () => engine.notifyLocalChange());

engine.subscribe((s) => {
  if (s.authRequired && current.status === 'authenticated') {
    setSession({ status: 'expired', session: current.session, reason: 'Phiên đăng nhập đã hết hạn hoặc bị thu hồi. Đăng nhập lại để tiếp tục đồng bộ (dữ liệu chưa đồng bộ vẫn được giữ trên máy).' });
  }
});

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: string;
  user: UserScope;
  scopeKey: string;
  offlineSessionDays: number;
}

async function persistLogin(res: LoginResponse) {
  accessToken = res.accessToken;
  const session: StoredSession = {
    userId: res.user.userId,
    username: res.user.username,
    user: res.user,
    scopeKey: res.scopeKey ?? computeScopeKey(res.user),
    refresh: await seal(db, res.refreshToken),
    refreshExpiresAt: res.refreshExpiresAt,
    lastOnlineAuthAt: Date.now(),
    offlineSessionDays: res.offlineSessionDays,
  };
  await db.setMeta('session', session);
  await db.setMeta('ownerUserId', session.userId);
  if (current.status === 'authenticated' || current.status === 'expired') setSession({ status: 'authenticated', session, offline: false });
  return session;
}

export function offlineValid(s: StoredSession) {
  return Date.now() < s.lastOnlineAuthAt + s.offlineSessionDays * 86400_000;
}
export function offlineValidUntil(s: StoredSession) {
  return new Date(s.lastOnlineAuthAt + s.offlineSessionDays * 86400_000);
}

/** Khởi động app: khôi phục phiên (online hoặc offline). */
export async function bootstrap() {
  await db.open();
  const s = await db.getMeta<StoredSession>('session');
  if (!s) return setSession({ status: 'anonymous' });
  try {
    const ok = await refreshToken();
    if (!ok) return setSession({ status: 'expired', session: s, reason: 'Phiên đăng nhập đã hết hạn hoặc bị thu hồi. Vui lòng đăng nhập lại.' });
    const fresh = (await db.getMeta<StoredSession>('session'))!;
    setSession({ status: 'authenticated', session: fresh, offline: false });
    void loadReference();
  } catch {
    // Không kết nối được máy chủ -> dùng phiên offline nếu còn hạn
    if (offlineValid(s)) setSession({ status: 'authenticated', session: s, offline: true });
    else setSession({ status: 'expired', session: s, reason: `Phiên làm việc offline đã hết hạn (${s.offlineSessionDays} ngày). Cần kết nối mạng để đăng nhập lại.` });
  }
  if (current.status === 'authenticated') {
    engine.clearAuthRequired();
    await engine.start();
  }
}

export class DataOwnerError extends Error {
  constructor(
    public ownerUsername: string,
    public pending: number,
  ) {
    super('Thiết bị đang có dữ liệu chưa đồng bộ của tài khoản khác');
  }
}

/** Đăng nhập (bắt buộc online). Nếu thiết bị còn dữ liệu chưa đồng bộ của tài khoản khác -> chặn trừ khi người dùng xác nhận xóa. */
export async function login(username: string, password: string, opts: { discardOtherUserData?: boolean; setup?: boolean } = {}) {
  const res = await http.request<LoginResponse>('POST', opts.setup ? '/v1/setup/admin' : '/v1/auth/login', { username, password, deviceId: deviceId(), deviceName: deviceName() }, { auth: false });
  const owner = await db.getMeta<string>('ownerUserId');
  if (owner && owner !== res.user.userId) {
    const pending = await db.outbox.count();
    const prev = await db.getMeta<StoredSession>('session');
    if (pending > 0 && !opts.discardOtherUserData) {
      // Thu hồi phiên vừa tạo vì chưa dùng
      accessToken = res.accessToken;
      await http.request('POST', '/v1/auth/logout').catch(() => {});
      accessToken = null;
      throw new DataOwnerError(prev?.username ?? 'khác', pending);
    }
    await wipeLocalData();
  }
  setSession({ status: 'loading' });
  const session = await persistLogin(res);
  setSession({ status: 'authenticated', session, offline: false });
  engine.clearAuthRequired();
  await engine.start();
  void engine.sync('login');
  void loadReference();
}

export async function loadReference() {
  try {
    const ref = await http.request<Reference>('GET', '/v1/reference');
    await db.setMeta('reference', ref);
  } catch {
    /* offline: dùng bản đã lưu */
  }
}

/** Xóa toàn bộ dữ liệu cục bộ (giữ deviceId/serverUrl trong localStorage). */
export async function wipeLocalData() {
  engine.stop();
  accessToken = null;
  db.close();
  await Dexie.delete(db.name);
  await db.open();
}

/** Đăng xuất: thu hồi phiên server (nếu online) và xóa dữ liệu cục bộ. Gọi sau khi đã xác nhận dữ liệu chưa đồng bộ. */
export async function logout() {
  await http.request('POST', '/v1/auth/logout', undefined, { timeoutMs: 5000 }).catch(() => {});
  await wipeLocalData();
  setSession({ status: 'anonymous' });
}

export async function changePassword(currentPassword: string, newPassword: string) {
  const res = await http.request<LoginResponse>('POST', '/v1/auth/change-password', { currentPassword, newPassword });
  await persistLogin(res);
}

/** Báo server đã giải quyết xung đột (không bắt buộc thành công — dữ liệu đi qua outbox). */
export async function reportConflictResolution(conflictId: string, resolution: 'keep_server' | 'keep_local') {
  await http.request('POST', `/v1/sync/conflicts/${conflictId}/resolve`, { resolution }).catch(() => {});
}
