import { eq } from 'drizzle-orm';
import { tables as t } from '@cs/database';
import { normalizeSettings, type AppSettings } from '@cs/shared';
import type { Db } from '../sync/records';

export const SETTINGS_KEY = 'operations';

/** Cấu hình số phiếu/ngày + khung giờ (mặc định giống mockup nếu Admin chưa lưu). */
export async function loadSettings(db: Db): Promise<AppSettings> {
  const [row] = await db.select().from(t.appSettings).where(eq(t.appSettings.key, SETTINGS_KEY));
  return normalizeSettings(row?.value as Partial<AppSettings> | undefined);
}

/** Ngày YYYY-MM-DD theo múi giờ nghiệp vụ. */
export function dateInTz(d: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
