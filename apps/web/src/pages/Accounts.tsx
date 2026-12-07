import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createUserSchema, isTeamRole, passwordSchema, primaryRole, roleLabel, updateUserSchema, type UserRole } from '@cs/shared';
import { NetworkError } from '@cs/sync-engine';
import { Empty, errMsg, Field, Modal, PageHeader, useConfirm } from '../components/ui';
import { useAuth, useReference, useSyncState } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { http } from '../lib/services';
import { useToast } from '../lib/toast';

interface UserRow {
  id: string;
  username: string;
  teamCode: string | null;
  pcFrom: number | null;
  pcTo: number | null;
  active: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  roles: string[];
}
type Editing = { mode: 'create' } | { mode: 'edit'; user: UserRow } | { mode: 'reset'; user: UserRow };

/** Quản lý tài khoản: thao tác trực tiếp với máy chủ (cần mạng), không qua hàng đợi offline. */
export default function Accounts() {
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const auth = useAuth();
  const sync = useSyncState();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Editing | null>(null);
  const users = useQuery({ queryKey: ['users'], queryFn: () => http.request<{ items: UserRow[] }>('GET', '/v1/users').then((r) => r.items) });
  const del = useMutation({
    mutationFn: (id: string) => http.request<{ deactivated: boolean }>('DELETE', `/v1/users/${id}`),
    onSuccess: (r) => {
      toast(r.deactivated ? 'Tài khoản đã có dữ liệu nên được khóa thay vì xóa' : 'Đã xóa tài khoản');
      void qc.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });

  const offline = !sync.reachable || users.error instanceof NetworkError;
  return (
    <div>
      <PageHeader title="Quản lý tài khoản" actions={<button className="btn-primary" disabled={offline} onClick={() => setEditing({ mode: 'create' })}>+ Tạo tài khoản</button>} />
      {offline && <div className="mb-3 rounded-lg bg-[#fff4e5] p-3 text-sm text-[#7a4f00]">Chức năng quản lý tài khoản cần kết nối máy chủ.</div>}
      {users.error && !(users.error instanceof NetworkError) && <div className="mb-3 rounded-lg bg-[#fdecea] p-3 text-sm text-danger">{errMsg(users.error)}</div>}
      <div className="table-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>{t('Tên đăng nhập')}</th>
              <th>Vai trò</th>
              <th>{t('Tổ')}</th>
              <th>{t('Trạng thái')}</th>
              <th>Đăng nhập gần nhất</th>
              <th>{t('Thao tác')}</th>
            </tr>
          </thead>
          <tbody>
            {(users.data ?? []).map((u) => (
              <tr key={u.id}>
                <td className="font-bold">{u.username}</td>
                <td>{roleLabel(primaryRole(u), u.pcFrom, u.pcTo)}</td>
                <td>{u.teamCode ?? '—'}</td>
                <td>{u.active ? <span className="badge-done">Hoạt động</span> : <span className="badge-missing">Đã khóa</span>}</td>
                <td className="text-xs">{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString('vi-VN') : '—'}</td>
                <td className="whitespace-nowrap">
                  <button className="btn-soft btn-sm" disabled={offline} onClick={() => setEditing({ mode: 'edit', user: u })}>
                    {t('Sửa')}
                  </button>{' '}
                  <button className="btn-ghost btn-sm" disabled={offline} onClick={() => setEditing({ mode: 'reset', user: u })}>
                    Đặt lại mật khẩu
                  </button>{' '}
                  {u.id !== auth.user?.userId && (
                    <button
                      className="btn-danger btn-sm"
                      disabled={offline || del.isPending}
                      onClick={async () => {
                        if (await confirm({ message: `Xóa tài khoản ${u.username}? (Tài khoản đã ghi dữ liệu sẽ được khóa thay vì xóa.)`, danger: true, confirmText: t('Xóa') })) del.mutate(u.id);
                      }}
                    >
                      {t('Xóa')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {users.isLoading && <Empty>Đang tải…</Empty>}
        {users.data && !users.data.length && <Empty />}
      </div>
      {editing && <UserModal editing={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function UserModal({ editing, onClose }: { editing: Editing; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const ref = useReference();
  const qc = useQueryClient();
  const user = editing.mode === 'create' ? null : editing.user;
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const initialRole = user ? primaryRole(user) : 'team';
  const [role, setRole] = useState<UserRole>(initialRole === 'other' ? 'team' : initialRole);
  const [pcFrom, setPcFrom] = useState<string>(user ? String(user.pcFrom ?? '') : '1');
  const [pcTo, setPcTo] = useState<string>(user ? String(user.pcTo ?? '') : '30');
  const teamRole = isTeamRole(role);
  const [teamCode, setTeamCode] = useState<string>(user?.teamCode ?? ref.teams[0]?.code ?? '');
  const [active, setActive] = useState(user?.active ?? true);
  const [err, setErr] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: async () => {
      const fields = { role, teamCode: teamRole ? teamCode : null, pcFrom: teamRole ? pcFrom : null, pcTo: teamRole ? pcTo : null };
      if (editing.mode !== 'edit') {
        const p = editing.mode === 'create' ? createUserSchema.safeParse({ username, password, ...fields }) : passwordSchema.safeParse(password);
        if (!p.success) throw new Error(p.error.issues[0]?.message);
        if (password !== confirmPw) throw new Error('Mật khẩu nhập lại không khớp');
      }
      if (editing.mode === 'reset') return http.request('POST', `/v1/users/${editing.user.id}/reset-password`, { password });
      if (editing.mode === 'create') {
        const p = createUserSchema.parse({ username, password, ...fields });
        return http.request('POST', '/v1/users', p);
      }
      const p = updateUserSchema.safeParse({ ...fields, active });
      if (!p.success) throw new Error(p.error.issues[0]?.message);
      return http.request('PATCH', `/v1/users/${editing.user.id}`, p.data);
    },
    onSuccess: () => {
      toast(editing.mode === 'reset' ? 'Đã đặt lại mật khẩu (các phiên của tài khoản bị đăng xuất)' : 'Đã lưu tài khoản');
      void qc.invalidateQueries({ queryKey: ['users'] });
      onClose();
    },
    onError: (e) => setErr(errMsg(e)),
  });
  const title = editing.mode === 'create' ? 'Tạo tài khoản' : editing.mode === 'reset' ? `Đặt lại mật khẩu · ${user!.username}` : `Sửa tài khoản · ${user!.username}`;
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>{t('Hủy')}</button>
          <button className="btn-primary" disabled={m.isPending} onClick={() => { setErr(null); m.mutate(); }}>{t('Lưu')}</button>
        </>
      }
    >
      <div className="space-y-3">
        {editing.mode === 'create' && (
          <Field label={t('Tên đăng nhập')}>
            <input className="input" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} />
          </Field>
        )}
        {editing.mode !== 'reset' && (
          <>
            <Field label="Vai trò">
              <select
                className="select"
                value={role}
                onChange={(e) => {
                  const r = e.target.value as UserRole;
                  setRole(r);
                  if (editing.mode === 'create') {
                    if (r === 'team') (setPcFrom('1'), setPcTo('30'));
                    if (r === 'group') (setPcFrom('31'), setPcTo(''));
                  }
                }}
              >
                <option value="team">Tổ trưởng (báo công, chốt công, sản lượng của tổ)</option>
                <option value="group">Nhóm trưởng (chỉ nhập sản lượng của tổ)</option>
                <option value="station">Phòng KHĐT · DRC (phiếu đo DRC)</option>
                <option value="admin">Admin (tất cả các tổ)</option>
              </select>
            </Field>
            {teamRole && (
              <>
                <Field label="Tổ được gán">
                  <select className="select" value={teamCode} onChange={(e) => setTeamCode(e.target.value)}>
                    {ref.teams.map((x) => <option key={x.code} value={x.code}>{t('Tổ')} {x.code}</option>)}
                  </select>
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Nhập sản lượng từ PC">
                    <input className="input" inputMode="numeric" value={pcFrom} onChange={(e) => setPcFrom(e.target.value.replace(/\D/g, ''))} />
                  </Field>
                  <Field label="Đến PC (trống = không giới hạn)">
                    <input className="input" inputMode="numeric" value={pcTo} onChange={(e) => setPcTo(e.target.value.replace(/\D/g, ''))} />
                  </Field>
                </div>
                <p className="text-xs text-muted">Tổ {teamCode} · {roleLabel(role, Number(pcFrom) || null, Number(pcTo) || null)}</p>
              </>
            )}
          </>
        )}
        {editing.mode === 'edit' && (
          <label className="flex items-center gap-2 text-sm font-bold">
            <input type="checkbox" className="h-5 w-5 accent-brand" checked={active} onChange={(e) => setActive(e.target.checked)} /> Đang hoạt động
          </label>
        )}
        {editing.mode !== 'edit' && (
          <>
            <Field label={`${t('Mật khẩu')} (tối thiểu 8 ký tự)`}>
              <input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <Field label="Nhập lại mật khẩu">
              <input className="input" type="password" autoComplete="new-password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} />
            </Field>
          </>
        )}
        {editing.mode === 'edit' && <p className="text-xs text-muted">Đổi vai trò/tổ/khóa tài khoản: các thiết bị của tài khoản phải xác thực lại và áp dụng quyền mới khi kết nối.</p>}
        {err && <div className="rounded-lg bg-[#fdecea] p-3 text-sm font-semibold text-danger">{err}</div>}
      </div>
    </Modal>
  );
}
