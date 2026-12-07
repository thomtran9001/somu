/** Hằng số nghiệp vụ lấy từ mockup (docs/MOCKUP_ANALYSIS.md). */

export const GARDENS = ['A', 'B', 'C', 'D'] as const;
export type Garden = (typeof GARDENS)[number];

export const LATEX_TYPES = ['MDC', 'MD'] as const;
export type LatexType = (typeof LATEX_TYPES)[number];
export const LATEX_TYPE_LABEL: Record<LatexType, string> = { MDC: 'Mủ đông chén', MD: 'Mủ dây' };

/** Loại công trong Chốt công. C = Lát cạo chính, B = Lát cạo bù, T = Lát cạo trả (BC chấm công tháng). Nhãn theo mockup V21. */
export const WORK_TYPES = ['main', 'increase', 'return'] as const;
export type WorkType = (typeof WORK_TYPES)[number];
export const WORK_TYPE_LABEL: Record<WorkType, string> = { main: 'Lát cạo chính', increase: 'Lát cạo bù', return: 'Lát cạo trả' };

/** Loại phiếu có giới hạn số phiếu/tổ/ngày (trang Cấu hình). */
export const QUOTA_KINDS = ['report', 'main', 'increase', 'return'] as const;
export type QuotaKind = (typeof QUOTA_KINDS)[number];
export const QUOTA_KIND_LABEL: Record<QuotaKind, string> = { report: 'Báo công', ...WORK_TYPE_LABEL };

/** Phiếu đo DRC */
export const DRC_LOCATIONS = ['Vườn cây', 'Trạm cân'] as const;
export type DrcLocation = (typeof DRC_LOCATIONS)[number];
export const DRC_METHODS = ['Test nhanh', 'Sấy mẫu'] as const;
export type DrcMethod = (typeof DRC_METHODS)[number];
/** Chế độ cạo gợi ý trong form phần cây. */
export const TAPPING_REGIME_SUGGESTIONS = ['D2', 'D3', 'D4', 'D5', 'S/2 d3', 'S/2 d4'];
export const WORK_TYPE_SHORT: Record<WorkType, string> = { main: 'C', increase: 'B', return: 'T' };

/** Chế độ (CĐ) dùng ở Báo công và Chốt công. */
export const CONDITIONS = ['Mưa bão', 'Ngày lễ', 'Chủ nhật'] as const;
export type Condition = (typeof CONDITIONS)[number];

export const COMPANIES = [
  { code: 'TN', name: 'Công ty Tây Ninh Siêm Riệp' },
  { code: 'BR', name: 'Công ty Best Royal' },
] as const;
export type CompanyCode = (typeof COMPANIES)[number]['code'];

/** Danh sách tổ mặc định (seed). Danh mục thật lưu trong bảng teams. */
export const DEFAULT_TEAMS = [
  ...Array.from({ length: 10 }, (_, i) => String(i + 1)),
  ...Array.from({ length: 6 }, (_, i) => 'BR' + (i + 1)),
];

/** Danh sách mã xe mặc định (seed). "Không có xe" được biểu diễn bằng vehicleCode = null. */
export const DEFAULT_VEHICLES = [
  'CT01', 'CT02', 'R005', 'R006', 'R007', 'R008', 'R009', 'R015', 'R016', 'R017', 'R018', 'R036', 'R168',
  'RM01', 'RM02', 'RM03', 'RM04', 'RM05', 'RM06', 'RM07', 'RM08', 'RM09', 'RM10',
  'TN01', 'TN02', 'TN03', 'TN04', 'TN05', 'TN06', 'XMDB', 'XMDT',
];
export const NO_VEHICLE_LABEL = 'Không có xe';
export const NO_VEHICLE_OPTION_LABEL = 'Không có xe (mủ chờ xe)';

export const DEFAULT_TAPPING_REGIME = 'D3';

/** Các thực thể được đồng bộ qua Sync Engine. */
export const SYNC_ENTITIES = ['worker', 'work_report', 'attendance_sheet', 'latex_slip', 'generated_note', 'drc_measurement'] as const;
export type SyncEntity = (typeof SYNC_ENTITIES)[number];

export const SYNC_STATUSES = ['local_only', 'pending', 'syncing', 'synced', 'failed', 'conflict'] as const;
export type SyncStatus = (typeof SYNC_STATUSES)[number];
