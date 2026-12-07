/**
 * Sync Engine — Local First → Sync Later.
 *
 * - PUSH: gửi outbox theo lô, theo thứ tự; kết quả từng mutation được áp dụng nguyên tử.
 * - PULL: tải thay đổi theo cursor, phân trang, áp dụng tombstone.
 * - Retry exponential backoff + jitter. Lỗi mạng giữa chừng: các mục 'syncing' quay về 'pending'
 *   và gửi lại với cùng mutationId (server khử trùng bằng sync_operations).
 * - Kích hoạt: khởi động, có mạng trở lại, app quay lại foreground, định kỳ, ngay sau khi ghi cục bộ.
 *   Không dựa duy nhất vào sự kiện `online`: luôn ping backend trước khi đồng bộ.
 */
import { AuthError, NetworkError, type EngineState, type SyncStore, type SyncTransport } from './types';

export interface EngineOptions {
  store: SyncStore;
  transport: SyncTransport;
  deviceId: string;
  batchSize?: number;
  pullLimit?: number;
  /** Chu kỳ đồng bộ nền khi app đang mở (ms). */
  intervalMs?: number;
  now?: () => number;
  random?: () => number;
  onScopeReset?: () => void;
}

export function backoffMs(attempts: number, random: () => number = Math.random): number {
  const base = Math.min(5 * 60_000, 2000 * 2 ** Math.max(0, attempts - 1));
  return Math.round(base * (0.75 + random() * 0.5));
}

type Listener = (s: EngineState) => void;

export class SyncEngine {
  private state: EngineState = { reachable: false, syncing: false, lastSyncAt: null, lastError: null, pending: 0, failed: 0, conflict: 0, authRequired: false };
  private listeners = new Set<Listener>();
  private running: Promise<void> | null = null;
  private again = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private globalFailures = 0;
  private stopped = true;
  private detach: Array<() => void> = [];
  private readonly batchSize: number;
  private readonly pullLimit: number;
  private readonly now: () => number;
  private readonly random: () => number;

  constructor(private opts: EngineOptions) {
    this.batchSize = opts.batchSize ?? 50;
    this.pullLimit = opts.pullLimit ?? 500;
    this.now = opts.now ?? Date.now;
    this.random = opts.random ?? Math.random;
  }

  getState() {
    return this.state;
  }
  subscribe(fn: Listener) {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }
  private set(patch: Partial<EngineState>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l(this.state);
  }

  async refreshCounts() {
    const c = await this.opts.store.countUnsynced();
    this.set({ pending: c.pending, failed: c.failed, conflict: c.conflict });
  }

  /** Bắt đầu: phục hồi mục 'syncing' bị bỏ dở, gắn sự kiện, đồng bộ ngay. */
  async start() {
    if (!this.stopped) return;
    this.stopped = false;
    await this.opts.store.resetSyncing();
    await this.refreshCounts();
    if (typeof window !== 'undefined') {
      const on = (target: EventTarget, ev: string, fn: () => void) => {
        target.addEventListener(ev, fn);
        this.detach.push(() => target.removeEventListener(ev, fn));
      };
      on(window, 'online', () => void this.sync('online'));
      on(window, 'focus', () => void this.sync('focus'));
      on(window, 'offline', () => this.set({ reachable: false }));
      if (typeof document !== 'undefined') on(document, 'visibilitychange', () => document.visibilityState === 'visible' && void this.sync('visible'));
    }
    const interval = this.opts.intervalMs ?? 30_000;
    if (interval > 0) {
      this.timer = setInterval(() => {
        if (typeof document === 'undefined' || document.visibilityState === 'visible') void this.sync('interval');
      }, interval);
    }
    void this.sync('start');
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.detach.forEach((d) => d());
    this.detach = [];
  }

  /** Gọi sau mỗi lần ghi cục bộ: cập nhật bộ đếm và đồng bộ sau 400ms. */
  notifyLocalChange() {
    void this.refreshCounts();
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => void this.sync('local-change'), 400);
  }

  /** Cho phép đồng bộ lại sau khi đăng nhập lại. */
  clearAuthRequired() {
    this.set({ authRequired: false });
  }

  /** Đồng bộ một lượt (push rồi pull). Gọi chồng nhau sẽ gộp thành một lượt tiếp theo. */
  sync(_reason = 'manual'): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          await this.runOnce();
        } while (this.again && !this.stopped);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  private scheduleRetry() {
    if (this.stopped) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    const delay = backoffMs(++this.globalFailures, this.random);
    this.retryTimer = setTimeout(() => void this.sync('retry'), delay);
  }

  private async runOnce() {
    if (this.state.authRequired) return;
    this.set({ syncing: true });
    try {
      const ok = await this.opts.transport.ping().catch(() => false);
      if (!ok) {
        this.set({ reachable: false });
        this.scheduleRetry();
        return;
      }
      this.set({ reachable: true });
      await this.pushAll();
      await this.pullAll();
      this.globalFailures = 0;
      this.set({ lastSyncAt: this.now(), lastError: null });
    } catch (err) {
      if (err instanceof AuthError) {
        this.set({ authRequired: true, lastError: 'Phiên đăng nhập đã hết hạn — đăng nhập lại để đồng bộ' });
      } else {
        const network = err instanceof NetworkError;
        this.set({ reachable: network ? false : this.state.reachable, lastError: (err as Error).message });
        this.scheduleRetry();
      }
    } finally {
      await this.refreshCounts();
      this.set({ syncing: false });
    }
  }

  private async pushAll() {
    const { store, transport, deviceId } = this.opts;
    for (let guard = 0; guard < 1000; guard++) {
      const batch = await store.getReadyOutbox(this.batchSize, this.now());
      if (!batch.length) return;
      await store.markSyncing(batch);
      let res;
      try {
        res = await transport.push({
          deviceId,
          mutations: batch.map(({ mutationId, entity, op, entityId, baseVersion, payload, clientTs, force }) => ({ mutationId, entity, op, entityId, baseVersion, payload, clientTs, ...(force ? { force } : {}) })),
        });
      } catch (err) {
        // Không biết server đã nhận hay chưa -> quay về pending, retry với cùng mutationId (idempotent)
        await store.markRetry(batch, (err as Error).message, (a) => backoffMs(a, this.random));
        throw err;
      }
      const byId = new Map(res.results.map((r) => [r.mutationId, r]));
      let retryable = false;
      for (const item of batch) {
        const r = byId.get(item.mutationId);
        if (!r || r.status === 'error') {
          retryable = true;
          await store.markRetry([item], r?.message ?? 'Không có phản hồi cho mutation', (a) => backoffMs(a, this.random));
          continue;
        }
        await store.applyPushResult(item, r);
      }
      await this.refreshCounts();
      if (retryable) {
        this.scheduleRetry();
        return;
      }
    }
  }

  private async pullAll() {
    const { store, transport } = this.opts;
    for (let guard = 0; guard < 10000; guard++) {
      const cursor = await store.getCursor();
      const page = await transport.pull(cursor, this.pullLimit);
      const known = await store.getScopeKey();
      if (known !== page.scopeKey) {
        if (known !== null) {
          // Quyền/tổ thay đổi -> làm mới toàn bộ dữ liệu đã tải
          await store.resetPulledData();
          await store.setScopeKey(page.scopeKey);
          this.opts.onScopeReset?.();
          continue;
        }
        await store.setScopeKey(page.scopeKey);
      }
      await store.applyPull(page.changes, page.cursor);
      if (!page.hasMore) return;
    }
  }
}
