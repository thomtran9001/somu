# Kiến trúc

```
 Điện thoại / máy tính (PWA hoặc app Capacitor)
 ┌───────────────────────────────────────────────────────────┐
 │ React UI ──đọc── useLiveQuery (Dexie) ◄──────────────┐    │
 │    │ ghi                                              │    │
 │    ▼                                                  │    │
 │ data/domain.ts (validate bằng @cs/shared)             │    │
 │    ▼                                                  │    │
 │ LocalRepo: 1 transaction IndexedDB =                  │    │
 │   bản ghi (_status=pending) + mutation vào outbox     │    │
 │    ▼                                                  │    │
 │ SyncEngine: ping /v1/health → push outbox → pull ─────┘    │
 │ Service Worker: chỉ cache app shell, KHÔNG cache /v1       │
 └──────────────┬────────────────────────────────────────────┘
                │ HTTPS (reverse proxy) → Nginx /v1 → API
 ┌──────────────▼────────────────────────────────────────────┐
 │ Fastify /v1: auth (JWT + refresh xoay vòng), RBAC + phạm vi tổ
 │ /sync/push: idempotency (sync_operations), optimistic concurrency
 │             (version), quy tắc nghiệp vụ, cấp số chính thức
 │ /sync/pull: nhật ký thay đổi sync_changes (cursor), tombstone
 └──────────────┬────────────────────────────────────────────┘
                ▼
          PostgreSQL 16 (ràng buộc unique/check/FK, soft delete, audit_logs)
```

## Nguyên tắc

1. **Một nguồn công thức.** Toàn bộ công thức và validation (SL báo công, KL100/KL85, mã nhân viên, ID phiếu, mã chuyến, phân bổ FIFO, mủ chờ xe) nằm ở `packages/shared`. Client và server dùng chung mã này. Server **tính lại và từ chối** dữ liệu sai công thức, nên không tin client.
2. **Local-first.** UI chỉ đọc và ghi IndexedDB, không chờ mạng. Server là nguồn dữ liệu chính thức sau khi đồng bộ.
3. **Aggregate.** Đơn vị đồng bộ là aggregate: phiếu sổ mủ cùng các dòng, phiếu chốt công cùng danh sách nhân viên, phiếu phát sinh cùng các dòng. Server lưu dạng chuẩn hóa (bảng cha và bảng con).
4. **Không last-write-wins.** Mỗi mutation mang `baseVersion`. Nếu lệch version, server ghi `sync_conflicts` và người dùng chọn bản giữ lại.
5. **Phân quyền ở server.** Pull chỉ trả dữ liệu trong phạm vi tổ của người dùng. Push kiểm tra quyền và tổ của cả bản cũ lẫn bản mới.

## Thành phần

| Thư mục | Vai trò |
|---|---|
| `packages/shared` | `calc.ts` (công thức), `schemas.ts` (Zod), `permissions.ts` (RBAC, phạm vi tổ, `scopeKey`), `sync.ts` (giao thức), `i18n.ts` (VI/KM) |
| `packages/database` | `schema.ts` (Drizzle), `migrations/` (SQL), `seed/` (danh mục, tài khoản, 62 nhân công) |
| `packages/sync-engine` | `local-db.ts` (Dexie), `repo.ts` (ghi cục bộ + outbox, gộp mutation, giải quyết xung đột), `dexie-store.ts` (áp dụng kết quả push/pull), `engine.ts` (lịch đồng bộ, backoff), `http.ts` (timeout, tự refresh token, phân loại lỗi) |
| `apps/api` | `routes/` (auth, users, sync, data), `sync/` (push, pull, handlers từng entity, numbering, records), `lib/` (auth, errors) |
| `apps/web` | `lib/services.ts` (khởi tạo DB/engine/phiên), `data/domain.ts` (thao tác nghiệp vụ), `pages/` (các màn hình), `components/` |
| `apps/mobile` | Capacitor: đóng gói `apps/web/dist` vào APK/IPA |

## Phiên đăng nhập

- Lần đăng nhập đầu tiên **bắt buộc có mạng**. Server trả access token (15 phút) và refresh token (30 ngày, xoay vòng mỗi lần dùng).
- Access token chỉ nằm trong bộ nhớ. Refresh token được mã hóa AES-GCM bằng khóa WebCrypto **không xuất được** (non-extractable), lưu trong IndexedDB (`lib/secure.ts`).
- Mở app khi offline: được làm việc nếu `lần xác thực online cuối + OFFLINE_SESSION_DAYS` (mặc định 7 ngày) chưa hết hạn.
- Server tăng `token_version` khi đổi quyền/tổ, khóa tài khoản, đặt lại hay đổi mật khẩu, nên token cũ mất hiệu lực ngay. Khi có mạng, thiết bị phải đăng nhập lại. Dữ liệu chưa đồng bộ vẫn được giữ và gửi đi sau khi đăng nhập lại.
- Đổi phạm vi quyền (`scopeKey` khác): client xóa dữ liệu đã tải về (vẫn giữ outbox) và tải lại theo phạm vi mới.
- Đăng xuất: cảnh báo nếu còn dữ liệu chưa đồng bộ, thu hồi phiên ở server, xóa toàn bộ IndexedDB.
- Có tài khoản khác đăng nhập trên máy đang còn dữ liệu chưa đồng bộ của người trước: app chặn lại, trừ khi người dùng xác nhận xóa.

## Bảo mật

- Mật khẩu băm bằng scrypt (N=16384, r=8, p=1, salt 16 byte), không lưu plaintext ở đâu cả.
- Giới hạn đăng nhập theo IP (`LOGIN_RATE_LIMIT`/phút). Đăng nhập sai tài khoản và sai mật khẩu trả cùng một thông báo, và vẫn băm giả để không lộ tài khoản qua thời gian phản hồi.
- Helmet, CORS whitelist (`CORS_ORIGINS`), `Cache-Control: no-store` cho API. Service Worker không cache `/v1`.
- Nhật ký `audit_logs` ghi mọi thao tác ghi dữ liệu, quản lý tài khoản và giải quyết xung đột.
- Image API chạy bằng user `node`, không chứa mã nguồn hay node_modules. Nginx chạy không cần root.
