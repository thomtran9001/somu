/**
 * Schema Zod của các aggregate đồng bộ. Dùng để validate form (client) và mutation (server).
 */
import { z } from 'zod';
import { CONDITIONS, DRC_LOCATIONS, DRC_METHODS, GARDENS, LATEX_TYPES, QUOTA_KINDS, WORK_TYPES } from './constants';
import { calculateDrc, computeReportedQty, isWorkReportValid, kl85, round2, sum, workReportError } from './calc';

const uuid = z.uuid({ message: 'ID không hợp lệ' });
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không hợp lệ');
const garden = z.enum(GARDENS);
const optGarden = garden.nullable();
const condition = z.enum(CONDITIONS).nullable();
const text = (max: number) => z.string().trim().max(max);
const teamCode = z.string().trim().min(1, 'Chọn tổ').max(20);

// ---------------------------------------------------------------- Số phần cây (entity `worker`)
/**
 * Mockup V21 thay danh mục nhân công bằng danh mục số phần cây (sheet MASTER_DATA).
 * Mỗi bản ghi `worker` = một (tổ, số phần cây); các dòng lô của phần cây nằm trong `lots`.
 * Các trường công ty/CCCD/tên giữ lại cho dữ liệu cũ, giao diện mới không dùng.
 */
const optInt = z
  .union([z.number(), z.string(), z.null()])
  .transform((v) => (v === null || v === '' ? null : Number(v)))
  .refine((v) => v === null || (Number.isInteger(v) && v >= 0), 'Phải là số nguyên không âm');
export const plotLotSchema = z.object({
  id: uuid,
  garden: optGarden,
  lotId: text(60),
  lotName: text(60),
  age: optInt,
  trees: optInt,
  rows: text(30),
  mode: text(20),
  note: text(500),
});
export type PlotLot = z.infer<typeof plotLotSchema>;

export const workerSchema = z.object({
  id: uuid,
  companyCode: z.enum(['TN', 'BR']).nullable().default(null),
  citizenId: z.string().trim().regex(/^([0-9]+(\([0-9]+\))?)?$/, 'Số CCCD không hợp lệ').max(20).default(''),
  personnelNumber: z.string().regex(/^([0-9]{5})?$/, 'Số thứ tự gồm 5 chữ số').default(''),
  code: z.string().trim().min(1, 'Mã là bắt buộc').max(60),
  teamCode,
  pc: z.coerce.number().int('Số phần cạo là số nguyên').min(1, 'Số phần cạo là bắt buộc').max(9999),
  nameKhmer: text(120).default(''),
  nameLatin: text(120).default(''),
  responsibleGroup: text(60).default(''),
  tappingRegime: text(60).default(''),
  lots: z.array(plotLotSchema).max(50).default([]),
});
export type Worker = z.infer<typeof workerSchema>;

// ---------------------------------------------------------------- Báo công
export const workReportSchema = z
  .object({
    id: uuid,
    teamCode,
    reportDate: isoDate,
    mainGarden: garden,
    increaseGarden: optGarden,
    peelGarden: optGarden,
    stimulantGarden: optGarden,
    totalPc: z.number().int().min(0),
    pcNoWorker: z.coerce.number().int('Số nguyên').min(0, 'Không được âm'),
    absentPc: z.coerce.number().int('Số nguyên').min(0, 'Không được âm'),
    crossPc: z.coerce.number().int('Số nguyên').min(0, 'Không được âm'),
    reportedQty: z.number().int(),
    condition,
    restReason: text(1000),
  })
  .superRefine((v, ctx) => {
    if (!isWorkReportValid(v)) {
      ctx.addIssue({ code: 'custom', path: ['absentPc'], message: workReportError(v) });
    }
    if (v.reportedQty !== computeReportedQty(v)) {
      ctx.addIssue({ code: 'custom', path: ['reportedQty'], message: 'SL báo công không khớp công thức' });
    }
  });
export type WorkReport = z.infer<typeof workReportSchema>;

// ---------------------------------------------------------------- Chốt công
export const attendanceSheetSchema = z.object({
  id: uuid,
  // Mockup V21: bắt buộc chọn tổ (phiếu "Tất cả tổ" cũ vẫn đọc được nhưng không tạo mới)
  teamCode,
  workDate: isoDate,
  workType: z.enum(WORK_TYPES),
  garden,
  condition,
  note: text(1000),
  closedAt: z.string(),
  workerIds: z.array(uuid).min(1, 'Vui lòng chọn số phần cây trước khi chốt công'),
});
export type AttendanceSheet = z.infer<typeof attendanceSheetSchema>;

