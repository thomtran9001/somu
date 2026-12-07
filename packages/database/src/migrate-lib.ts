import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { drizzle } from 'drizzle-orm/node-postgres';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';

/** Thư mục migrations: biến MIGRATIONS_DIR (bản build) hoặc packages/database/migrations. */
export function migrationsFolder() {
  if (process.env.MIGRATIONS_DIR) return process.env.MIGRATIONS_DIR;
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, '../migrations');
}

export async function runMigrations(pool: pg.Pool) {
  await migrate(drizzle(pool), { migrationsFolder: migrationsFolder() });
}
