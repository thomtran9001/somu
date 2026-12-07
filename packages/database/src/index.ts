import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema';

export * as schema from './schema';
export { schema as tables };
export type Database = NodePgDatabase<typeof schema>;

// numeric -> number (PostgreSQL trả numeric dạng chuỗi)
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
// date -> giữ chuỗi YYYY-MM-DD
pg.types.setTypeParser(1082, (v) => v);
// numeric[] -> number[]
const parseTextArray = pg.types.getTypeParser(1009 as number) as (v: string) => string[];
pg.types.setTypeParser(1231 as number, (v: string) => parseTextArray(v).map(Number));

export function createPool(url: string, max = 10) {
  return new pg.Pool({ connectionString: url, max });
}
export function createDb(pool: pg.Pool): Database {
  return drizzle(pool, { schema });
}
export { runMigrations } from './migrate-lib';
export { hashPassword, verifyPassword } from './password';
/** Khóa advisory dùng để tuần tự hóa việc cấp seq của sync_changes (xem OFFLINE_SYNC.md §PULL). */
export const SYNC_WRITE_LOCK = 4242001;
