# MOCKUP_ANALYSIS — Cổng Siêm Riệp (Field Operation App)

Nguồn: bản mockup trước V21, nay lưu ở `docs/mockup/mockup-before-v21.html`.

> **Mockup V21 (07/12/2026)** thay đổi nhiều nghiệp vụ (số phần cây thay nhân công, cấu hình số phiếu/khung giờ, Nhóm trưởng, phiếu đo DRC…). Xem [MOCKUP_V21_CHANGES.md](MOCKUP_V21_CHANGES.md): khi hai tài liệu khác nhau, MOCKUP_V21_CHANGES là chuẩn.

Mockup được viết thành nhiều lớp script (V6 → V20 → "app-final-patch" → lớp tài khoản). Các lớp sau ghi đè hàm và handler của lớp trước.
**Tài liệu này lấy hành vi của lớp cuối cùng còn hiệu lực làm chuẩn nghiệp vụ.** Những chỗ các lớp mâu thuẫn nhau được ghi rõ ở mục 8.

---

## 1. Tổng quan

Ứng dụng nội bộ cho Công ty Tây Ninh Siêm Riệp Phát triển Cao su (VRG). Dùng ngoài lô cao su để:

1. quản lý danh mục nhân công theo **phần cây (PC)** và **tổ**,
2. báo công và chốt công hằng ngày,
3. ghi **sổ mủ** (cân mủ từng công nhân, từng vườn, từng sọt),
4. ghép mủ chưa có xe vào **phiếu phát sinh**, lập **phiếu giao nhận**,
5. xem báo cáo sản lượng ngày, báo cáo chấm công tháng và báo cáo sản lượng tháng.

Ngôn ngữ: Tiếng Việt / Khmer (nút chuyển VI ⇄ KM). Thiết bị: điện thoại (thanh điều hướng dưới đáy) và máy tính (sidebar).

## 2. Màn hình và chức năng (hành vi cuối cùng)

| # | Màn hình | Menu | Chức năng thật cần xây dựng |
|---|---|---|---|
| 0 | Đăng nhập / Tạo Admin lần đầu | — | Đăng nhập; nếu hệ thống chưa có tài khoản thì tạo Admin đầu tiên (≥ 8 ký tự, nhập lại mật khẩu) |
| 1 | Khai báo nhân công | Nhân công | Danh sách, tìm kiếm, lọc theo tổ, Thêm/Sửa/Xóa (chỉ Admin), Import/Export Excel (chỉ Admin) |
| 2 | Báo công | Chấm công | Danh sách báo công (bấm dòng để sửa), form nhập/sửa |
| 3 | Chốt công | Chấm công | Chọn ngày, tổ, nhiều nhân viên, loại công + vườn, chế độ, ghi chú; danh sách chốt công theo ngày |
| 4 | Sổ mủ | Sản lượng | Phiếu cân: ngày, mã xe, loại mủ, kích thích, PEFC, bảng tất cả công nhân × vườn × sọt; mã chuyến tự tăng; danh sách sổ mủ đã lưu (Sửa / Xóa / Xem phiếu giao nhận) |
| 5 | Mủ chờ xe | Sản lượng | Danh sách mủ của các phiếu "Không có xe" còn khối lượng chưa ghép, nhóm theo ngày; lọc ngày và trạng thái; tạo **phiếu ghép xe phát sinh** |
| 6 | Phiếu giao nhận | Vận chuyển | Danh sách phiếu (thường + phát sinh), chi tiết phiếu, In / PDF |
| 7 | BC sản lượng (ngày) | Báo cáo | Theo ngày: mỗi nhân sự tổng KL100/KL85, trạng thái có/chưa có trong sổ mủ, chi tiết theo phiếu, Export Excel |
| 8 | BC chấm công tháng | Báo cáo | Ma trận tháng × ngày × (C, B, T), nhóm theo tổ (thu gọn/mở rộng), tổng theo ngày, tổng số nhát cạo theo vườn |
| 9 | BC sản lượng tháng | Báo cáo | Ma trận KL85 theo ngày × vườn (chỉ ngày/vườn có số liệu), nhóm theo tổ, tổng theo vườn |
| 10 | Quản lý tài khoản | Thanh trên cùng | (Admin) danh sách tài khoản, tạo, đặt lại mật khẩu, xóa |
| 11 | Đổi mật khẩu / Đăng xuất | Thanh trên cùng | Mọi người dùng |
| — | Dashboard | *(không có trên menu cuối)* | KPI ngày: tổng PC, đi làm, KL100, mủ chờ xe, số phiếu, theo vườn. Trong mockup số liệu là hằng số. Xem câu hỏi Q12 |

