import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestApp } from './helpers';

let ctx: Awaited<ReturnType<typeof setupTestApp>>;
beforeAll(async () => {
  ctx = await setupTestApp('caosu_test_rl_' + process.pid, { LOGIN_RATE_LIMIT: '3' });
}, 120_000);
afterAll(async () => ctx?.teardown());

describe('giới hạn đăng nhập', () => {
  it('vượt số lần/phút -> 429 với thông báo tiếng Việt kèm số giây chờ', async () => {
    const attempt = () => ctx.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { username: 'to1', password: 'sai-mat-khau', deviceId: 'device-rate-limit' } });
    for (let i = 0; i < 3; i++) expect((await attempt()).statusCode).toBe(401);
    const res = await attempt();
    expect(res.statusCode).toBe(429);
    expect(res.json().message).toMatch(/thử lại sau \d+ giây/);
  });
});
