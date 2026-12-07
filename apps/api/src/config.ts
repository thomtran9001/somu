import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL là bắt buộc'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET phải dài ít nhất 32 ký tự'),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_DAYS: z.coerce.number().int().min(1).default(30),
  OFFLINE_SESSION_DAYS: z.coerce.number().int().min(1).max(60).default(7),
  CORS_ORIGINS: z.string().default(''),
  LOG_LEVEL: z.string().default('info'),
  RUN_MIGRATIONS: z.string().optional(),
  SEED_ADMIN_PASSWORD: z.string().optional(),
  SEED_DEMO_ACCOUNTS: z.string().optional(),
  SEED_TEAM_PASSWORD: z.string().optional(),
  SEED_WORKERS: z.string().optional(),
  /** Số request đăng nhập tối đa mỗi phút / IP. */
  LOGIN_RATE_LIMIT: z.coerce.number().int().default(10),
  /** Múi giờ nghiệp vụ để tính "hôm nay" (hạn sửa phiếu DRC). Campuchia = UTC+7. */
  APP_TIMEZONE: z.string().default('Asia/Phnom_Penh'),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error('Cấu hình không hợp lệ: ' + msg);
  }
  return parsed.data;
}
