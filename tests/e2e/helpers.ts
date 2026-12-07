import { expect, request, type APIRequestContext, type Page } from '@playwright/test';

export const TEAM_USER = process.env.E2E_TEAM_USER ?? 'to1';
export const TEAM_PASS = process.env.E2E_TEAM_PASS ?? 'Team@12345';

export async function uiLogin(page: Page, username = TEAM_USER, password = TEAM_PASS) {
  await page.goto('/');
  await page.getByLabel('Tên đăng nhập').fill(username);
  await page.getByLabel('Mật khẩu').fill(password);
  const main = page.getByRole('link', { name: 'Tài khoản của tôi' }).or(page.getByRole('button', { name: 'Menu' }));
  const limited = page.getByText(/thử lại sau (\d+) giây/);
  // Máy chủ giới hạn số lần đăng nhập/phút/IP: bị chặn thì chờ đúng thời gian máy chủ báo rồi thử lại
  for (let attempt = 0; attempt < 4; attempt++) {
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await expect(main.or(limited)).toBeVisible();
    if (await main.isVisible()) return;
    const secs = Number((await limited.innerText()).match(/(\d+) giây/)?.[1] ?? 10);
    await page.waitForTimeout((secs + 1) * 1000);
  }
  await expect(main).toBeVisible();
}

/** Số mutation còn trong hàng đợi đồng bộ (đọc trực tiếp IndexedDB của app). */
export function outboxCount(page: Page) {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const r = indexedDB.open('caosu-local');
        r.onerror = () => reject(r.error);
        r.onsuccess = () => {
          const db = r.result;
          const c = db.transaction('outbox').objectStore('outbox').count();
          c.onsuccess = () => {
            resolve(c.result);
            db.close();
          };
        };
      }),
  );
}

/** Chờ hàng đợi rỗng (không chỉ nhìn chỉ báo, vì có debounce 400ms trước khi gửi). */
export async function waitSynced(page: Page) {
  await expect.poll(() => outboxCount(page), { timeout: 30_000 }).toBe(0);
  await expect(page.getByRole('button', { name: /Đã đồng bộ/ })).toBeVisible({ timeout: 30_000 });
}

/** Chờ Service Worker cài xong và điều khiển trang (để mở lại app khi offline). */
export async function ensureServiceWorker(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

let api: { ctx: APIRequestContext; token: string } | null = null;
/** Client API riêng (như một thiết bị khác) để kiểm tra dữ liệu thật trên server. */
export async function serverApi(baseURL: string) {
  if (api) return api;
  const ctx = await request.newContext({ baseURL });
  let res = await ctx.post('/v1/auth/login', { data: { username: TEAM_USER, password: TEAM_PASS, deviceId: 'e2e-verify-device' } });
  for (let i = 0; i < 4 && res.status() === 429; i++) {
    const secs = Number(((await res.json()).message as string).match(/(\d+) giây/)?.[1] ?? 10);
    await new Promise((r) => setTimeout(r, (secs + 1) * 1000));
    res = await ctx.post('/v1/auth/login', { data: { username: TEAM_USER, password: TEAM_PASS, deviceId: 'e2e-verify-device' } });
  }
  expect(res.ok(), await res.text()).toBeTruthy();
  api = { ctx, token: (await res.json()).accessToken };
  return api;
}
export async function apiGet<T>(baseURL: string, path: string): Promise<T> {
  const { ctx, token } = await serverApi(baseURL);
  const res = await ctx.get(path, { headers: { authorization: `Bearer ${token}` } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return res.json() as Promise<T>;
}

export function randomPastDate() {
  const y = 2000 + Math.floor(Math.random() * 20);
  const m = 1 + Math.floor(Math.random() * 12);
  const d = 1 + Math.floor(Math.random() * 28);
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function todayISO() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