Thanh điều hướng dưới đáy trên điện thoại: Báo công · Chốt công · Sổ mủ · Phiếu xe (= Phiếu giao nhận).

### 2.1 Khai báo nhân công
- Cột: Công ty, Số CCCD, Mã nhân viên, Số phần cây, Họ và tên (Khmer), Họ và tên La tinh, Tổ, Nhóm phụ trách, Thao tác.
- Form: Công ty (`Công ty Tây Ninh Siêm Riệp` → tiền tố `TN`, `Công ty Best Royal` → `BR`), Số CCCD (chỉ chữ số), **Số thứ tự nhân viên** gồm 5 chữ số, tự sinh ngẫu nhiên và không trùng với số đã dùng; **Mã nhân viên = `{TN|BR}-{CCCD}-{5 số}`** (chỉ đọc, tự tính); Số phần cây (bắt buộc); tên Khmer; tên Latin; Tổ (`1..10`, `BR1..BR6`); Nhóm phụ trách.
- Ràng buộc: bắt buộc có mã nhân viên và số PC; **mã nhân viên không trùng; số PC không trùng**.
- Một PC **chưa có tên La tinh** được coi là "PC chưa có CN" (dữ liệu mẫu: T01-14).
- Danh sách sắp theo số PC. Dữ liệu thật ban đầu: 62 PC của Tổ 1 (mã cũ dạng `T01-n`).

### 2.2 Báo công
- Trường: Ngày (mặc định hôm nay), Vườn cạo chính\*, VC tăng cây, Vườn bóc mủ, Vườn bôi KT (mỗi trường chọn một trong A/B/C/D), Tổng số PC (tự tính, khóa), Số PC chưa có CN (tự tính, khóa), Số PC vắng, **SL báo công (tự tính, khóa)**, Số PC cạo choàng, Chế độ (Mưa bão / Ngày lễ / Chủ nhật, có thể bỏ chọn), Lý do số phần nghỉ cạo.
- **Công thức:**
  - `Tổng số PC = số dòng nhân công trong phạm vi (tổ)`
  - `Số PC chưa có CN = số dòng có PC nhưng không có tên La tinh`
  - `SL báo công = Tổng số PC − Số PC vắng − Số PC chưa có CN + Số PC cạo choàng`
  - Hợp lệ khi `Số PC vắng + Số PC chưa có CN ≤ Tổng số PC` và `SL báo công ≥ 0`. Số âm được coi là 0.
- Danh sách: Ngày, Tổng số PC, SL báo công, Số PC vắng, Số PC cạo choàng, Chế độ, Lý do. Bấm vào dòng để sửa. Mockup không có nút xóa.

