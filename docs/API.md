# API (`/v1`)

- JSON, tiếng Việt trong `message` lỗi.
- Xác thực: `Authorization: Bearer <accessToken>`.
- Mọi response có `Cache-Control: no-store`.

Định dạng lỗi: `{ "error": "<mã>", "message": "<thông báo>", "details"?: ... }`

| HTTP | Khi nào |
|---|---|
| 400 | Dữ liệu không hợp lệ (`validation`) |
| 401 | Chưa đăng nhập, token hết hạn hoặc bị thu hồi |
| 403 | Không có quyền hoặc ngoài phạm vi tổ |
| 404 | Không tìm thấy |
| 409 | Vi phạm ràng buộc hoặc trùng |
| 429 | Quá số lần đăng nhập (`Vui lòng thử lại sau N giây`) |
| 500 | Lỗi hệ thống (chi tiết chỉ ghi trong log server) |

## Hệ thống

| Method | Path | Mô tả |
|---|---|---|
| GET | `/v1/health` | `{ ok, version, time }`. Client dùng để kiểm tra kết nối thật tới backend |

## Thiết lập lần đầu và xác thực

| Method | Path | Body | Trả về |
|---|---|---|---|
| GET | `/v1/setup/status` | — | `{ needsAdmin }` |
| POST | `/v1/setup/admin` | `{ username, password(>=8), deviceId }` | Như login. Chỉ chạy được khi chưa có tài khoản nào |
| POST | `/v1/auth/login` | `{ username, password, deviceId, deviceName? }` | `{ accessToken, refreshToken, refreshExpiresAt, user, scopeKey, offlineSessionDays }` |
| POST | `/v1/auth/refresh` | `{ refreshToken, deviceId }` | Token mới. Refresh token cũ mất hiệu lực (xoay vòng) |
| POST | `/v1/auth/logout` | — | Thu hồi phiên hiện tại |
| GET | `/v1/auth/me` | — | `{ user, scopeKey, offlineSessionDays, serverTime }` |
| POST | `/v1/auth/change-password` | `{ currentPassword, newPassword }` | Token mới. Các phiên khác bị thu hồi |

`user` = `{ userId, username, roles[], permissions[], teamCode }`.

## Đồng bộ

### `POST /v1/sync/push`

```json
{ "deviceId": "…", "mutations": [
  { "mutationId": "uuid", "entity": "latex_slip", "op": "upsert", "entityId": "uuid",
    "baseVersion": 0, "force": false, "payload": { … }, "clientTs": "ISO" } ] }
```

- Tối đa 200 mutation mỗi request. Các mutation được xử lý **lần lượt, mỗi cái một transaction**.
- `entity`: `worker` | `work_report` | `attendance_sheet` | `latex_slip` | `generated_note`.
- `payload` theo schema trong `packages/shared/src/schemas.ts`.

Trả về `{ results: [{ mutationId, entityId, status, record?, conflictId?, conflictKind?, message?, duplicate? }], serverTime }`:

| status | Ý nghĩa | Client làm gì |
|---|---|---|
| `applied` | Đã áp dụng. `record` là bản chính thức (đã cấp số phiếu/mã chuyến) | Cập nhật bản cục bộ, xóa khỏi outbox |
| `conflict` | Lệch version (`version`), trùng khóa nghiệp vụ (`duplicate_key`), hoặc bản ghi đã bị xóa (`deleted`) | Hiện màn hình so sánh |
| `rejected` | Sai dữ liệu, không có quyền hoặc vi phạm quy tắc. Không tự retry | Đánh dấu lỗi; người dùng sửa, thử lại hoặc bỏ |
| `error` | Lỗi tạm thời | Retry với backoff |

### `GET /v1/sync/pull?cursor=<seq>&limit=<1..1000>`

Trả về `{ changes: SyncRecord[], cursor, hasMore, scopeKey, serverTime }`.

- `SyncRecord` = `{ entity, id, version, updatedAt, updatedBy, deletedAt, data }`.
- `data = null` là **tombstone**: bản ghi đã xóa hoặc đã ra khỏi phạm vi quyền.
- Kết quả đã lọc theo tổ của người dùng.

