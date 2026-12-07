import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import { sql } from 'drizzle-orm';
import Fastify, { type FastifyServerOptions } from 'fastify';
import type pg from 'pg';
import { createDb } from '@cs/database';
import type { Config } from './config';
import { registerErrorHandler } from './lib/errors';
import { authRoutes } from './routes/auth';
import { dataRoutes } from './routes/data';
import { syncRoutes } from './routes/sync';
import { userRoutes } from './routes/users';

export const API_VERSION = '1.0.0';

export async function buildApp(config: Config, pool: pg.Pool, opts: FastifyServerOptions = {}) {
  const app = Fastify({
    logger: opts.logger ?? {
      level: config.LOG_LEVEL,
      redact: ['req.headers.authorization', 'req.body.password', 'req.body.refreshToken', 'req.body.currentPassword', 'req.body.newPassword'],
    },
    trustProxy: true,
    bodyLimit: 1024 * 1024,
    genReqId: () => crypto.randomUUID(),
    ...opts,
  });
  const db = createDb(pool);

  const origins = config.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
  await app.register(cors, { origin: origins.length ? origins : false, credentials: false, maxAge: 86400 });
  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_req, ctx) => ({
      statusCode: 429,
      code: 'rate_limited',
      message: `Thao tác quá nhiều lần. Vui lòng thử lại sau ${Math.max(1, Math.ceil(ctx.ttl / 1000))} giây`,
    }),
  });
  await app.register(jwt, { secret: config.JWT_SECRET });
  registerErrorHandler(app);

  // Không cho trình duyệt/Service Worker cache dữ liệu API
  app.addHook('onSend', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
  });

  app.get('/v1/health', async () => {
    await db.execute(sql`SELECT 1`);
    return { ok: true, version: API_VERSION, time: new Date().toISOString() };
  });

  authRoutes(app, db, config);
  userRoutes(app, db);
  syncRoutes(app, db, config);
  dataRoutes(app, db);
  return app;
}
