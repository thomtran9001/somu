# Database

PostgreSQL 16. Schema: `packages/database/src/schema.ts`. Migration SQL: `packages/database/migrations/` (sinh bằng `npm run db:generate`; API tự chạy khi khởi động nếu `RUN_MIGRATIONS=1`).

## Quy ước chung

- Khóa chính UUID. Bản ghi nghiệp vụ do client sinh UUID khi tạo offline, nên không có xung đột ID.
- Mọi bảng nghiệp vụ có: `version` (tăng mỗi lần ghi, dùng cho optimistic concurrency), `created_at`, `created_by`, `updated_at`, `updated_by`, `deleted_at` (soft delete).
- Ràng buộc unique nghiệp vụ dùng **partial index** `WHERE deleted_at IS NULL`, nên bản ghi đã xóa không chặn việc tạo lại.
- Kiểu `numeric` được đọc ra số (`pg` type parser), `date` đọc ra chuỗi `YYYY-MM-DD` (không lệch múi giờ).

## Bảng nghiệp vụ

| Bảng | Mô tả | Ràng buộc chính |
|---|---|---|
| `companies` | TN, BR | PK `code` |
| `teams` | Tổ 1..10, BR1..BR6 | PK `code`, FK `company_code` |
| `vehicles` | Mã xe (Q14) | PK `code`. "Không có xe" = `vehicle_code NULL` |
| `workers` | Số phần cây (mockup V21; trước là nhân công) | unique `lower(code)` (`tổ-PC`); unique `(team_code, pc)`; `pc > 0`; `lots jsonb` = các dòng lô (vườn, ID lô, tên lô, tuổi cạo, số cây, từ hàng - hàng, chế độ cạo, ghi chú); `tapping_regime` = các chế độ cạo của lô; các cột cũ (CCCD, tên…) giữ để đọc dữ liệu cũ |
| `work_reports` | Báo công | index `(team_code, report_date)` (số phiếu/ngày theo Cấu hình, kiểm tra ở máy chủ); check vườn A–D; **check công thức** `reported_qty = total_pc - absent_pc - pc_no_worker + cross_pc`; `absent_pc + pc_no_worker <= total_pc`; `reported_qty <= total_pc` (V21, `NOT VALID` để không chặn dữ liệu cũ) |
| `attendance_sheets` | Phiếu chốt công | index `(work_date, work_type, team_code)`; số phiếu/ngày/tổ/loại công theo Cấu hình; V21 bắt buộc chọn tổ; check `work_type`, vườn |
| `attendance_entries` | Nhân viên trong phiếu | PK `(sheet_id, worker_id)`; FK cascade theo phiếu |
| `latex_slips` | Phiếu sổ mủ (có xe = phiếu giao nhận thường) | unique `delivery_code`; index `(slip_date, vehicle_code)` cho mã chuyến; check `latex_type`, `trip_no >= 1` |
| `latex_slip_lines` | Dòng (nhân viên, vườn) | unique `(slip_id, worker_id, garden)` (Q16); `weights numeric[]`; check KL ≥ 0, số sọt ≥ 1 |
| `generated_delivery_notes` | Phiếu ghép xe phát sinh | unique `code`; index `(note_date, vehicle_code)` |
| `generated_note_lines` | Phân bổ từ dòng sổ mủ | FK `source_slip_id`, `source_line_id`; `kl100 > 0` |
| `drc_measurements` | Phiếu đo DRC (V21) | `measure_date`, `sample` (tổ), `delivery_kind` + `delivery_id`, `location`, `latex_type`, `method`, `m1 > 0`, `m2 >= 0`, `percent` 0–100, `attempt >= 1`, `note` |
| `app_settings` | Cấu hình (V21) | PK `key`; `operations` = số phiếu/ngày + khung giờ (jsonb) |

## Bảng hệ thống

