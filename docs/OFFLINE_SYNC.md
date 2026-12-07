# Offline-First và đồng bộ

## 1. Ghi dữ liệu (Local First)

Mọi thao tác ghi (`apps/web/src/data/domain.ts` → `LocalRepo.apply`) chạy trong **một transaction IndexedDB**:

1. Validate bằng schema dùng chung (`@cs/shared`): sai công thức hay thiếu dữ liệu thì báo lỗi ngay, kể cả khi offline.
2. Ghi bản ghi vào bảng cục bộ với `_status = pending`. Bản ghi chưa từng lên server có `_status = local_only`.
3. Thêm mutation vào `outbox` (sync_queue) với `mutationId` (UUID, khóa idempotency) và `baseVersion`.

Vì bản ghi và mutation cùng commit hoặc cùng rollback, sẽ không có bản ghi mà thiếu mutation, cũng không có mutation mà thiếu bản ghi. Tắt app, khởi động lại máy hay hết pin sau khi màn hình báo "Đã lưu" đều không làm mất dữ liệu. App còn xin `navigator.storage.persist()` để trình duyệt không tự xóa IndexedDB khi thiếu dung lượng.

**Gộp mutation.** Sửa nhiều lần một bản ghi chưa gửi thì chỉ giữ một mutation, với payload mới nhất và `mutationId` mới. Mutation **đang gửi** (đã thử ít nhất một lần) thì không bị gộp, vì server có thể đã nhận nó. Xóa một bản ghi chưa từng lên server thì xóa luôn mutation, không gửi gì.

## 2. Trạng thái

| `_status` | Ý nghĩa |
|---|---|
| `local_only` | Mới tạo trên máy, chưa từng lên server |
| `pending` | Có thay đổi chờ gửi |
| `syncing` | Đang gửi |
| `synced` | Trùng với server |
| `failed` | Server từ chối (dữ liệu hoặc quy tắc), cần người dùng xử lý |
| `conflict` | Xung đột, cần người dùng chọn |

Giao diện hiện trạng thái trên từng dòng và trên chỉ báo đồng bộ ở thanh trên cùng. Trang **Đồng bộ** liệt kê hàng đợi, lỗi và xung đột.

## 3. Khi nào đồng bộ

`SyncEngine` (`packages/sync-engine/src/engine.ts`):

- **Kích hoạt** khi mở app, có sự kiện `online`, app được focus hoặc hiện lại (`visibilitychange`), 400 ms sau mỗi thay đổi cục bộ (debounce), mỗi 30 giây, và khi bấm "Đồng bộ ngay".
- **Kiểm tra kết nối thật.** Trước mỗi lượt, engine gọi `GET /v1/health` có timeout. Không dựa vào `navigator.onLine`, vì wifi có thể không có internet hoặc rơi vào captive portal.
- **Thứ tự** mỗi lượt: push toàn bộ outbox (theo `seq`, mỗi lô tối đa 200), rồi pull đến hết.
- **Lỗi mạng hay lỗi 5xx**: mutation quay về `pending` với backoff lũy thừa `min(5 phút, 2s × 2^(n−1))` cộng jitter.
- **App bị tắt khi đang gửi**: lần mở sau, các mục `syncing` được đưa về `pending` (`resetSyncing`). Server dựa vào idempotency nên không tạo trùng.
- **Token hết hạn hoặc bị thu hồi**: engine dừng và yêu cầu đăng nhập lại. Outbox vẫn được giữ.

## 4. Chống trùng dữ liệu

| Tình huống | Cơ chế |
|---|---|
| Gửi lại sau khi mất response | Server lưu `sync_operations(mutation_id)`. Gặp lại mutation đã xử lý thì trả lại kết quả cũ (`duplicate: true`), không áp dụng lần nữa |
| Hai request cùng một mutation chạy song song | Kiểm tra `sync_operations` lần hai **sau khi lấy advisory lock**, cộng với PK `mutation_id` |
| Tạo cùng một bản ghi hai lần | ID là UUID do client sinh. Upsert theo ID |
| Hai máy cùng tạo báo công một (tổ, ngày) hoặc cùng chốt công một (ngày, tổ, loại công) | Kiểm tra khóa nghiệp vụ trước khi ghi, sinh xung đột `duplicate_key`. Unique index trong DB là lớp bảo vệ cuối |
| Hai máy offline cùng đề xuất ID phiếu `1-041226-001` hoặc cùng mã chuyến | Client chỉ đề xuất **số tạm** (hiện nhãn "số tạm"). Server giữ số nếu còn trống, ngược lại cấp số tiếp theo trong transaction đang giữ lock. Client nhận số chính thức qua `record` |

## 5. Phát hiện xung đột (optimistic concurrency)

Mỗi bản ghi có `version`. Mutation gửi kèm `baseVersion`, tức version mà máy đã dựa vào khi sửa:

- `baseVersion == version` trên server: áp dụng, `version + 1`.
- Khác nhau: **không ghi đè**. Server tạo `sync_conflicts` và trả về `conflict` kèm bản server.
- Bản ghi đã bị xóa trên server: xung đột loại `deleted`.

