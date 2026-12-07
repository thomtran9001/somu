# TEST_REPORT — kết quả kiểm thử thực tế

Lần chạy mới nhất: 07/12/2026, sau khi áp dụng mockup V21 ([MOCKUP_V21_CHANGES.md](MOCKUP_V21_CHANGES.md)). Máy chạy: Windows 10, Node 22, Docker Desktop, PostgreSQL 16 (container), Playwright 1.65.2 với Microsoft Edge (Chromium) có sẵn trên máy (`CHROMIUM_PATH`).

Mọi con số dưới đây là kết quả **đã thực sự chạy**. Không có test nào bị bỏ qua (skip).

## Tổng hợp (07/12/2026)

| Bộ test | Lệnh | Kết quả |
|---|---|---|
| Typecheck 5 workspace (shared, database, sync-engine, api, web) | `npm run typecheck` | ✅ 0 lỗi |
| Unit — công thức nghiệp vụ (`packages/shared`) | `npx vitest run` | ✅ **18/18** |
| Tích hợp API + PostgreSQL thật (`apps/api`) | `npx vitest run` | ✅ **28/28** |
| Offline/sync end-to-end: SyncEngine + Dexie (fake-indexeddb) + API thật (`packages/sync-engine`) | `npx vitest run` | ✅ **13/13** |
| Build PWA (`vite build`) | `npm run build -w @cs/web` | ✅ |
| Build image Docker API + Web, khởi động trên DB trống và DB dev có sẵn | `docker build` + `docker compose up` | ✅ migrations 0000 + 0001 chạy, seed xong, db/api/web `healthy` |
| E2E Playwright trên stack Docker (Nginx + API + PostgreSQL) | `npm run test:e2e` | ✅ **13/13** (12 desktop + 1 điện thoại Pixel 7) |

Test mới cho V21:
- Unit: mã tổ trong ID phiếu (`T01`, `BR1`), SL báo công ≤ Tổng số PC, giới hạn số phiếu/ngày, khung giờ (kể cả qua nửa đêm), công thức DRC và hạn sửa, lần đo, tổng hợp DRC tổ, mủ chờ xe theo số phần cây.
- API: cấu hình (`/v1/settings`, chỉ Admin), giới hạn số phiếu/ngày ở máy chủ, Nhóm trưởng không ghi được báo công, tạo tài khoản có phạm vi PC, phiếu đo DRC (kiểm tra công thức, phiếu giao nhận phải có xe và đúng ngày, cấp lần đo, không cho xóa).
- E2E (`tests/e2e/v21.spec.ts`): ngoài khung giờ tài khoản tổ không lưu được báo công; Admin đặt Tổ 1 được 2 báo công/ngày trên trang Cấu hình → phiếu thứ 3 bị chặn; Nhóm trưởng không thấy Báo công/Chốt công và chỉ thấy PC ≥ 31 ở Sổ mủ; KHĐT vào thẳng trang DRC, tạo phiếu đo cho phiếu giao nhận hôm nay, DRC tự tính (Test nhanh 35%, Sấy mẫu 50%), xem DRC tổ.
- E2E dùng `globalSetup` tắt khóa giờ trong lúc chạy và `globalTeardown` khôi phục cấu hình cũ (đã kiểm tra: cấu hình sau khi chạy đúng như trước).

### Lỗi phát hiện khi áp dụng V21 và đã sửa

| Lỗi | Phát hiện bởi | Sửa |
|---|---|---|
| **Seed chạy trước migrations trong bản build Docker.** Khi API được đóng gói thành 1 file, đoạn "chạy trực tiếp" của `seed.ts` luôn đúng nên seed chạy lúc import, trước `runMigrations`. Với DB mới hoặc khi có migration mới, API không khởi động được. | Khởi động lại stack Docker | Tách phần chạy dòng lệnh ra `seed/cli.ts`. Đã thử trên DB trống: migrations rồi mới seed. |
| File Excel do app xuất ra không nhập lại được nếu tên file không có đuôi `.xlsx` (bị đọc như CSV) | E2E import | Nhận diện xlsx theo nội dung (chữ ký zip) |
| Ô chọn "ID phiếu giao nhận" ở phiếu đo DRC không có nhãn cho trình đọc màn hình | E2E DRC | Gắn nhãn đúng cho ô chọn |

## Kết quả lần chạy trước (04/12/2026, trước V21)

Typecheck 0 lỗi · Unit 13/13 · API 23/23 · Sync-engine 13/13 · E2E 9/9.

## Chi tiết

### Unit (`packages/shared/test/calc.test.ts`)

