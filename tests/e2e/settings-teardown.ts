import type { FullConfig } from '@playwright/test';
import fs from 'node:fs';
import { adminRequest, SAVED } from './settings-setup';

/** Khôi phục cấu hình đã lưu trước khi chạy e2e. */
export default async function globalTeardown(config: FullConfig) {
  if (!fs.existsSync(SAVED)) return;
  const { ctx, headers } = await adminRequest(config.projects[0].use.baseURL!);
  const res = await ctx.put('/v1/settings', { headers, data: JSON.parse(fs.readFileSync(SAVED, 'utf8')) });
  if (!res.ok()) throw new Error(`Khôi phục cấu hình: ${res.status()} ${await res.text()}`);
  fs.rmSync(SAVED);
  await ctx.dispose();
}
