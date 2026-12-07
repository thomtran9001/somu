import { createPool, runMigrations } from '@cs/database';
import { seed } from '@cs/database/seed';
import { buildApp } from './app';
import { loadConfig } from './config';

const config = loadConfig();
const pool = createPool(config.DATABASE_URL, 20);

if (config.RUN_MIGRATIONS === '1') {
  await runMigrations(pool);
  console.log('✔ Migrations OK');
  if (config.SEED_ADMIN_PASSWORD) {
    await seed(config.DATABASE_URL, {
      adminPassword: config.SEED_ADMIN_PASSWORD,
      demoAccounts: config.SEED_DEMO_ACCOUNTS === '1',
      teamPassword: config.SEED_TEAM_PASSWORD,
      workers: config.SEED_WORKERS !== '0',
    });
  }
}

const app = await buildApp(config, pool);
await app.listen({ port: config.PORT, host: config.HOST });

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'Shutting down');
  await app.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
