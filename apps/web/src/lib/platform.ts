import { Capacitor } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();
export const platform = Capacitor.getPlatform(); // 'web' | 'android' | 'ios'

const SERVER_KEY = 'cs_server_url';

/**
 * Địa chỉ API.
 * - Web/PWA: cùng origin (Nginx reverse proxy /v1) -> ''.
 * - Android/iOS (Capacitor): VITE_API_URL lúc build, hoặc địa chỉ người dùng nhập ở màn hình đăng nhập.
 */
export function apiBase(): string {
  const saved = localStorage.getItem(SERVER_KEY);
  if (saved) return saved;
  return (import.meta.env.VITE_API_URL as string | undefined) ?? '';
}
export function setApiBase(url: string) {
  const v = url.trim().replace(/\/+$/, '');
  if (v) localStorage.setItem(SERVER_KEY, v);
  else localStorage.removeItem(SERVER_KEY);
}

/** Mã thiết bị ổn định (cấu hình nhỏ, không nhạy cảm -> localStorage). */
export function deviceId(): string {
  let id = localStorage.getItem('cs_device_id');
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('cs_device_id', id);
  }
  return id;
}

export function deviceName(): string {
  return `${platform} · ${navigator.userAgent.slice(0, 120)}`;
}

/** Xin trình duyệt lưu trữ bền vững (không tự xóa IndexedDB khi thiếu dung lượng). */
export async function requestPersistentStorage() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    /* bỏ qua */
  }
}