parseWeights giống mockup · KL100/KL85/số sọt · schema từ chối KL sai công thức và dòng trùng (công nhân, vườn) · SL báo công · không hợp lệ khi vắng + chưa có CN > tổng · đếm PC chưa có CN · schema kiểm tra công thức · Mã NV `{TN|BR}-{CCCD}-{5 số}` · số thứ tự không trùng · ID phiếu `{tổ}-{ddmmyy}-{seq}` và `PS-…` · mã chuyến max+1 theo (ngày, xe) · mủ chờ xe gộp theo (phiếu, vườn) · phân bổ FIFO.

### Tích hợp API (`apps/api/test/*.test.ts`), mỗi lần chạy tạo một database mới tinh

- **Auth:** sai mật khẩu → 401, không lộ tài khoản; refresh token xoay vòng; không có token → 401; tài khoản tổ không quản lý được người dùng; đổi quyền → token cũ vô hiệu ngay; vượt giới hạn đăng nhập → 429, thông báo tiếng Việt.
- **Nhân công:** tài khoản tổ chỉ thấy tổ mình; mutation gửi lại không tạo trùng; gửi trùng **song song** vẫn chỉ áp dụng một lần; trùng số PC trong tổ bị từ chối; chuyển tổ → thiết bị tổ cũ nhận tombstone.
- **Báo công:** server kiểm tra công thức; không ghi được dữ liệu tổ khác; xung đột version (không ghi đè, `force` mới ghi); hai máy cùng tạo một ngày → `duplicate_key`; soft delete → tombstone.
- **Chốt công:** số phiếu mỗi (ngày, tổ, loại công) theo Cấu hình (mặc định 1); không chốt được phần cây của tổ khác.
- **Sổ mủ / phiếu phát sinh:** server cấp số chính thức khi hai máy offline đề xuất trùng ID phiếu và mã chuyến; KL85 do server tính lại; phân bổ không vượt KL còn lại, chặn sửa hoặc đổi xe sai, xóa phiếu nguồn kéo theo phiếu phát sinh; xóa phiếu phát sinh trả mủ về chờ; REST đọc theo phạm vi tổ.

### Offline/sync (`packages/sync-engine/test/offline-sync.test.ts`)

1. Mất mạng trước khi nhập: nhập 25 bản ghi, đóng và mở lại DB vẫn còn, có mạng thì đồng bộ không trùng.
2. Server đã lưu nhưng client mất response → retry không tạo trùng.
3. Tắt app khi mục đang ở `syncing` → mở lại tự phục hồi.
4. API lỗi 500 → giữ dữ liệu, retry thành công.
5. Sửa nhiều lần offline được gộp thành 1 mutation; xóa bản ghi chưa đồng bộ thì không gửi gì.
6. Sửa bản ghi đang gửi → mutation sau tự rebase version, không tự xung đột với chính mình.
7. A sửa offline, B sửa trên server → conflict, không ghi đè; "Dùng bản của tôi" áp dụng có kiểm soát.
8. "Giữ bản server" bỏ thay đổi cục bộ.
9. Hai thiết bị cùng tạo báo công một ngày → `duplicate_key`, ghi được lên bản ghi server.
10. Hai thiết bị offline đề xuất cùng ID phiếu → server cấp lại, thiết bị nhận mã chính thức.
11. Phân bổ vượt KL vì thiết bị khác đã ghép → `failed`, bỏ thay đổi thì xóa phiếu cục bộ.
12. Đổi tổ của tài khoản → thiết bị tự làm mới dữ liệu theo quyền mới.
13. Tombstone từ server xóa bản ghi cục bộ.

### E2E Playwright (`tests/e2e`), chạy trên `docker compose` thật

| # | Kịch bản | Kết quả |
|---|---|---|
| 1 | Báo công: công thức SL báo công trên giao diện, lưu, kiểm tra bản ghi trên server qua API | ✅ |
| 2 | Sổ mủ **khi mất mạng** (`context.setOffline`): nhập 2 công nhân × vườn, KL100/KL85 đúng, nhãn "số tạm"; **reload khi vẫn offline** (Service Worker phục vụ app, phiên offline còn hiệu lực, dữ liệu còn nguyên); có mạng lại thì **tự đồng bộ** (không bấm gì), server cấp số chính thức, không tạo trùng; phiếu xuất hiện ở Mủ chờ xe | ✅ |
| 3 | Xung đột hai thiết bị: B offline sửa trên bản cũ, A đã sửa → B nhận xung đột, **server vẫn giữ bản của A**; trang Đồng bộ so sánh từng trường; chọn "Giữ bản của tôi" → server nhận bản của B | ✅ |
| 4 | Mủ chờ xe → tạo phiếu ghép xe phát sinh (điền sẵn KL còn lại, phân bổ 50/77 kg, KL85 = 43) → KL100 còn chờ của phần cây giảm đúng 50 kg, "Ghép một phần" → phiếu giao nhận chi tiết (tổng hợp theo vườn + chi tiết theo PC) → xóa phiếu sổ mủ nguồn → phiếu phát sinh bị xóa theo (cả trên server) | ✅ |
| 5 | PWA: manifest (standalone, icon 192/512), Service Worker điều khiển trang, `/v1` có `no-store` và không nằm trong cache của SW | ✅ |
| 6 | Chốt công theo số phần cây: mặc định chọn tất cả PC của tổ, chọn đúng 1 loại (Lát cạo bù), giới hạn 1 phiếu/ngày → chọn lại là cập nhật phiếu cũ, BC chấm công tháng hiển thị đúng | ✅ |
| 7 | Xuất Excel BC sản lượng ngày (tải được file .xlsx) | ✅ |
| 8 | Admin xuất Excel danh mục số phần cây rồi nhập lại chính file đó → thay thế danh mục của tổ, số dòng không đổi (không tạo trùng) | ✅ |
| 10–13 | Mockup V21: khóa giờ, cấu hình số phiếu/ngày, Nhóm trưởng, phiếu đo DRC (xem phần tổng hợp) | ✅ |
| 9 | Điện thoại (Pixel 7): thanh điều hướng dưới đáy, 6 màn hình không tràn ngang, ô nhập ≥ 44px và chữ ≥ 16px, menu ngăn kéo mở được báo cáo | ✅ |