### 2.3 Chốt công
- Ngày (mặc định **hôm qua**), Tổ (Admin chọn được "Tất cả"; tài khoản tổ bị khóa ở tổ của mình).
- Nhân viên: chọn nhiều trong danh sách thả xuống có ô tìm (mã, PC, tên Khmer, tên Latin), chỉ gồm người **có tên La tinh** thuộc tổ đã chọn. **Mặc định chọn tất cả.** Có các nút "Chọn tất cả / Bỏ chọn tất cả" (áp dụng cho các dòng đang hiển thị) và "Xong".
- Loại công: **chọn đúng 1** trong 3 hàng *Cạo chính / Tăng cây / Cạo trả*, mỗi hàng chọn vườn A–D (cả 3 hàng loại trừ nhau).
- Chế độ: Mưa bão / Ngày lễ / Chủ nhật (tùy chọn, bấm lại để bỏ). Ghi chú.
- **Quy tắc phiếu:** mỗi `(ngày, tổ, loại công)` có **tối đa 1 phiếu**, tức là tối đa 3 phiếu mỗi ngày. Chốt lại một loại đã có phiếu thì **cập nhật** phiếu đó (thay toàn bộ danh sách nhân viên). Khi chọn loại đã có phiếu, form nạp lại nhân viên, chế độ và ghi chú của phiếu đó. Nút đổi thành "Cập nhật phiếu {loại}". Có dòng trạng thái "Ngày dd/mm: n/3 phiếu…".
- Một nhân viên có thể nằm trong cả 3 phiếu của cùng một ngày.
- Danh sách theo ngày đang chọn: mỗi nhân viên một dòng, gồm PC, Mã, Tên Khmer, Tên Latin, Vườn cạo chính, Vườn tăng cây, Vườn cạo trả, Ghi chú. Bên trên có ô tổng số nhân viên của từng loại.

### 2.4 Sổ mủ
- Đầu phiếu: Ngày; **Mã xe** (`Không có xe`, CT01, CT02, R005…R018, R036, R168, RM01…RM10, TN01…TN06, XMDB, XMDT); **Loại mủ** (Mủ đông chén `MDC` / Mủ dây `MD`); **Kích thích** (Có/Không); **PEFC Controlled Sources** (Có/Không); **Mã chuyến** (chỉ đọc, tự tăng); Ghi chú.
- Bảng nhập: **liệt kê sẵn toàn bộ công nhân có tên** (sắp theo PC), mỗi người một dòng: chọn "Số phần cây - Tên", PC (chỉ đọc), chọn **nhiều vườn** A–D, với mỗi vườn nhập **khối lượng các sọt** dạng `20;20;20`. Có nút "; sọt" để chèn dấu `;` khi dùng bàn phím số. Hiển thị KL100, KL85, Số sọt, Ghi chú dòng, nút Xóa dòng. Nút "+ Thêm mới" chèn dòng trống lên đầu.
- **Công thức:**
  - `parseWeights`: tách theo `;` `,` hoặc khoảng trắng, chỉ lấy số hữu hạn và > 0
  - `KL100 (dòng vườn) = Σ khối lượng sọt`
  - `KL85 = round(KL100 × 85 / 100)` (làm tròn đến kg nguyên, áp dụng cho **từng dòng vườn**)
  - `Số sọt = số giá trị hợp lệ`
