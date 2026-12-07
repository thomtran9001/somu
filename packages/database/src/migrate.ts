import { createPool, runMigrations } from './index';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL chưa được cấu hình');
const pool = createPool(url, 2);
await runMigrations(pool);
console.log('✔ Đã chạy migrations');
await pool.end();
