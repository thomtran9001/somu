import { request, type FullConfig } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Trước khi chạy e2e: tắt khóa giờ báo công / chốt công (tài khoản tổ có thể chạy test vào bất kỳ giờ nào)
 * và đặt số phiếu/ngày về mặc định 1. Cấu hình cũ được lưu lại để teardown khôi phục.
 */
// Ngoài outputDir (Playwright xóa outputDir khi bắt đầu chạy)
export const SAVED = path.join(os.tmpdir(), 'caosu-e2e-settings-before.json');
const ADMIN_PASS = process.env.E2E_ADMIN_PASS ?? 'Admin@12345';

export async function adminRequest(baseURL: string) {
  const ctx = await request.newContext({ baseURL });
  let res = await ctx.post('/v1/auth/login', { data: { username: 'admin', password: ADMIN_PASS, deviceId: 'e2e-setup-device' } });
  for (let i = 0; i < 4 && res.status() === 429; i++) {
    const secs = Number(((await res.json()).message as string).match(/(\d+) giây/)?.[1] ?? 10);
    await new Promise((r) => setTimeout(r, (secs + 1) * 1000));
    res = await ctx.post('/v1/auth/login', { data: { username: 'admin', password: ADMIN_PASS, deviceId: 'e2e-setup-device' } });
  }
  if (!res.ok()) throw new Error(`Admin login: ${res.status()} ${await res.text()}`);
  const token = (await res.json()).accessToken as string;
  const headers = { authorization: `Bearer ${token}` };
  return { ctx, headers };
}

export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0].use.baseURL!;
  const { ctx, headers } = await adminRequest(baseURL);
  const before = await (await ctx.get('/v1/settings', { headers })).json();
  fs.mkdirSync(path.dirname(SAVED), { recursive: true });
  fs.writeFileSync(SAVED, JSON.stringify(before));
  const res = await ctx.put('/v1/settings', {
    headers,
    data: { quota: { default: { report: 1, main: 1, increase: 1, return: 1 }, teams: {} }, lock: { enabled: false, windows: before.lock?.windows ?? [] } },
  });
  if (!res.ok()) throw new Error(`PUT /v1/settings: ${res.status()} ${await res.text()}`);
  await ctx.dispose();
}
