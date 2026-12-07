# FEATURE_CHECKLIST — đối chiếu mockup với bản thật

Ký hiệu:
- ✅ đã làm, chạy thật.
- 🧪 có test tự động (U = unit `packages/shared`, A = API + PostgreSQL, S = sync-engine end-to-end, E = Playwright trên stack Docker).
- ⚠️ ghi chú hoặc giới hạn.

Tham chiếu `Qn` là các điểm cần xác nhận trong [MOCKUP_ANALYSIS §8](MOCKUP_ANALYSIS.md#8-điểm-cần-xác-nhận-đang-áp-dụng-giả-định-mặc-định-có-thể-đổi).

## Đăng nhập, tài khoản

| Chức năng | Trạng thái | Test |
|---|---|---|
| Đăng nhập (bắt buộc online lần đầu) | ✅ | 🧪 A, E |
| Tạo Admin đầu tiên khi hệ thống chưa có tài khoản (≥ 8 ký tự, nhập lại mật khẩu) | ✅ | 🧪 A (chặn khi đã có Admin) |
| Phiên offline có thời hạn (mặc định 7 ngày), mở lại app khi offline | ✅ | 🧪 E |
| Đổi mật khẩu (các phiên khác bị thu hồi) | ✅ | ⚠️ chưa có test UI; logic API dùng chung `issueTokens` |
| Đăng xuất: cảnh báo dữ liệu chưa đồng bộ, xóa dữ liệu trên máy | ✅ | — |
| Quản lý tài khoản (Admin): danh sách, tạo, sửa vai trò/tổ/khóa, đặt lại mật khẩu, xóa (hoặc khóa nếu đã có dữ liệu) | ✅ | 🧪 A |
| Đổi quyền thì token cũ mất hiệu lực ngay; thiết bị áp dụng quyền mới khi kết nối | ✅ | 🧪 A, S |
| Giới hạn số lần đăng nhập, thông báo tiếng Việt | ✅ | 🧪 A |
| Chuyển ngôn ngữ VI ⇄ KM | ✅ | ⚠️ Từ điển Khmer lấy theo mockup; nhãn mới (thông báo lỗi, trang Đồng bộ) mới có tiếng Việt |

## 1. Khai báo nhân công

| Chức năng | Trạng thái | Test |
|---|---|---|
| Danh sách, tìm kiếm, lọc theo tổ ("Tất cả tổ" chạy được) | ✅ | 🧪 E |
| Thêm/Sửa/Xóa (chỉ Admin) | ✅ | 🧪 A |
| Mã NV = `{TN\|BR}-{CCCD}-{5 số}`, số thứ tự 5 chữ số tự sinh, không trùng | ✅ | 🧪 U |
| Mã NV không trùng; số PC không trùng **trong tổ** (Q1) | ✅ | 🧪 A |
| Giữ mã cũ `T01-n` của dữ liệu thật (Q2) | ✅ | 🧪 E (import lại) |
| Chế độ cạo cho từng nhân công, mặc định D3 (Q10) | ✅ | — |
| Nhóm phụ trách: văn bản tự do, gợi ý A–D (Q11) | ✅ | — |
| Import / Export Excel (.xlsx) (mockup chỉ hiện thông báo giả) | ✅ | 🧪 E (xuất rồi nhập lại, không tạo trùng) |
| Tài khoản tổ chỉ xem nhân công tổ mình | ✅ | 🧪 A |

## 2. Báo công

| Chức năng | Trạng thái | Test |
|---|---|---|
| Tổng số PC, Số PC chưa có CN tự tính từ danh sách nhân công | ✅ | 🧪 U, E |
| **SL báo công = Tổng − vắng − chưa có CN + cạo choàng** (khóa, tự tính; server kiểm tra lại; DB có CHECK) | ✅ | 🧪 U, A, E |
| Hợp lệ khi vắng + chưa có CN ≤ tổng | ✅ | 🧪 U |
| Lưu 4 vườn (mockup không lưu), chế độ, lý do | ✅ | 🧪 E |
| 1 báo công / tổ / ngày; lập lại là sửa (Q3) | ✅ | 🧪 A, S (duplicate_key) |
| Danh sách, bấm dòng để sửa; Xóa (có quyền) (Q3) | ✅ | 🧪 A |

## 3. Chốt công

| Chức năng | Trạng thái | Test |
|---|---|---|
| Ngày mặc định hôm qua; tổ (Admin chọn được "Tất cả tổ", Q13; tài khoản tổ bị khóa ở tổ mình) | ✅ | 🧪 E |
| Chọn nhiều nhân viên (chỉ người có tên La tinh), ô tìm, mặc định chọn tất cả, nút Chọn tất cả / Bỏ chọn tất cả / Xong | ✅ | 🧪 E |
| Chọn đúng 1 trong 3 loại công, mỗi loại một vườn | ✅ | 🧪 E |
| Tối đa 1 phiếu / (ngày, tổ, loại công). Chọn loại đã có phiếu thì nạp lại và nút đổi thành "Cập nhật phiếu …" | ✅ | 🧪 A, E |
| Dòng trạng thái "Ngày dd/mm: n/3 phiếu" | ✅ | 🧪 E |
| Danh sách theo ngày, ô tổng số nhân viên theo loại | ✅ | 🧪 E |
| Không cho chốt công nhân tổ khác | ✅ | 🧪 A |

## 4. Sổ mủ

| Chức năng | Trạng thái | Test |
|---|---|---|
| Đầu phiếu: ngày, mã xe (kể cả "Không có xe"), loại mủ, kích thích, PEFC, ghi chú (mockup không lưu ghi chú) | ✅ | 🧪 E |
| Mã chuyến tự tăng = max(cùng ngày + cùng xe) + 1, dùng chung với phiếu phát sinh (Q6) | ✅ | 🧪 U, A |
| Liệt kê sẵn mọi công nhân có tên, chọn nhiều vườn, nhập sọt `20;20;20`, nút "; sọt", bàn phím số | ✅ | 🧪 E |
| **KL100 = Σ sọt; KL85 = round(KL100 × 85 / 100) từng dòng; số sọt** | ✅ | 🧪 U, A, E |
| Chỉ lưu dòng đã chọn vườn; báo lỗi khi không có dòng nào | ✅ | — |
| Tổ của phiếu = tổ của nhân viên dòng đầu (Q7) | ✅ | 🧪 A |
| ID phiếu `{tổ}-{ddmmyy}-{seq}`. Offline dùng số tạm, server cấp số chính thức | ✅ | 🧪 U, A, S, E |
| Có xe thì là phiếu giao nhận thường; không có xe thì vào Mủ chờ xe | ✅ | 🧪 E |
| Danh sách sổ mủ: Sửa, Phiếu giao nhận →, Xóa | ✅ | 🧪 E |
| Sửa phiếu: đổi xe/chuyến, thêm/xóa dòng, đổi công nhân/vườn/sọt, "+ Vườn" | ✅ | 🧪 A |
| Chặn sửa làm KL nhỏ hơn phần đã ghép, chặn đổi sang có xe khi đã ghép (mockup bị lỗi tính 2 lần) | ✅ | 🧪 A |
| Xóa phiếu xóa dây chuyền trong phiếu phát sinh; phiếu phát sinh rỗng bị xóa | ✅ | 🧪 A, E |

## 5. Mủ chờ xe

| Chức năng | Trạng thái | Test |
|---|---|---|
| Gộp theo (phiếu, vườn): KL100, KL85, đã phân bổ, còn lại; chỉ hiện còn lại > 0 | ✅ | 🧪 U, E |
| Trạng thái Chưa ghép / Ghép một phần; lọc theo ngày và trạng thái; nhóm theo ngày có tổng | ✅ | 🧪 E |
| Tạo phiếu ghép xe phát sinh: ngày = hôm nay (Q8), mã xe bắt buộc, mã chuyến tự tính, tích chọn thì điền sẵn KL còn lại, 0 < KL ≤ còn lại | ✅ | 🧪 E |
| ID `PS-{tổ}-{ddmmyy}-{seq}` | ✅ | 🧪 U, E |
| Phân bổ FIFO xuống từng công nhân; KL85 phân bổ = round(KL × 0,85) | ✅ | 🧪 U, E |
| Server chặn phân bổ vượt KL còn lại (kể cả khi 2 máy cùng ghép offline) | ✅ | 🧪 A, S |

## 6. Phiếu giao nhận

| Chức năng | Trạng thái | Test |
|---|---|---|
| Danh sách phiếu thường và phát sinh (nhãn "Phát sinh"), tổng KL100/KL85, vườn | ✅ | 🧪 E |
| Chi tiết: ngày, ID, mã xe, loại phiếu, mã chuyến, phiếu nguồn; bảng Mã NV / phiếu nguồn / vườn / KL; dòng Tổng | ✅ | 🧪 E |
| In / PDF (in của trình duyệt, ẩn menu khi in) | ✅ | ⚠️ kiểm tra bằng mắt; không có test tự động cho bản in |
| Xóa phiếu phát sinh, mủ trở về Mủ chờ xe (Q9) | ✅ | 🧪 A |

## 7–9. Báo cáo

| Chức năng | Trạng thái | Test |
|---|---|---|
| BC sản lượng ngày: mỗi nhân sự tổng KL100/KL85, trạng thái, lọc, "Chi tiết (n)" có liên kết phiếu | ✅ | 🧪 E |
| Export Excel BC sản lượng (mockup chưa làm) | ✅ | 🧪 E |
| BC chấm công tháng: ma trận ngày × (C, B, T), Chủ nhật tô màu, dòng tổ thu gọn/mở rộng, số nhát cạo theo vườn, tổng | ✅ | 🧪 E |
| BC sản lượng tháng: Σ KL85 theo ngày × vườn (chỉ cột có số liệu), tổng theo vườn, dòng tổ, dòng tổng | ✅ | ⚠️ chưa có test tự động riêng |
| Export Excel cho 2 báo cáo tháng (bổ sung) | ✅ | — |
| Tổng quan (Dashboard) với số liệu thật (Q12) | ✅ | 🧪 E (hiển thị) |

## Offline-First và đồng bộ

| Yêu cầu | Trạng thái | Test |
|---|---|---|
| Ghi IndexedDB và hàng đợi trong cùng transaction | ✅ | 🧪 S |
| Tự đồng bộ khi có mạng; kiểm tra kết nối thật (`/v1/health`) | ✅ | 🧪 S, E |
| Trạng thái local_only / pending / syncing / synced / failed / conflict | ✅ | 🧪 S, E |
| Tắt app, reload, mất mạng không mất dữ liệu | ✅ | 🧪 S, E |
| Retry không tạo trùng (mất response, gửi song song) | ✅ | 🧪 A, S |
| Backoff lũy thừa khi lỗi mạng/5xx | ✅ | 🧪 S |
| Xung đột: so sánh từng trường, chọn bản; không last-write-wins | ✅ | 🧪 A, S, E |
| Đồng bộ hai chiều có cursor, phân trang, tombstone, phạm vi quyền | ✅ | 🧪 A, S |
| Form không bị đồng bộ nền ghi đè khi đang sửa; báo khi máy khác vừa sửa | ✅ | 🧪 E (gián tiếp) |
| Service Worker không cache API | ✅ | 🧪 E |

## Nền tảng

| Yêu cầu | Trạng thái |
|---|---|
| PWA cài được (manifest, icon 192/512/maskable, SW) | ✅ 🧪 E |
| Giao diện điện thoại (thanh điều hướng dưới, chữ ≥ 16px, vùng chạm ≥ 44px, không tràn ngang) | ✅ 🧪 E (Pixel 7) |
| Docker Compose: PostgreSQL + API + Nginx, healthcheck | ✅ (đã chạy thật) |
| Android project (Capacitor) | ✅ đã tạo; ⚠️ chưa build APK (máy không có JDK/Android SDK) |
| iOS project (Capacitor, SPM) | ✅ đã tạo; ⚠️ cần macOS + Xcode để build |

## Mockup V21 (07/12/2026)

Chi tiết thay đổi và điểm cần xác nhận: [MOCKUP_V21_CHANGES.md](MOCKUP_V21_CHANGES.md). Khi mục này khác các mục phía trên, mục này là chuẩn.

| Chức năng | Trạng thái |
|---|---|
| Khai báo số phần cây (tổ, PC, dòng lô), thêm/sửa/xóa dòng, tìm kiếm | ✅ |
| Import xlsx (sheet MASTER_DATA) / csv, thay thế danh mục theo tổ sau khi xác nhận; Export xlsx theo tiêu đề mockup | ✅ 🧪E (xuất rồi nhập lại) |
| Báo công: chọn tổ, Tổng số PC theo danh mục, Số PC chưa có CN nhập tay, SL báo công ≤ Tổng số PC | ✅ 🧪U A E |
| Cấu hình số phiếu/ngày theo tổ (Báo công, Lát cạo chính/bù/trả), kiểm tra ở máy chủ | ✅ 🧪U A E |
| Khung giờ mở form báo công / chốt công, banner MỞ/KHÓA, Admin không bị giới hạn | ✅ 🧪U E ⚠️ kiểm tra theo giờ thiết bị |
| Chốt công theo số phần cây, bắt buộc chọn tổ, chọn phiếu khi giới hạn > 1, bảng gộp theo PC | ✅ 🧪E |
| Vai trò Tổ trưởng / Nhóm trưởng / Phòng KHĐT, phạm vi PC nhập sản lượng | ✅ 🧪A E ⚠️ phạm vi PC chỉ lọc ở giao diện |
| Sổ mủ theo PC trong phạm vi, reset sau khi lưu, danh sách đã lưu chỉ hôm nay | ✅ 🧪E |
| Mủ chờ xe gộp theo (ngày, tổ, số phần cây), KL100/KL85 còn chờ theo vườn | ✅ 🧪U E |
| Phiếu giao nhận: lọc theo ngày (mặc định hôm nay), tổng hợp theo vườn, chi tiết theo PC chỉ ở phiếu phát sinh, mã tổ T01/BR1 | ✅ 🧪U E |
| BC sản lượng ngày theo PC + khối lượng các sọt; BC tháng bỏ cột tên, thêm chế độ cạo, hiện cả PC chưa có sản lượng | ✅ 🧪E (BC ngày, BC chấm công tháng) |
| Phiếu đo DRC: DRC tự tính, lần đo, hạn sửa (KHĐT hôm nay, Admin 5 ngày), không xóa; DRC tổ (trung bình) + chi tiết | ✅ 🧪U A E |
| Điều hướng mới, thanh dưới 5 mục trên điện thoại, KHĐT chỉ thấy DRC | ✅ 🧪E |
| Trạm cân (Mã A), Báo cáo trạm cân | ❌ chưa làm: mockup đang tắt chức năng này (chờ xác nhận) |
