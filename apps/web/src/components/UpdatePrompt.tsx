import { useEffect, useState } from 'react';
import { isNative } from '../lib/platform';

/**
 * Service worker dùng registerType 'prompt': có bản mới thì hỏi người dùng, không tự tải lại
 * giữa lúc đang nhập liệu.
 */
export function UpdatePrompt() {
  const [update, setUpdate] = useState<null | ((reload?: boolean) => Promise<void>)>(null);
  useEffect(() => {
    if (isNative || !('serviceWorker' in navigator) || import.meta.env.DEV) return;
    let cancelled = false;
    void import('virtual:pwa-register').then(({ registerSW }) => {
      if (cancelled) return;
      const updateSW = registerSW({
        onNeedRefresh: () => setUpdate(() => updateSW),
        onRegisteredSW: (_url, reg) => {
          if (reg) setInterval(() => void reg.update().catch(() => {}), 60 * 60 * 1000);
        },
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);
  if (!update) return null;
  return (
    <div className="no-print fixed inset-x-3 bottom-20 z-[90] mx-auto flex max-w-md items-center gap-3 rounded-xl bg-brand-dark p-3 text-sm text-white shadow-lg lg:bottom-6">
      <span className="flex-1">Đã có phiên bản mới của ứng dụng.</span>
      <button className="btn-sm btn bg-white text-brand-dark" onClick={() => void update(true)}>
        Cập nhật
      </button>
      <button className="btn-sm btn text-white" onClick={() => setUpdate(null)}>
        Để sau
      </button>
    </div>
  );
}
