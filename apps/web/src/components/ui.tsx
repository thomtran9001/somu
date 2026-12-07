import { createContext, isValidElement, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { CONDITIONS, GARDENS, type Garden } from '@cs/shared';
import type { SyncStatus } from '@cs/shared';
import { useT } from '../lib/i18n';

export const GARDEN_BG: Record<Garden, string> = { A: 'bg-ga', B: 'bg-gb', C: 'bg-gc', D: 'bg-gd' };

// ------------------------------------------------------------------ Modal
export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    ref.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        className={`flex max-h-[94dvh] w-full flex-col rounded-t-2xl bg-white shadow-xl outline-none sm:rounded-2xl ${wide ? 'sm:max-w-5xl' : 'sm:max-w-lg'}`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <h2 className="text-base font-extrabold text-brand-dark">{title}</h2>
          <button className="btn-ghost btn-sm" onClick={onClose} aria-label="Đóng">
            ✕
          </button>
        </div>
        <div className="overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-4 py-3 pb-[max(.75rem,env(safe-area-inset-bottom))] sm:px-5">{footer}</div>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Confirm (promise)
interface ConfirmOpts {
  title?: string;
  message: ReactNode;
  confirmText?: string;
  danger?: boolean;
}
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setState({ ...o, resolve })), []);
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <Modal
        open={!!state}
        onClose={() => close(false)}
        title={state?.title ?? 'Xác nhận'}
        footer={
          <>
            <button className="btn-ghost" onClick={() => close(false)}>
              Hủy
            </button>
            <button className={state?.danger ? 'btn bg-danger text-white' : 'btn-primary'} onClick={() => close(true)} autoFocus>
              {state?.confirmText ?? 'Đồng ý'}
            </button>
          </>
        }
      >
        <div className="text-sm leading-relaxed">{state?.message}</div>
      </Modal>
    </ConfirmCtx.Provider>
  );
}
export const useConfirm = () => useContext(ConfirmCtx);

// ------------------------------------------------------------------ Page header
export function PageHeader({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  const t = useT();
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-extrabold text-brand-dark sm:text-2xl">{t(title)}</h1>
        {sub && <div className="mt-0.5 text-sm text-muted">{sub}</div>}
      </div>
      {actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/**
 * Nhãn + ô nhập. Chỉ bọc bằng <label> khi con là input/select/textarea (hoặc asLabel);
 * nhóm nút (chọn vườn, chế độ...) dùng role="group" để bấm vào nhãn không kích hoạt nút đầu tiên.
 */
export function Field({ label, error, children, className = '', asLabel }: { label: ReactNode; error?: string | null; children: ReactNode; className?: string; asLabel?: boolean }) {
  const id = useId();
  const native = isValidElement(children) && typeof children.type === 'string' && ['input', 'select', 'textarea'].includes(children.type);
  const err = error && <span className="mt-1 block text-xs font-semibold text-danger">{error}</span>;
  if (native || asLabel)
    return (
      <label className={`block ${className}`}>
        <span className="label">{label}</span>
        {children}
        {err}
      </label>
    );
  return (
    <div className={`block ${className}`} role="group" aria-labelledby={id}>
      <span className="label" id={id}>
        {label}
      </span>
      {children}
      {err}
    </div>
  );
}

// ------------------------------------------------------------------ Garden pickers
/** Chọn 1 vườn A–D (có thể cho phép bỏ chọn). */
export function GardenPicker({ value, onChange, allowEmpty, disabled, label }: { value: Garden | null; onChange: (g: Garden | null) => void; allowEmpty?: boolean; disabled?: boolean; label?: string }) {
  return (
    <div className="flex gap-1.5" role="radiogroup" aria-label={label}>
      {GARDENS.map((g) => {
        const on = value === g;
        return (
          <button
            key={g}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(on ? (allowEmpty ? null : g) : g)}
            className={`h-11 w-11 rounded-lg border text-sm font-extrabold transition disabled:opacity-50 ${on ? `${GARDEN_BG[g]} border-transparent text-white` : 'border-line bg-white text-ink hover:bg-gray-50'}`}
          >
            {g}
          </button>
        );
      })}
    </div>
  );
}

export function GardenTag({ g }: { g: Garden | string | null | undefined }) {
  if (!g) return <span className="text-muted">—</span>;
  return <span className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1 text-xs font-extrabold text-white ${GARDEN_BG[g as Garden] ?? 'bg-gray-400'}`}>{g}</span>;
}

export function ConditionPicker({ value, onChange }: { value: string | null; onChange: (v: (typeof CONDITIONS)[number] | null) => void }) {
  const t = useT();
  return (
    <div className="flex flex-wrap gap-1.5">
      {CONDITIONS.map((c) => (
        <button key={c} type="button" onClick={() => onChange(value === c ? null : c)} className={`btn-sm btn ${value === c ? 'bg-brand text-white' : 'border border-line bg-white'}`} aria-pressed={value === c}>
          {t(c)}
        </button>
      ))}
    </div>
  );
}

export function YesNo({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const t = useT();
  return (
    <div className="flex gap-1.5">
      {[true, false].map((v) => (
        <button key={String(v)} type="button" onClick={() => onChange(v)} aria-pressed={value === v} className={`btn btn-sm min-w-16 ${value === v ? 'bg-brand text-white' : 'border border-line bg-white'}`}>
          {t(v ? 'Có' : 'Không')}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Sync status badge
const STATUS_LABEL: Record<SyncStatus, [string, string]> = {
  synced: ['Đã đồng bộ', 'badge-done'],
  pending: ['Chờ đồng bộ', 'badge-wait'],
  local_only: ['Chỉ trên máy', 'badge-wait'],
  syncing: ['Đang gửi', 'badge-partial'],
  failed: ['Lỗi đồng bộ', 'badge-missing'],
  conflict: ['Xung đột', 'badge-missing'],
};
export function SyncBadge({ status, error }: { status: SyncStatus | undefined; error?: string | null }) {
  if (!status || status === 'synced') return null;
  const [label, cls] = STATUS_LABEL[status];
  return (
    <span className={cls} title={error ?? undefined}>
      {label}
    </span>
  );
}

export function Empty({ children = 'Chưa có dữ liệu' }: { children?: ReactNode }) {
  const t = useT();
  return <div className="empty">{typeof children === 'string' ? t(children) : children}</div>;
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="card !p-4">
      <div className="text-xs font-bold text-muted">{label}</div>
      <div className="mt-1 text-2xl font-extrabold text-brand-dark">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted">{sub}</div>}
    </div>
  );
}

/** Thông báo lỗi chung từ exception. */
export function errMsg(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}
