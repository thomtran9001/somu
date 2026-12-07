import type { PullResponse, PushRequest, PushResponse } from '@cs/shared';
import { AuthError, NetworkError, ServerError, type SyncTransport } from './types';

export interface AuthProvider {
  getAccessToken(): string | null;
  /** Dùng refresh token để lấy access token mới. false nếu phiên đã bị thu hồi/hết hạn. */
  refresh(): Promise<boolean>;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
  }
}

export interface HttpClientOptions {
  baseUrl: () => string;
  auth?: AuthProvider;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/** HTTP client dùng chung: timeout, phân loại lỗi, tự refresh token một lần khi 401. */
export class HttpClient {
  constructor(private o: HttpClientOptions) {}

  async request<T>(method: string, path: string, body?: unknown, opts: { auth?: boolean; timeoutMs?: number; retried?: boolean } = {}): Promise<T> {
    const useAuth = opts.auth !== false;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? this.o.timeoutMs ?? 20_000);
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const token = useAuth ? this.o.auth?.getAccessToken() : null;
    if (token) headers.Authorization = 'Bearer ' + token;
    let res: Response;
    try {
      res = await (this.o.fetchImpl ?? fetch)(this.o.baseUrl().replace(/\/$/, '') + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
        cache: 'no-store',
      });
    } catch (err) {
      throw new NetworkError((err as Error).name === 'AbortError' ? 'Hết thời gian chờ máy chủ' : 'Không kết nối được máy chủ');
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 401 && useAuth && this.o.auth && !opts.retried) {
      const ok = await this.o.auth.refresh().catch((e) => {
        if (e instanceof NetworkError) throw e;
        return false;
      });
      if (!ok) throw new AuthError('Phiên đăng nhập đã hết hạn');
      return this.request<T>(method, path, body, { ...opts, retried: true });
    }
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (res.status === 401) throw new AuthError((data as { message?: string })?.message ?? 'Phiên đăng nhập đã hết hạn');
    if (res.status >= 500 || res.status === 429) throw new ServerError((data as { message?: string })?.message ?? `Máy chủ lỗi (${res.status})`);
    if (!res.ok) throw new HttpError(res.status, (data as { message?: string })?.message ?? `Lỗi ${res.status}`, data);
    return data as T;
  }
}

export class HttpTransport implements SyncTransport {
  constructor(
    private http: HttpClient,
    private deviceId: string,
  ) {}
  async ping() {
    try {
      await this.http.request('GET', '/v1/health', undefined, { auth: false, timeoutMs: 6000 });
      return true;
    } catch {
      return false;
    }
  }
  push(req: PushRequest) {
    return this.http.request<PushResponse>('POST', '/v1/sync/push', req, { timeoutMs: 60_000 });
  }
  pull(cursor: string, limit: number) {
    return this.http.request<PullResponse>('GET', `/v1/sync/pull?cursor=${encodeURIComponent(cursor)}&limit=${limit}&deviceId=${encodeURIComponent(this.deviceId)}`, undefined, { timeoutMs: 60_000 });
  }
}