- Khi lưu: chỉ lấy các dòng **đã chọn vườn**. Nếu không có dòng nào thì báo "Chưa có công nhân nào được chọn vườn và nhập khối lượng". Mỗi dòng phải có nhân viên, và mỗi vườn đã chọn phải có ít nhất một sọt hợp lệ. Mỗi cặp (nhân viên, vườn) thành một dòng chi tiết của phiếu.
- **Tổ của phiếu** = tổ của nhân viên ở dòng đầu tiên.
- **ID phiếu giao nhận** = `{tổ}-{ddmmyy}-{số thứ tự 3 chữ số}`, đánh số tăng theo (tổ, ngày), ví dụ `1-041226-001`.
- **Mã chuyến** = `max(mã chuyến của các phiếu cùng ngày và cùng mã xe) + 1`.
- Nếu mã xe khác "Không có xe" thì phiếu đồng thời là **phiếu giao nhận thường** (cùng ID, KL phân bổ = toàn bộ KL100/KL85 của phiếu). Nếu "Không có xe" thì mủ chuyển sang **Mủ chờ xe**.
- Lưu xong thì làm trống form.
- Danh sách sổ mủ: Ngày, ID phiếu giao nhận, Mã xe, Mã chuyến, Loại mủ, Kích thích, PEFC, Vườn cây, KL100, KL85, Thao tác (Sửa · Phiếu giao nhận → (nếu có xe) · Xóa).
- **Sửa phiếu** (cửa sổ): đổi mã xe, mã chuyến; thêm/xóa dòng; đổi "PC - Tên", đổi vườn, sửa sọt; nút "+ Vườn" nhân bản dòng với vườn chưa dùng. Phiếu phải có ít nhất 1 dòng. Đổi sang "Không có xe" thì bỏ phiếu giao nhận thường. Đổi từ "Không có xe" sang có xe thì tạo phiếu giao nhận thường.
- **Xóa phiếu**: hỏi xác nhận. Xóa phiếu giao nhận thường đi kèm, xóa các dòng lấy từ phiếu này trong các phiếu phát sinh, và xóa phiếu phát sinh nào không còn dòng.

### 2.5 Mủ chờ xe
- Nguồn: các phiếu sổ mủ có mã xe = "Không có xe". Gộp theo **(phiếu, vườn)**: `KL100 = Σ KL100 các dòng vườn đó`, `KL85 = Σ KL85`, `Đã phân bổ = Σ KL đã ghép vào phiếu phát sinh`, `Còn lại = max(0, KL100 − Đã phân bổ)`. Chỉ hiển thị dòng còn lại > 0.
- Trạng thái: "Chưa ghép" nếu chưa phân bổ, "Ghép một phần" nếu đã phân bổ > 0.
- Bộ lọc: Từ ngày, Đến ngày (mặc định hôm nay), Trạng thái. Nhóm theo ngày, mỗi nhóm có tổng KL100 và tổng KL85.
- **Tạo phiếu ghép xe phát sinh** (cửa sổ): Ngày tạo phiếu = **hôm nay**; Mã xe (bắt buộc, không có "Không có xe"); Mã chuyến tự tính = `max(mã chuyến các phiếu giao nhận cùng ngày + cùng xe) + 1`; bảng mọi dòng đang chờ (Phiếu nguồn, Tổ, Loại mủ, KT, PEFC, Vườn, KL100 còn lại, ô KL100 chọn, KL85). Tích chọn một dòng thì ô KL được bật và điền sẵn số còn lại. Có tổng KL đã chọn và số dòng đã chọn. Điều kiện: `0 < KL chọn ≤ còn lại`.
- **ID phiếu phát sinh** = `PS-{tổ}-{ddmmyy}-{seq 3 số}` (tổ của dòng được chọn đầu tiên, ngày = hôm nay).
- Phân bổ xuống từng công nhân: với mỗi (phiếu, vườn), lần lượt trừ vào các dòng công nhân theo thứ tự, bỏ qua phần đã được phân bổ ở các phiếu phát sinh trước (FIFO). `KL85 phân bổ = round(KL100 phân bổ × 0.85)`.

### 2.6 Phiếu giao nhận
- Danh sách: ID, Ngày, Mã xe, Vườn cây, Tổng KL100, Tổng KL85, Loại phiếu (nhãn "Phát sinh"), Xem / In.
- Chi tiết (in được): PHIẾU GIAO NHẬN · Ngày · ID phiếu · Mã xe · Loại phiếu · Mã chuyến · Phiếu nguồn; bảng Mã NV, Phiếu nguồn, Vườn, KL100, KL85; dòng Tổng.