// ---------------------------------------------------------------- Sổ mủ
export const latexSlipLineSchema = z
  .object({
    id: uuid,
    workerId: uuid,
    garden,
    weights: z.array(z.number().positive().max(100000)).min(1, 'Vui lòng nhập khối lượng các sọt'),
    kl100: z.number().nonnegative(),
    kl85: z.number().nonnegative(),
    basketCount: z.number().int().min(1),
    note: text(500),
  })
  .superRefine((l, ctx) => {
    const total = sum(l.weights);
    if (round2(l.kl100) !== total) ctx.addIssue({ code: 'custom', path: ['kl100'], message: 'KL100 không khớp tổng các sọt' });
    if (l.kl85 !== kl85(total)) ctx.addIssue({ code: 'custom', path: ['kl85'], message: 'KL85 không khớp công thức' });
    if (l.basketCount !== l.weights.length) ctx.addIssue({ code: 'custom', path: ['basketCount'], message: 'Số sọt không khớp' });
  });
export type LatexSlipLine = z.infer<typeof latexSlipLineSchema>;

export const latexSlipSchema = z
  .object({
    id: uuid,
    slipDate: isoDate,
    deliveryCode: z.string().trim().min(1).max(40),
    teamCode,
    vehicleCode: z.string().trim().max(20).nullable(),
    tripNo: z.number().int().min(1),
    latexType: z.enum(LATEX_TYPES),
    stimulant: z.boolean(),
    pefc: z.boolean(),
    note: text(1000),
    lines: z.array(latexSlipLineSchema).min(1, 'Phiếu cần ít nhất một dòng'),
  })
  .superRefine((s, ctx) => {
    const seen = new Set<string>();
    s.lines.forEach((l, i) => {
      const k = `${l.workerId}|${l.garden}`;
      if (seen.has(k)) ctx.addIssue({ code: 'custom', path: ['lines', i, 'garden'], message: `Dòng ${i + 1}: trùng số phần cây và vườn` });
      seen.add(k);
    });
  });
export type LatexSlip = z.infer<typeof latexSlipSchema>;

// ---------------------------------------------------------------- Phiếu phát sinh
export const generatedNoteLineSchema = z.object({
  id: uuid,
  sourceSlipId: uuid,
  sourceLineId: uuid,
  workerId: uuid,
  garden,
  kl100: z.number().positive(),
  kl85: z.number().nonnegative(),
});
export type GeneratedNoteLine = z.infer<typeof generatedNoteLineSchema>;

export const generatedNoteSchema = z.object({
  id: uuid,
  code: z.string().trim().min(1).max(40),
  noteDate: isoDate,
  vehicleCode: z.string().trim().min(1, 'Vui lòng chọn mã xe').max(20),
  tripNo: z.number().int().min(1),
  teamCode,
  lines: z.array(generatedNoteLineSchema).min(1, 'Vui lòng chọn ít nhất một dòng mủ chờ xe'),
});
export type GeneratedNote = z.infer<typeof generatedNoteSchema>;

// ---------------------------------------------------------------- Phiếu đo DRC
const nonNegNumber = (msg: string) => z.coerce.number({ message: msg }).refine((v) => Number.isFinite(v), msg);
export const drcMeasurementSchema = z
  .object({
    id: uuid,
    measureDate: isoDate,
    /** Mã mẫu = mã tổ */
    sample: teamCode,
    /** Phiếu giao nhận được đo: phiếu sổ mủ có xe (slip) hoặc phiếu phát sinh (note). */
    deliveryKind: z.enum(['slip', 'note']),
    deliveryId: uuid,
    location: z.enum(DRC_LOCATIONS),
    latexType: z.enum(LATEX_TYPES),
    method: z.enum(DRC_METHODS),
    m1: nonNegNumber('m1 phải lớn hơn 0').refine((v) => v > 0, 'm1 phải lớn hơn 0'),
    m2: nonNegNumber('Nhập m2 hợp lệ, không nhỏ hơn 0').refine((v) => v >= 0, 'Nhập m2 hợp lệ, không nhỏ hơn 0'),
    percent: z.number().min(0, 'DRC phải từ 0 đến 100%').max(100, 'DRC phải từ 0 đến 100%'),
    note: text(1000),
    /** Lần đo; server cấp chính thức khi tạo mới. */
    attempt: z.number().int().min(1),
  })
  .superRefine((v, ctx) => {
    const expected = calculateDrc(v.method, v.m1, v.m2);
    if (expected === null || Math.abs(expected - v.percent) > 1e-6) ctx.addIssue({ code: 'custom', path: ['percent'], message: 'DRC không khớp công thức' });
  });