### Xung đột

| Method | Path | Mô tả |
|---|---|---|
| GET | `/v1/sync/conflicts` | Xung đột đang mở (Admin thấy tất cả, người khác thấy của mình) |
| POST | `/v1/sync/conflicts/:id/resolve` | `{ resolution: "keep_server" \| "keep_local" }`. Chỉ ghi nhận quyết định; dữ liệu `keep_local` được gửi bằng mutation `force` mới |

## Đọc dữ liệu (REST, có phân trang)

Áp dụng cho `workers`, `work-reports`, `attendance-sheets`, `latex-slips`, `generated-notes` (quyền `reports.read`) và `drc-measurements` (quyền `drc.read`, không lọc theo tổ):

| Method | Path | Query |
|---|---|---|
| GET | `/v1/<resource>` | `page`, `pageSize` (≤ 200), `team`, `from`, `to` (theo ngày nghiệp vụ), `q` (tìm kiếm) |
| GET | `/v1/<resource>/:id` | — |

Trả về `{ items, total, page, pageSize }`. Dữ liệu ghi luôn đi qua `/v1/sync/push` để có cùng quy tắc, idempotency và audit.

## Danh mục

| Method | Path | Quyền |
|---|---|---|
| GET | `/v1/reference` | Đã đăng nhập. Trả về `{ teams, vehicles, companies, settings }` (app lưu lại để dùng offline) |
| GET | `/v1/settings` | Đã đăng nhập. Cấu hình số phiếu/ngày và khung giờ |
| PUT | `/v1/settings` | `settings.manage` (Admin). Body `{ quota: { default: {report, main, increase, return}, teams: { <tổ>: {...} } }, lock: { enabled, windows: [{from, to}] } }`; số phiếu là số nguyên ≥ 1; có ghi audit log |
| POST | `/v1/vehicles` | `users.manage`. `{ code, active }` thêm hoặc ẩn mã xe |

## Tài khoản (quyền `users.manage`)

| Method | Path | Body |
|---|---|---|
| GET | `/v1/users` | — |
| POST | `/v1/users` | `{ username, password, role: "admin"\|"team"\|"group"\|"station", teamCode, pcFrom, pcTo }`. `team` = Tổ trưởng, `group` = Nhóm trưởng (bắt buộc `teamCode`; `pcFrom/pcTo` = phạm vi PC nhập sản lượng, trống = không giới hạn); `station` = Phòng KHĐT · DRC |
| PATCH | `/v1/users/:id` | `{ role, teamCode, pcFrom, pcTo, active }`. Token cũ của tài khoản bị vô hiệu |
| POST | `/v1/users/:id/reset-password` | `{ password }`. Các phiên bị thu hồi |
| DELETE | `/v1/users/:id` | Tài khoản đã ghi dữ liệu thì được **khóa** thay vì xóa (giữ lịch sử) |
| GET | `/v1/audit-logs` | `limit`, `before`, `entity`, `entityId` |

## Mockup V21: quy tắc mới khi đồng bộ (`/v1/sync/push`)

- Thực thể mới `drc_measurement` (phiếu đo DRC): máy chủ kiểm tra lại công thức DRC, ngày đo trong hạn (KHĐT: hôm nay; Admin: 5 ngày gần nhất, theo `APP_TIMEZONE`), mã mẫu là tổ có thật, phiếu giao nhận (`deliveryKind` `slip`/`note` + `deliveryId`) tồn tại, có xe và cùng ngày đo; máy chủ cấp `attempt` (lần đo). Không cho xóa.
- Báo công và chốt công: số phiếu mỗi (ngày, tổ[, loại công]) theo Cấu hình. Giới hạn 1 → trùng trả xung đột `duplicate_key` như trước; giới hạn > 1 → vượt giới hạn trả lỗi `Đã tạo đủ … phiếu`.
- `worker` = 1 số phần cây (tổ, PC) với danh sách dòng lô `lots`.
- ID phiếu giao nhận dùng mã tổ `T01…T10`, `BR1…BR6` (vd `T01-071226-001`, `PS-T01-071226-001`).