**Không có last-write-wins tự động.** Trang **Đồng bộ** hiện bảng so sánh từng trường (bản trên máy và bản trên server, tô màu chỗ khác), với các lựa chọn:

- **Giữ bản máy chủ**: bỏ thay đổi trên máy, nhận bản server.
- **Giữ bản của tôi**: gửi lại với `force: true` dựa trên version mới nhất, dùng `mutationId` mới. Với `duplicate_key`, bản của máy được ghi lên bản ghi đang có trên server (cùng tổ, ngày, loại).

Cả hai lựa chọn đều cần quyền `conflicts.resolve` và được ghi vào audit log. Sau khi một mutation được áp dụng, các mutation sau của cùng bản ghi được **rebase** sang version mới, nên thiết bị không tự xung đột với chính mình.

Mutation bị `rejected` (ví dụ phân bổ vượt KL còn lại vì máy khác đã ghép trước) hiện trong mục "Bị máy chủ từ chối". Người dùng chọn **Thử lại** (sau khi đã sửa nguyên nhân) hoặc **Bỏ thay đổi** (khôi phục bản server).

## 6. Pull hai chiều có cursor

- Mỗi lần ghi, server thêm một dòng vào `sync_changes(seq bigserial, entity, entity_id, team_codes[])` **trong cùng transaction**. Transaction ghi được tuần tự hóa bằng `pg_advisory_xact_lock`, nên `seq` commit theo đúng thứ tự và cursor không bỏ sót.
- `GET /v1/sync/pull?cursor=N&limit=M`: lấy các thay đổi có `seq > N` thuộc tổ của người dùng, gộp lại theo bản ghi (chỉ trả bản mới nhất), phân trang theo `hasMore`. Client áp dụng mỗi trang và lưu cursor trong **cùng một transaction**.
- **Tombstone**: bản ghi bị xóa hoặc chuyển sang tổ khác được trả về với `data: null`, và client xóa bản cục bộ. `team_codes` chứa cả tổ cũ và tổ mới.
- Client **không ghi đè** bản cục bộ đang có thay đổi chờ gửi bằng dữ liệu pull. Chỉ cập nhật `_server` để dùng khi so sánh.
- **Đổi phạm vi quyền**: pull trả `scopeKey` mới, client xóa dữ liệu đã tải (giữ outbox), đặt cursor về 0 và tải lại.

## 7. Quy tắc nghiệp vụ được server bảo vệ

- Công thức SL báo công, KL100 = Σ sọt, KL85 = round(KL100 × 85 / 100), số sọt: server tính lại, từ chối nếu sai.
- Tài khoản tổ chỉ ghi được dữ liệu của tổ mình, và chỉ chọn được công nhân tổ mình.
- Sửa sổ mủ không được làm KL nhỏ hơn phần đã ghép vào phiếu phát sinh, không đổi hay xóa dòng đã ghép, không đổi sang có xe khi đã ghép một phần.
- Phiếu phát sinh không được phân bổ vượt KL còn lại. Nguồn phải là phiếu "Không có xe".
- Xóa phiếu sổ mủ: xóa các dòng lấy từ nó trong phiếu phát sinh, và phiếu phát sinh không còn dòng nào cũng bị xóa. Trên máy, thay đổi này được hiển thị ngay, server xử lý dây chuyền khi nhận lệnh xóa.
- (V21) Số phiếu báo công / chốt công mỗi ngày theo Cấu hình; Nhóm trưởng không ghi được báo công, chốt công.
- (V21) Phiếu đo DRC: công thức, hạn sửa theo ngày, phiếu giao nhận có xe và đúng ngày; máy chủ cấp lần đo. Phiếu đo DRC chỉ đồng bộ về tài khoản xem mọi tổ (Admin, KHĐT).

### Kiểm tra chỉ ở thiết bị (V21)

- **Khung giờ báo công / chốt công**: kiểm tra theo giờ của thiết bị lúc bấm Lưu, để phiếu nhập offline trong giờ vẫn đồng bộ được khi có mạng muộn hơn. Cấu hình được tải cùng danh mục và lưu trên máy nên vẫn áp dụng khi offline.
- **Phạm vi PC** của Tổ trưởng / Nhóm trưởng ở Sổ mủ: chỉ lọc danh sách trên giao diện.

## 8. Chức năng cần mạng

Đăng nhập lần đầu, tạo Admin, quản lý tài khoản, lưu Cấu hình, đổi mật khẩu, cấp số phiếu chính thức, và áp dụng quyết định giải quyết xung đột lên server. Mọi chức năng nhập liệu, xem báo cáo, in phiếu và xuất/nhập Excel đều làm được khi offline.

## 9. Service Worker

- Chỉ precache app shell (HTML, JS, CSS, icon, thư viện Excel). Không bao giờ cache `/v1` (NetworkOnly và navigateFallbackDenylist).
- `registerType: 'prompt'`: có bản mới thì hỏi người dùng, không tự tải lại trang giữa lúc đang nhập liệu.
