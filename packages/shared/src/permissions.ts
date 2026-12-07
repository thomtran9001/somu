/** Phân quyền theo chức năng (RBAC) + phạm vi dữ liệu theo tổ. */

export const PERMISSIONS = {
  'workers.read': 'Xem danh mục số phần cây',
  'workers.manage': 'Thêm/sửa/xóa/import danh mục số phần cây',
  'work_reports.write': 'Nhập/sửa báo công',
  'work_reports.delete': 'Xóa báo công',
  'attendance.write': 'Chốt công',
  'latex.write': 'Nhập/sửa sổ mủ',
  'latex.delete': 'Xóa sổ mủ',
  'delivery.generate': 'Tạo phiếu ghép xe phát sinh',
  'delivery.delete': 'Xóa phiếu phát sinh',
  'reports.read': 'Xem báo cáo',
  'users.manage': 'Quản lý tài khoản',
  'settings.manage': 'Cấu hình số phiếu/ngày và khung giờ',
  'drc.read': 'Xem phiếu đo DRC',
  'drc.write': 'Nhập/sửa phiếu đo DRC',
  'conflicts.resolve': 'Giải quyết xung đột đồng bộ',
  'scope.all_teams': 'Xem/ghi dữ liệu mọi tổ',
} as const;
export type Permission = keyof typeof PERMISSIONS;

const PRODUCTION: Permission[] = ['workers.read', 'latex.write', 'latex.delete', 'delivery.generate', 'delivery.delete', 'reports.read', 'conflicts.resolve'];
export const ROLES = {
  admin: { name: 'Admin', permissions: Object.keys(PERMISSIONS) as Permission[] },
  /** Tổ trưởng: báo công, chốt công, sản lượng */
  team: { name: 'Tổ trưởng', permissions: [...PRODUCTION, 'work_reports.write', 'work_reports.delete', 'attendance.write'] as Permission[] },
  /** Nhóm trưởng: chỉ nhập sản lượng (mockup V21) */
  group: { name: 'Nhóm trưởng', permissions: PRODUCTION },
  /** Phòng KHĐT: phiếu đo DRC; đọc phiếu giao nhận của mọi tổ để chọn ID phiếu */
  station: { name: 'Phòng KHĐT · DRC', permissions: ['drc.read', 'drc.write', 'conflicts.resolve', 'scope.all_teams'] as Permission[] },
} as const;
export type RoleCode = keyof typeof ROLES;

export interface UserScope {
  userId: string;
  username: string;
  roles: string[];
  permissions: Permission[];
  teamCode: string | null;
  /** Phạm vi số phần cây được nhập sản lượng (tài khoản tổ); null = không giới hạn. */
  pcFrom?: number | null;
  pcTo?: number | null;
}

/** Vai trò dùng cho các quy tắc riêng theo vai trò (hạn sửa DRC, khóa giờ). */
export function primaryRole(scope: Pick<UserScope, 'roles'>): 'admin' | 'team' | 'group' | 'station' | 'other' {
  for (const r of ['admin', 'station', 'team', 'group'] as const) if (scope.roles.includes(r)) return r;
  return 'other';
}
export function roleLabel(role: string, pcFrom?: number | null, pcTo?: number | null): string {
  const range = pcFrom || pcTo ? ` · PC ${pcFrom || 1}${pcTo ? '–' + pcTo : ' trở đi'}` : role === 'team' || role === 'group' ? ' · tất cả PC' : '';
  return (role in ROLES ? ROLES[role as RoleCode].name : role) + range;
}

export function can(scope: Pick<UserScope, 'permissions'> | null | undefined, p: Permission): boolean {
  return !!scope && scope.permissions.includes(p);
}

/** Danh sách tổ người dùng được phép; null = tất cả. */
export function allowedTeams(scope: UserScope): string[] | null {
  if (can(scope, 'scope.all_teams')) return null;
  return scope.teamCode ? [scope.teamCode] : [];
}

export function inScope(scope: UserScope, teamCode: string | null | undefined): boolean {
  const teams = allowedTeams(scope);
  if (teams === null) return true;
  return teamCode != null && teams.includes(teamCode);
}

/** Khóa phạm vi: đổi khi vai trò/quyền/tổ thay đổi -> client phải làm mới dữ liệu cục bộ. */
export function scopeKey(scope: UserScope): string {
  return [scope.userId, scope.teamCode ?? '*', [...scope.permissions].sort().join(',')].join('|');
}