### 2.7 BC sản lượng ngày
- Ngày (mặc định hôm nay), Bộ lọc: Tất cả / Chưa có trong sổ mủ / Có sản lượng.
- Mỗi nhân sự có tên: Mã NV, PC, Tổng KL100, Tổng KL85 (cộng mọi phiếu trong ngày), Trạng thái, nút "Chi tiết (n)" mở danh sách phiếu (ID có liên kết sang phiếu giao nhận, Mã xe, Vườn, KL100, KL85).
- Export Excel (trong mockup chưa làm, bản thật phải làm).

### 2.8 BC chấm công tháng
- Bộ lọc: Tháng, Tổ. Cột: Tổ / Số PC, Họ tên Khmer, La tinh, Chế độ cạo (mockup ghi cứng "D3"), mỗi ngày 3 cột C (Cạo chính), B (Tăng cây), T (Cạo trả). Ô hiển thị chữ cái vườn đã chốt. Chủ nhật được tô màu.
- Dòng tổ: số người có công theo ngày/loại; nút thu gọn/mở rộng.
- Khối "Số nhát cạo" theo vườn A–D và "Tổng số nhát": đếm số ô có công theo từng vườn.
- Dòng Tổng cuối bảng.

### 2.9 BC sản lượng tháng
- Bộ lọc: Tháng, Tổ. Giá trị = **Σ KL85** từ Sổ mủ theo (công nhân, ngày, vườn). Chỉ hiện những cột (ngày, vườn) có số liệu. Có khối tổng theo vườn A–D, cột tổng sản lượng, dòng tổ và dòng tổng.

### 2.10 Tài khoản và phân quyền
- Vai trò: **admin** (thấy tất cả các tổ, quản lý nhân công và tài khoản) và **team** (gắn với một tổ: chỉ thấy và ghi dữ liệu của tổ mình, không quản lý nhân công).
- Tài khoản mẫu: `admin`, `to1`…`to10`, `br1`…`br6`.
- Phạm vi dữ liệu theo tổ được áp dụng cho nhân công, báo công, chốt công, sổ mủ và phiếu giao nhận (bản ghi mang trường `team`).
- Mật khẩu: PBKDF2-SHA256, 210.000 vòng lặp, có salt. Mockup lưu ở localStorage; bản thật lưu ở server.

## 3. Đối tượng dữ liệu và quan hệ

```
companies 1─n workers n─1 teams
teams 1─n work_reports
teams 1─n attendance_sheets 1─n attendance_entries n─1 workers
teams 1─n latex_slips 1─n latex_slip_lines n─1 workers
vehicles 1─n latex_slips (vehicle_id NULL = "Không có xe")
latex_slips(có xe)  ≡ phiếu giao nhận thường (cùng mã)
teams 1─n generated_delivery_notes 1─n generated_note_lines n─1 latex_slip_lines
users n─n roles n─n permissions ; users n─1 teams (phạm vi)
```

| Dữ liệu | Nhập tay | Tự tính | Lấy từ database |
|---|---|---|---|
| Mã nhân viên | — | `{TN/BR}-{CCCD}-{5 số}` | Số thứ tự đã dùng |
| Tổng PC, PC chưa có CN | — | ✓ | workers theo tổ |
| SL báo công | — | ✓ | — |
| KL100/KL85/Số sọt | Khối lượng sọt | ✓ | — |
| ID phiếu giao nhận, mã chuyến | — | ✓ (cấp số chính thức ở server, xem OFFLINE_SYNC) | Các phiếu đã có |
| Mủ chờ xe | — | ✓ | slips + phân bổ |
| Báo cáo | — | ✓ | tổng hợp |

## 4. Database dự kiến