| Bảng | Mô tả |
|---|---|
| `users` | Tài khoản; unique `lower(username)`; `password_hash` (scrypt); `token_version` (thu hồi token khi đổi quyền/mật khẩu); `team_code` (phạm vi); `pc_from`, `pc_to` (phạm vi PC nhập sản lượng, V21) |
| `roles`, `permissions`, `role_permissions`, `user_roles` | RBAC. Vai trò `admin` (toàn quyền, mọi tổ), `team` (Tổ trưởng), `group` (Nhóm trưởng, chỉ sản lượng), `station` (Phòng KHĐT · DRC). Quyền chi tiết ở `packages/shared/src/permissions.ts` |
| `devices` | Thiết bị đã đăng nhập (device id, tên, lần cuối) |
| `sessions` | Phiên refresh token (chỉ lưu SHA-256 của token), thu hồi, hết hạn |
| `audit_logs` | Ai, lúc nào, thiết bị nào, thao tác gì, dữ liệu trước/sau |
| `sync_operations` | Mutation đã xử lý (PK `mutation_id`) → **idempotency**: gửi lại sau khi mất response chỉ trả lại kết quả cũ |
| `sync_changes` | Nhật ký thay đổi cho PULL: `seq bigserial` (cursor), `entity`, `entity_id`, `team_codes text[]` (tổ cũ + mới, để thiết bị tổ cũ nhận tombstone khi bản ghi chuyển tổ; GIN index) |
| `sync_conflicts` | Xung đột cần người dùng xử lý: loại (`version`, `duplicate_key`, `deleted`), dữ liệu client, bản server, trạng thái, cách giải quyết |

## Migration

```bash
# sửa schema.ts rồi:
npm run db:generate          # sinh migrations/NNNN_*.sql
npm run db:migrate           # áp dụng (hoặc khởi động API với RUN_MIGRATIONS=1)
```

Migration chạy trong transaction, và drizzle ghi lại trong `drizzle.__drizzle_migrations`. Không sửa file migration đã phát hành; muốn đổi gì thì tạo migration mới.

## Seed (`packages/database/src/seed/seed.ts`, chạy bằng `npm run seed -w @cs/database` → `seed/cli.ts`)

Chạy được nhiều lần (idempotent), giữ advisory lock:

- Danh mục công ty, tổ, mã xe (từ mockup), vai trò và quyền.
- Tài khoản `admin` với `SEED_ADMIN_PASSWORD`. Chỉ tạo khi chưa có `admin`, không ghi đè mật khẩu đã đổi.
- `SEED_DEMO_ACCOUNTS=1`: `to1..to10`, `br1..br6` (Tổ trưởng, PC 1–30), `to1nt..`, `br1nt..` (Nhóm trưởng, PC từ 31), `khdt` (Phòng KHĐT · DRC); mật khẩu `SEED_TEAM_PASSWORD`. Chỉ dùng cho dev/test.
- `SEED_WORKERS=1` (mặc định): danh mục số phần cây Tổ 1 lấy từ mockup V21 (`seed/plots.json`: 76 PC, 79 dòng lô), chỉ khi bảng `workers` đang trống.
- Phần chạy dòng lệnh nằm riêng ở `seed/cli.ts`: bản API đóng gói import `seed.ts` mà không tự chạy seed trước migrations.

Dữ liệu demo **chỉ** đến từ seed. Ứng dụng không có dữ liệu ghi cứng.

## Database cục bộ (IndexedDB, Dexie)

`packages/sync-engine/src/local-db.ts`, DB `caosu-local`:

| Store | Khóa / index | Nội dung |
|---|---|---|
| `worker`, `work_report`, `attendance_sheet`, `latex_slip`, `generated_note`, `drc_measurement` (Dexie version 2) | `id`, các index ngày/tổ | Aggregate + `_version`, `_status` (`local_only`/`pending`/`syncing`/`synced`/`failed`/`conflict`), `_error`, `_server` (bản server gần nhất), `_updatedAt` |
| `outbox` (sync_queue) | `++seq`, `&mutationId`, `entityId`, `status` | Mutation chờ gửi: `baseVersion`, `attempts`, `nextAttemptAt`, `lastError` |
| `conflicts` | `id` | Xung đột nhận từ server (bản của máy và bản server) |
| `meta` | `key` | Phiên (refresh token đã mã hóa), cursor pull, `scopeKey`, danh mục, chủ dữ liệu |

`localStorage` chỉ lưu cấu hình nhỏ, không nhạy cảm: device id, ngôn ngữ, địa chỉ máy chủ (app mobile).
