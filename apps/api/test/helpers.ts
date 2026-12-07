import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createPool, runMigrations } from '@cs/database';
import { seed } from '@cs/database/seed';
import { computeWeightLine, type Mutation } from '@cs/shared';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';

export const ADMIN_URL = process.env.TEST_DATABASE_ADMIN_URL ?? 'postgres://caosu:caosu_dev_pw@127.0.0.1:55432/caosu';

/** Tạo database test mới tinh, migrate + seed (admin + tài khoản tổ + 62 nhân công). */
export async function setupTestApp(dbName = 'caosu_test_' + process.pid, env: Record<string, string> = {}) {
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  const url = ADMIN_URL.replace(/\/[^/]+$/, '/' + dbName);
  const pool = createPool(url, 10);
  await runMigrations(pool);
  await seed(url, { adminPassword: 'Admin@12345', demoAccounts: true, teamPassword: 'Team@12345', workers: true, log: () => {} });
  const config = loadConfig({ DATABASE_URL: url, JWT_SECRET: 'test-secret-0123456789-0123456789-abcdef', NODE_ENV: 'test', LOGIN_RATE_LIMIT: '1000', ...env } as NodeJS.ProcessEnv);
  const app = await buildApp(config, pool, { logger: false });
  await app.ready();
  const teardown = async () => {
    await app.close();
    await pool.end();
    const c = new pg.Client({ connectionString: ADMIN_URL });
    await c.connect();
    await c.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await c.end();
  };
  return { app, pool, url, teardown };
}

type App = Awaited<ReturnType<typeof setupTestApp>>['app'];

export async function login(app: App, username: string, password: string, deviceId = 'device-' + username) {
  const res = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { username, password, deviceId } });
  if (res.statusCode !== 200) throw new Error('login failed ' + res.body);
  const body = res.json();
  return { token: body.accessToken as string, refresh: body.refreshToken as string, user: body.user, deviceId, body };
}

export function mutation(entity: Mutation['entity'], payload: { id: string } & Record<string, unknown>, baseVersion = 0, extra: Partial<Mutation> = {}): Mutation {
  return { mutationId: randomUUID(), entity, op: 'upsert', entityId: payload.id, baseVersion, payload, clientTs: new Date().toISOString(), ...extra };
}

export async function push(app: App, session: { token: string; deviceId: string }, mutations: Mutation[]) {
  const res = await app.inject({ method: 'POST', url: '/v1/sync/push', headers: { authorization: 'Bearer ' + session.token }, payload: { deviceId: session.deviceId, mutations } });
  if (res.statusCode !== 200) throw new Error('push http ' + res.statusCode + ' ' + res.body);
  return res.json().results as Array<{ status: string; record?: any; message?: string; duplicate?: boolean; conflictKind?: string; conflictId?: string }>;
}

export async function pullAll(app: App, session: { token: string }, cursor = 0) {
  const changes: any[] = [];
  let scopeKey = '';
  for (;;) {
    const res = await app.inject({ method: 'GET', url: `/v1/sync/pull?cursor=${cursor}&limit=50`, headers: { authorization: 'Bearer ' + session.token } });
    const body = res.json();
    changes.push(...body.changes);
    cursor = Number(body.cursor);
    scopeKey = body.scopeKey;
    if (!body.hasMore) break;
  }
  return { changes, cursor, scopeKey };
}

export function slipLine(workerId: string, garden: 'A' | 'B' | 'C' | 'D', weights: number[]) {
  const w = computeWeightLine(weights);
  return { id: randomUUID(), workerId, garden, weights: w.weights, kl100: w.kl100, kl85: w.kl85, basketCount: w.basketCount, note: '' };
}

export function slipPayload(over: Record<string, unknown> & { lines: unknown[] }) {
  return {
    id: randomUUID(),
    slipDate: '2026-12-04',
    deliveryCode: '1-041226-001',
    teamCode: '1',
    vehicleCode: null as string | null,
    tripNo: 1,
    latexType: 'MDC',
    stimulant: true,
    pefc: true,
    note: '',
    ...over,
  };
}
