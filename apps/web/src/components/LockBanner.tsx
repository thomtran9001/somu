/**
 * Khung giờ mở form báo công / chốt công (mockup V21, trang Cấu hình).
 * Ngoài khung giờ, tài khoản tổ không lưu được báo công / chốt công; Admin không bị giới hạn.
 * Kiểm tra theo giờ của thiết bị lúc bấm lưu (phiếu nhập offline vẫn đồng bộ được sau đó).
 */
import { useEffect, useState } from 'react';
import { isLockOpen, lockWindowsText } from '@cs/shared';
import { useAuth, useSettings } from '../lib/hooks';
import { useToast } from '../lib/toast';

function useMinuteTick() {
  const [, setN] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setN((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, []);
}

export function LockBanner() {
  useMinuteTick();
  const settings = useSettings();
  const { role } = useAuth();
  if (!settings.lock.enabled) return null;
  const open = isLockOpen(settings);
  const admin = role === 'admin';
  return (
    <div role="status" className={`mb-4 rounded-lg border-l-4 bg-white p-3 text-sm shadow-sm ${open || admin ? 'border-brand' : 'border-danger'}`}>
      🕒 Khung giờ báo công / chốt công: <b>{lockWindowsText(settings)}</b> · Hiện đang <b>{open ? 'MỞ' : 'KHÓA'}</b>
      {admin ? ' (Admin không bị giới hạn giờ)' : ''}
    </div>
  );
}

/** Trả hàm kiểm tra trước khi lưu; hiện thông báo của mockup khi đang khóa. */
export function useLockGuard() {
  const settings = useSettings();
  const { role } = useAuth();
  const toast = useToast();
  return (action: string) => {
    if (role === 'admin' || isLockOpen(settings)) return true;
    toast(`Quá giờ ${action}: hiện không được lưu phiếu. Chỉ lưu được trong khung giờ ${lockWindowsText(settings)}`, 'error');
    return false;
  };
}
