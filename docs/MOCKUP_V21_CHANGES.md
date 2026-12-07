# Mockup V21: thay đổi so với bản trước và cách áp dụng vào app

Nguồn: `docs/mockup/mockup.html` (bản mới, chép từ `Rubber Siêm Riệp - Field Operation App.html`). Bản trước được giữ ở `docs/mockup/mockup-before-v21.html`. Mọi công thức tính toán giữ nguyên như mockup.

## 1. Thay đổi nghiệp vụ và nơi áp dụng

| # | Mockup V21 | Áp dụng trong app |
|---|---|---|
| 1 | **Khai báo số phần cây** thay cho Khai báo nhân công. Mỗi dòng lô gồm: tổ, số phần cạo (PC), vườn, ID lô, tên lô, tuổi cạo, số cây, "Từ hàng - hàng", chế độ cạo, ghi chú. Một PC có thể có nhiều dòng lô. | Thực thể `worker` = 1 số phần cây (tổ, PC), thêm cột `lots` (jsonb). Các cột cũ (CCCD, tên…) giữ lại với giá trị mặc định để dữ liệu cũ vẫn đọc được. Trang `/workers` được viết lại. Mã = `tổ-PC`. |
| 2 | Import xlsx (sheet MASTER_DATA, tìm dòng tiêu đề trong 20 dòng đầu, tên cột không dấu) hoặc csv; **thay thế** danh mục của các tổ có trong file sau khi xác nhận. Export xlsx theo đúng tiêu đề mockup. | `lib/plots.ts`, `lib/excel.ts` (`readRows`), `importPlots` trong `data/domain.ts`. File xlsx được nhận diện theo nội dung (chữ ký zip), không chỉ theo đuôi tên. |
| 3 | **Báo công**: chọn tổ (Admin), Tổng số PC = số PC của tổ, Số PC chưa có CN **nhập tay**, mới thêm điều kiện SL báo công ≤ Tổng số PC (nút Lưu bị khóa khi sai). | `WorkReports.tsx`, `isWorkReportValid` / `workReportError`; server có thêm CHECK `work_reports_reported_max`. |
| 4 | **Số phiếu tối đa mỗi tổ / ngày** (Báo công, Lát cạo chính, Lát cạo bù, Lát cạo trả), mặc định 1, cấu hình riêng theo tổ. | Trang **Cấu hình** (`/settings`, chỉ Admin), bảng `app_settings`. Server kiểm tra khi tạo mới: 1 phiếu → `duplicate_key` (giữ cơ chế chống trùng cũ); > 1 → báo lỗi "Đã tạo đủ … phiếu". Khi giới hạn > 1, form có ô chọn "Phiếu báo công" / "Phiếu chốt công". |
| 5 | **Khung giờ mở form** báo công / chốt công (mặc định 00:00–08:00 và 11:00–15:00, hỗ trợ khung qua nửa đêm); Admin không bị giới hạn; có banner trạng thái. | `components/LockBanner.tsx`. Kiểm tra theo giờ của thiết bị lúc bấm Lưu (phiếu nhập offline trong giờ vẫn đồng bộ được sau). |
| 6 | **Chốt công theo số phần cây**: bắt buộc chọn tổ, danh sách = các PC của tổ (mặc định chọn tất cả), nhãn Lát cạo chính / bù / trả; bảng ghi nhận gộp theo PC. | `Attendance.tsx` viết lại. |
| 7 | **Vai trò mới**: Tổ trưởng (`team`), Nhóm trưởng (`group`, chỉ nhập sản lượng), Phòng KHĐT · DRC (`station`). Tài khoản tổ có phạm vi PC nhập sản lượng (mặc định Tổ trưởng 1–30, Nhóm trưởng 31+). | `permissions.ts`, cột `users.pc_from / pc_to`, trang Tài khoản. |
| 8 | **Sổ mủ**: danh sách theo PC trong phạm vi của tài khoản, nhãn "Phần cây số N", "Không có xe (mủ chờ xe)", reset form sau khi lưu, danh sách đã lưu chỉ hiện phiếu hôm nay. | `Weighing.tsx`. |
| 9 | **Mủ chờ xe** gộp theo (ngày, tổ, số phần cây) với KL100/KL85 còn chờ theo vườn. | `waitingPcRows` (shared), `Waiting.tsx`. Hộp thoại tạo phiếu phát sinh giữ nguyên (ghép theo phiếu × vườn). |
| 10 | **Phiếu giao nhận**: lọc theo 1 ngày (mặc định hôm nay, nút "Hôm nay"), chi tiết có bảng tổng hợp theo vườn; bảng chi tiết theo PC chỉ có ở phiếu phát sinh. Mã tổ trong ID phiếu: `T01…T10`, `BR1…BR6` (vd `T01-071226-001`, `PS-T01-…`). | `Delivery.tsx`, `deliveryTeamCode` / `gardenTotals`. |
| 11 | **BC sản lượng ngày**: mỗi dòng 1 PC, cột "Vườn - Khối lượng các sọt"; bỏ cột Chi tiết. **BC tháng**: bỏ cột tên Khmer/La tinh, có cột Chế độ cạo, dòng tổ hiện "n PC", hiện cả PC chưa có sản lượng. | `ProductionDaily.tsx`, `AttendanceMonth.tsx`, `ProductionMonth.tsx`. |
| 12 | **Phiếu đo DRC** (KHĐT, Admin): ngày, mã mẫu (tổ), ID phiếu giao nhận cùng ngày, địa điểm (Vườn cây / Trạm cân), loại mủ, phương pháp, m1, m2, DRC tự tính (Test nhanh = m2·0,7/m1·100; Sấy mẫu = m2/m1·100), lần đo tự tăng; hạn sửa: KHĐT hôm nay, Admin 5 ngày. Tab **DRC tổ** (trung bình các lần đo) với chi tiết. | Thực thể đồng bộ `drc_measurement`, trang `/drc`. Server kiểm tra lại công thức, hạn ngày (giờ `APP_TIMEZONE`), phiếu giao nhận phải có xe và đúng ngày, và cấp lần đo. |
| 13 | Điều hướng: nhóm "Phần cây" (🌳), "Kiểm nghiệm" (🧪 DRC), "Quản trị" (⚙️ Cấu hình); thanh dưới trên điện thoại 5 mục; KHĐT chỉ thấy DRC. | `Layout.tsx`, `App.tsx`. |