## Lỗi phát hiện nhờ test và đã sửa

| Lỗi | Phát hiện bởi | Sửa |
|---|---|---|
| Lỗi ràng buộc PostgreSQL bị Drizzle bọc lại nên trả "error" thay vì "rejected" | Test API | Đọc mã lỗi từ `cause` |
| Class CSS component nằm ngoài layer đè lên utility (ví dụ `select w-40` không có tác dụng) | Build Vite | Đưa vào `@layer components` |
| Bấm vào nhãn của nhóm nút chọn vườn kích hoạt nút đầu tiên (A) | Viết test e2e | `Field` dùng `role="group"` cho nhóm nút |
| Form Chốt công bị bảng bên phải ép hẹp, nút vườn D bị che | E2E #6 | Sửa lưới cột |
| Đồng bộ nền (version tăng) nạp lại form và làm mất thao tác đang dở | E2E #6 | Chỉ nạp lại khi nội dung đổi do máy khác; đang sửa thì cảnh báo và hỏi trước khi ghi đè |
| Thông báo 429 bằng tiếng Anh | E2E (đăng nhập liên tục) | Thông báo tiếng Việt kèm số giây chờ |

## Chưa kiểm thử / giới hạn

- **Thiết bị thật Android/iOS và bản APK/IPA:** chưa build được (máy không có JDK/Android SDK; iOS cần macOS). Project Capacitor đã được tạo.
- **Safari/WebKit (iPhone):** chưa chạy Playwright WebKit (máy thiếu dung lượng ổ C để tải trình duyệt). Giao diện điện thoại mới được kiểm tra trên Chromium (giả lập Pixel 7).
- **Hết hạn phiên offline sau 7 ngày:** logic có trong mã (`offlineValid`), nhưng chưa có test tự động tua thời gian.
- **Bản in phiếu giao nhận:** chỉ kiểm tra bằng mắt.
- **BC sản lượng tháng, Quản lý tài khoản trên giao diện, Đổi mật khẩu trên giao diện:** chưa có test e2e riêng (API tương ứng đã có test).
- **Hiệu năng/tải:** chưa đo với dữ liệu lớn (nhiều tháng, nhiều tổ) hoặc nhiều thiết bị đồng thời.
- **Tiếng Khmer:** từ điển lấy theo mockup; đã thêm các nhãn V21 có trong mockup (Khai báo số phần cây, Lát cạo chính/bù/trả, Cấu hình…). Các nhãn mới khác (DRC, Cấu hình chi tiết) chưa có bản dịch.
- **Khóa giờ:** e2e chỉ kiểm tra trường hợp đang KHÓA; trường hợp khung giờ qua nửa đêm được kiểm tra bằng unit test.
- **DB dev:** dữ liệu nhân công cũ (62 người Tổ 1, chưa có dòng lô) vẫn còn vì seed chỉ thêm danh mục số phần cây khi bảng trống; e2e chạy trên dữ liệu này.

## Cách chạy lại

```bash
docker compose up -d                       # cần SEED_DEMO_ACCOUNTS=1 cho e2e (to1 / SEED_TEAM_PASSWORD)
npm run typecheck
(cd packages/shared && npx vitest run)
(cd apps/api && npx vitest run)            # TEST_DATABASE_ADMIN_URL nếu khác mặc định
(cd packages/sync-engine && npx vitest run)
E2E_BASE_URL=http://localhost:${WEB_PORT} CHROMIUM_PATH=<chrome.exe/msedge.exe nếu không tải được> npm run test:e2e
# E2E cần tài khoản admin (E2E_ADMIN_PASS, mặc định Admin@12345) để tắt/khôi phục khóa giờ
```