export type DrcMeasurement = z.infer<typeof drcMeasurementSchema>;

export const entitySchemas = {
  worker: workerSchema,
  work_report: workReportSchema,
  attendance_sheet: attendanceSheetSchema,
  latex_slip: latexSlipSchema,
  generated_note: generatedNoteSchema,
  drc_measurement: drcMeasurementSchema,
} as const;

export interface EntityPayloads {
  worker: Worker;
  work_report: WorkReport;
  attendance_sheet: AttendanceSheet;
  latex_slip: LatexSlip;
  generated_note: GeneratedNote;
  drc_measurement: DrcMeasurement;
}

// ---------------------------------------------------------------- Cấu hình
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Giờ không hợp lệ (HH:MM)');
const quotaValue = z.number().int('Số phiếu phải là số nguyên từ 1 trở lên').min(1, 'Số phiếu phải là số nguyên từ 1 trở lên').max(100);
export const appSettingsSchema = z.object({
  quota: z.object({
    default: z.object(Object.fromEntries(QUOTA_KINDS.map((k) => [k, quotaValue])) as Record<(typeof QUOTA_KINDS)[number], typeof quotaValue>),
    teams: z.record(z.string().max(20), z.object(Object.fromEntries(QUOTA_KINDS.map((k) => [k, quotaValue.optional()])) as Record<(typeof QUOTA_KINDS)[number], z.ZodOptional<typeof quotaValue>>)),
  }),
  lock: z.object({
    enabled: z.boolean(),
    windows: z
      .array(z.object({ from: hhmm, to: hhmm }).refine((w) => w.from !== w.to, 'Giờ bắt đầu và kết thúc không được trùng nhau'))
      .max(10),
  }),
});

// ---------------------------------------------------------------- Auth / người dùng
export const loginSchema = z.object({
  username: z.string().trim().min(1, 'Nhập tên đăng nhập').max(60),
  password: z.string().min(1, 'Nhập mật khẩu').max(200),
  deviceId: z.string().min(8).max(100),
  deviceName: z.string().max(200).optional(),
});
export const passwordSchema = z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự').max(200);
/** admin · team = Tổ trưởng · group = Nhóm trưởng (chỉ nhập sản lượng) · station = Phòng KHĐT · DRC */
export const USER_ROLES = ['admin', 'team', 'group', 'station'] as const;
export type UserRole = (typeof USER_ROLES)[number];
export const isTeamRole = (r: string) => r === 'team' || r === 'group';
const pcBound = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v) => (v === null || v === undefined || v === '' ? null : Number(v)))
  .refine((v) => v === null || (Number.isInteger(v) && v >= 1), 'Số phần cây phải là số nguyên ≥ 1');
const userFields = {
  role: z.enum(USER_ROLES),
  teamCode: z.string().trim().max(20).nullable(),
  pcFrom: pcBound,
  pcTo: pcBound,
};
type UserFields = { role: string; teamCode: string | null; pcFrom: number | null; pcTo: number | null };
const userRefine = <T extends z.ZodType<UserFields>>(s: T) =>
  s
    .refine((v) => !isTeamRole(v.role) || !!v.teamCode, { path: ['teamCode'], message: 'Chọn tổ được gán' })
    .refine((v) => !(v.pcFrom && v.pcTo && v.pcFrom > v.pcTo), { path: ['pcTo'], message: 'PC bắt đầu phải nhỏ hơn PC kết thúc' });
export const createUserSchema = userRefine(
  z.object({
    username: z.string().trim().min(1, 'Nhập tên đăng nhập').max(60).regex(/^[a-zA-Z0-9._-]+$/, 'Chỉ dùng chữ, số, . _ -'),
    password: passwordSchema,
    ...userFields,
  }),
);
export const updateUserSchema = userRefine(z.object({ ...userFields, active: z.boolean() }));
