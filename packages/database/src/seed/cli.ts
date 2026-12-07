/**
 * Chạy seed từ dòng lệnh (npm run seed -w @cs/database).
 * Tách riêng khỏi seed.ts: khi API được đóng gói thành 1 file, mọi module dùng chung import.meta.url,
 * nên kiểm tra "isMain" trong seed.ts sẽ luôn đúng và seed chạy trước migrations.
 */
import { seed } from './seed';

const url = process.env.DATABASE_URL;
const adminPassword = process.env.SEED_ADMIN_PASSWORD;
if (!url) throw new Error('DATABASE_URL chưa được cấu hình');
if (!adminPassword || adminPassword.length < 8) throw new Error('SEED_ADMIN_PASSWORD (tối thiểu 8 ký tự) là bắt buộc');
await seed(url, {
  adminPassword,
  demoAccounts: process.env.SEED_DEMO_ACCOUNTS === '1',
  teamPassword: process.env.SEED_TEAM_PASSWORD,
  workers: process.env.SEED_WORKERS !== '0',
});
