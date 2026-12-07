/**
 * Bảo vệ bí mật lưu cục bộ (refresh token) bằng AES-GCM với khóa KHÔNG thể xuất (non-extractable)
 * lưu trong IndexedDB. Mã JS (kể cả XSS) không đọc được khóa thô; sao chép file DB sang máy khác không giải mã được.
 * Mật khẩu KHÔNG bao giờ được lưu trên thiết bị.
 */
import type { LocalDb } from '@cs/sync-engine';

const KEY = 'enc_key';

async function getKey(db: LocalDb): Promise<CryptoKey | null> {
  if (!globalThis.crypto?.subtle) return null; // không phải secure context
  let key = await db.getMeta<CryptoKey>(KEY);
  if (!key) {
    key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await db.setMeta(KEY, key);
  }
  return key;
}

export interface Sealed {
  iv?: number[];
  data: string | number[];
  plain?: boolean;
}

export async function seal(db: LocalDb, text: string): Promise<Sealed> {
  const key = await getKey(db);
  if (!key) return { data: text, plain: true };
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const buf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
  return { iv: [...iv], data: [...new Uint8Array(buf)] };
}

export async function unseal(db: LocalDb, s: Sealed | undefined | null): Promise<string | null> {
  if (!s) return null;
  if (s.plain) return s.data as string;
  const key = await getKey(db);
  if (!key || !s.iv) return null;
  try {
    const buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(s.iv) }, key, new Uint8Array(s.data as number[]));
    return new TextDecoder().decode(buf);
  } catch {
    return null;
  }
}