Chi tiết ở `docs/DATABASE.md`. Bảng nghiệp vụ: `companies`, `teams`, `vehicles`, `workers`, `work_reports`, `attendance_sheets`, `attendance_entries`, `latex_slips`, `latex_slip_lines`, `generated_delivery_notes`, `generated_note_lines`.
Bảng hệ thống: `users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `sessions`, `devices`, `audit_logs`, `sync_operations`, `sync_changes`, `sync_conflicts`. (Số phiếu/mã chuyến chính thức được cấp trong transaction đồng bộ dưới advisory lock — không cần bảng dãy số riêng.)

## 5. Luồng nghiệp vụ

```
Khai báo nhân công ──► Báo công (tổng PC, PC chưa có CN)
                   ──► Chốt công (danh sách nhân viên) ──► BC chấm công tháng
                   ──► Sổ mủ ─┬─ có xe ─────► Phiếu giao nhận thường ─┐
                              └─ không có xe ► Mủ chờ xe ─► Phiếu phát sinh ┴► Phiếu giao nhận (In/PDF)
                   Sổ mủ ──► BC sản lượng ngày / BC sản lượng tháng
```

## 6. Chức năng offline / cần mạng

| Chức năng | Offline | Ghi chú |
|---|---|---|
| Đăng nhập lần đầu, tạo Admin lần đầu | ✗ | Bắt buộc có mạng |
| Tiếp tục phiên đã đăng nhập | ✓ | Trong thời hạn phiên offline (mặc định 7 ngày, cấu hình được) |
| Xem, nhập, sửa: nhân công (Admin), báo công, chốt công, sổ mủ, phiếu phát sinh, xóa sổ mủ | ✓ | Ghi vào IndexedDB và hàng đợi `sync_queue` |
| Báo cáo ngày/tháng, In phiếu, Export Excel | ✓ | Tính trên dữ liệu đã tải về máy |
| Import Excel nhân công | ✓ | Tạo các mutation và đồng bộ sau |
| Quản lý tài khoản, đặt lại mật khẩu, đổi mật khẩu | ✗ | Cần server |
| Cấp số chính thức cho ID phiếu / mã chuyến | ✗ | Offline dùng số tạm. Server xác nhận hoặc cấp lại khi đồng bộ |
| Giải quyết xung đột | ✓ (quyết định) / ✗ (áp dụng) | Quyết định được lưu cục bộ và gửi đi khi có mạng |

## 7. Chức năng thiếu hoặc chưa hợp lý trong mockup (đã xử lý trong bản thật)

1. Các nút **Import/Export Excel** và **Export Excel BC sản lượng** chỉ hiện thông báo giả → bản thật làm thật (file `.xlsx`).
2. Các trường **vườn ở form Báo công** (cạo chính, tăng cây, bóc mủ, bôi KT) có trên giao diện nhưng **không được lưu** → bản thật lưu lại.
3. **Ghi chú phiếu Sổ mủ** có ô nhập nhưng không được lưu → bản thật lưu lại.
4. Bộ lọc "Tất cả tổ" ở danh sách nhân công không hoạt động → bản thật làm được.
5. ID phiếu và mã chuyến được tính từ dữ liệu trên một máy. Khi nhiều máy cùng làm offline sẽ bị **trùng số** → bản thật cấp số tạm khi offline, server cấp số chính thức (xem OFFLINE_SYNC.md).
6. Sửa sổ mủ có thể làm KL **nhỏ hơn phần đã ghép vào phiếu phát sinh** → bản thật chặn và báo lỗi.
7. Phiếu sổ mủ đã ghép một phần vào phiếu phát sinh mà đổi từ "Không có xe" sang có xe sẽ bị **tính giao 2 lần** → bản thật chặn.
8. Không có cách hủy một phiếu phát sinh tạo nhầm (chỉ có thể xóa cả phiếu sổ mủ gốc) → bản thật thêm **Xóa phiếu phát sinh** (mủ quay lại Mủ chờ xe). *(Cần xác nhận Q9.)*
9. Báo công không có nút xóa → bản thật thêm Xóa (cần quyền). *(Cần xác nhận Q3.)*
10. Mật khẩu và tài khoản lưu trên trình duyệt (ai cũng sửa được) → chuyển lên server; refresh token được mã hóa khi lưu trên máy.
11. Dashboard có KPI là hằng số → bản thật tính từ dữ liệu (Q12).

## 8. Điểm cần xác nhận (đang áp dụng giả định mặc định, có thể đổi)

| # | Câu hỏi | Giả định đang áp dụng |
|---|---|---|
| Q1 | Mockup bắt **Số phần cây không trùng trên toàn công ty**. Mỗi tổ đều có PC 1…62 nên điều này có vẻ sai. | Không trùng **trong cùng một tổ** (`unique(team, pc)`) |
| Q2 | Mã nhân viên của dữ liệu thật hiện là `T01-n` (không có công ty/CCCD). Có giữ mã cũ không? | Giữ nguyên mã cũ khi import. Mã mới theo `{TN/BR}-{CCCD}-{5 số}` |
| Q3 | Mỗi tổ có được lập **nhiều báo công trong cùng một ngày** không? Có được xóa báo công không? | **1 báo công / tổ / ngày.** Lập lần nữa = sửa. Admin và tổ trưởng được xóa |
| Q4 | "Tổng số PC" có tính các PC chưa có công nhân không? (mockup có tính) | Có tính, đúng như mockup |
| Q5 | **KL85 làm tròn đến kg nguyên** cho từng dòng (mockup dùng `Math.round`). Hiện tổng KL85 = tổng các dòng đã làm tròn. Có đúng không? | Giữ nguyên |
| Q6 | Mã chuyến của phiếu sổ mủ đếm theo (ngày, xe) trong sổ mủ, còn phiếu phát sinh đếm riêng trong phiếu giao nhận, nên **một xe có thể có hai "chuyến 1" trong cùng ngày**. | **Dùng chung một dãy số chuyến** cho (ngày, xe) cho cả hai loại phiếu |
| Q7 | Tổ của phiếu = tổ của công nhân dòng đầu. Admin nhập một phiếu lẫn công nhân nhiều tổ thì sao? | Cho phép lẫn tổ. Phiếu thuộc tổ của dòng đầu, đúng như mockup. Tài khoản tổ chỉ được chọn công nhân tổ mình |
| Q8 | Phiếu phát sinh có ngày = **ngày tạo** (hôm nay), không phải ngày của phiếu nguồn. | Giữ nguyên |
| Q9 | Có cho **xóa phiếu phát sinh** không? | Có (Admin và tổ của phiếu) |
| Q10 | Cột "Chế độ cạo" trong BC chấm công tháng ghi cứng `D3`. Lấy từ đâu? | Thêm trường **Chế độ cạo** cho mỗi nhân công, mặc định `D3` |
| Q11 | "Nhóm phụ trách": form cho chọn A–D, nhưng dữ liệu thật là tên người (`Nghĩa`, `Hùng`). | Lưu dạng văn bản tự do, có gợi ý A–D |
| Q12 | Dashboard không còn trên menu cuối. Có cần không? | Có, làm trang **Tổng quan** với số liệu thật, đặt ở đầu menu |
| Q13 | Admin chốt công với Tổ = "Tất cả": phiếu không thuộc tổ nào. | Giữ như mockup: phiếu "Tất cả tổ" là một nhóm riêng (`team = NULL`) |
| Q14 | Danh sách mã xe và danh sách tổ đang ghi cứng. | Thành danh mục trong database (seed từ mockup). Admin quản lý qua API |
| Q15 | Thời hạn phiên offline | 7 ngày kể từ lần xác thực online cuối (`OFFLINE_SESSION_DAYS`) |
| Q16 | Mỗi dòng (nhân viên, vườn) trong một phiếu sổ mủ có được lặp lại không? | Không. Mỗi cặp (nhân viên, vườn) chỉ có 1 dòng trong một phiếu |
| Q17 | Nút "Xác nhận giao nhận" có ở bản cũ nhưng đã bị bỏ ở bản cuối. | Không làm (theo bản cuối) |