## 2. Chưa áp dụng (mockup đang tắt hoặc chỉ là hiển thị)

- **Trạm cân (tiếp nhận, Mã A) và Báo cáo trạm cân**: có mã trong mockup nhưng `roleAllowed` chặn với mọi vai trò và không có mục menu. App chưa làm; cột "Mã A" trong chi tiết DRC tổ hiển thị "—".
- Bảng tài khoản ở sidebar, cách lưu phiên trong mockup: chỉ là hiển thị/thử nghiệm, không áp dụng.

## 3. Điểm cần xác nhận

1. **Trạm cân / Mã A / Báo cáo trạm cân** có làm không, và quy tắc nghiệp vụ là gì?
2. **Phạm vi PC** của Tổ trưởng / Nhóm trưởng hiện chỉ giới hạn ở giao diện (máy chủ vẫn cho ghi mọi PC trong tổ). Có cần chặn ở máy chủ không?
3. **Khung giờ** được kiểm tra theo giờ thiết bị lúc lưu (để nhập offline). Có cần máy chủ kiểm tra thêm không (sẽ chặn phiếu nhập offline đồng bộ trễ)?
4. Xóa dòng lô cuối cùng của một PC sẽ **xóa luôn PC** đó khỏi danh mục. Đúng ý chưa?
5. DRC tổ dùng **trung bình cộng** các lần đo (mockup có thêm "lần cuối" và "bình quân gia quyền" nhưng mặc định là trung bình). Giữ trung bình?
6. Khi Admin **giảm** số phiếu/ngày, các phiếu đã tạo vượt giới hạn vẫn được giữ và sửa được (chỉ chặn tạo thêm). Đúng ý chưa?
7. Dữ liệu nhân công cũ chưa có dòng lô: hiện là 1 dòng trống thông tin lô. Cần import lại danh mục số phần cây thật.
8. Phiếu đo DRC **không có chức năng xóa** (giống mockup). Có cần không?
9. Hạn sửa DRC tính theo múi giờ `APP_TIMEZONE` (mặc định Asia/Phnom_Penh). Đúng chưa?
10. Phạm vi PC mặc định của tài khoản demo: Tổ trưởng 1–30, Nhóm trưởng từ 31. Phạm vi thật của từng tổ là bao nhiêu?
