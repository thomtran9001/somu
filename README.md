# Cổng Siêm Riệp — Field Operation App

Ứng dụng vận hành vườn cao su cho Công ty Tây Ninh Siêm Riệp, xây từ mockup `Rubber Siêm Riệp - Field Operation App.html`. Dùng để khai báo số phần cây, báo công, chốt công, ghi sổ mủ, xử lý mủ chờ xe và phiếu phát sinh, lập phiếu giao nhận, đo DRC, và xem báo cáo ngày/tháng. Bản hiện tại theo mockup V21 (`docs/mockup/mockup.html`).

**Offline-First.** Mọi thao tác nghiệp vụ được ghi vào IndexedDB trên máy, kèm hàng đợi đồng bộ trong cùng một transaction. App tự đồng bộ hai chiều với máy chủ khi có mạng: có phát hiện xung đột, chống trùng, và không mất dữ liệu khi tắt app hay mất mạng.

| Thành phần | Công nghệ |
|---|---|
| Web / PWA | React 19, Vite, TypeScript, Tailwind v4, TanStack Query, React Hook Form + Zod, Dexie (IndexedDB), vite-plugin-pwa |
| Backend | Node 22, Fastify 5, REST API có version (`/v1`), Zod, JWT + refresh token xoay vòng, RBAC |
| Database | PostgreSQL 16, Drizzle ORM + migration SQL |
| Mobile | Capacitor 9 (Android, iOS) đóng gói chính bản PWA |
| Triển khai | Docker Compose: PostgreSQL + API + Nginx; HTTPS ở reverse proxy phía trước |

## Chạy nhanh bằng Docker

```bash
cp .env.example .env          # đặt POSTGRES_PASSWORD, JWT_SECRET (>= 32 ký tự), SEED_ADMIN_PASSWORD
docker compose up -d --build  # db -> api (tự migrate + seed) -> web
# mở http://localhost:8080 — đăng nhập: admin / <SEED_ADMIN_PASSWORD>, đổi mật khẩu ngay
```

Lần đầu khởi động, API tự tạo bảng, danh mục (tổ, mã xe, công ty, vai trò, quyền), tài khoản `admin` và danh mục số phần cây Tổ 1 lấy từ mockup (76 PC). Seed chỉ thêm danh mục khi bảng còn trống. Nếu không đặt `SEED_ADMIN_PASSWORD`, màn hình đăng nhập sẽ cho tạo Admin đầu tiên.

> Docker Desktop trên Windows: nếu `docker compose build` báo `additional privileges requested`, đặt `COMPOSE_BAKE=false` hoặc build từng image: `docker build -f docker/api.Dockerfile -t caosu-api .` và `docker build -f docker/web.Dockerfile -t caosu-web .`, rồi chạy `docker compose up -d --no-build`.

## Phát triển

```bash
npm install
docker compose up -d db                    # PostgreSQL ở 127.0.0.1:${DB_PORT}
# tạo .env.local (DATABASE_URL, JWT_SECRET, RUN_MIGRATIONS=1, SEED_ADMIN_PASSWORD...)
npm run dev:api                            # http://127.0.0.1:3000
npm run dev:web                            # http://localhost:5173 (proxy /v1 -> API)
```

Mẫu `.env.local`:

```
DATABASE_URL=postgres://caosu:<POSTGRES_PASSWORD>@127.0.0.1:55432/caosu
JWT_SECRET=<chuỗi ngẫu nhiên >= 32 ký tự>
RUN_MIGRATIONS=1
SEED_ADMIN_PASSWORD=Admin@12345
SEED_DEMO_ACCOUNTS=1
SEED_TEAM_PASSWORD=Team@12345
```

## Kiểm thử

```bash
npm run typecheck                                   # mọi workspace
(cd packages/shared && npx vitest run)              # công thức nghiệp vụ
(cd apps/api && npx vitest run)                     # API + PostgreSQL thật
(cd packages/sync-engine && npx vitest run)         # offline/sync end-to-end với API thật
E2E_BASE_URL=http://localhost:8080 npm run test:e2e # Playwright trên stack Docker (cần SEED_DEMO_ACCOUNTS=1)
```

Kết quả lần chạy gần nhất: [docs/TEST_REPORT.md](docs/TEST_REPORT.md).

## Cấu trúc

```
apps/
  web/        PWA React (giao diện, IndexedDB, đồng bộ)
  api/        Fastify REST API (/v1), build ra 1 file dist/server.js
  mobile/     Capacitor: project android/ và ios/
packages/
  shared/     công thức nghiệp vụ, schema Zod, phân quyền, giao thức sync (dùng chung client + server)
  database/   schema Drizzle, migrations, seed
  sync-engine/ outbox, engine đồng bộ, Dexie store, HTTP client
docker/       Dockerfile API/Web, cấu hình Nginx
docs/         tài liệu
tests/e2e/    Playwright
```

## Tài liệu

| Tài liệu | Nội dung |
|---|---|
| [MOCKUP_ANALYSIS](docs/MOCKUP_ANALYSIS.md) | Phân tích mockup, công thức, điểm cần xác nhận (Q1–Q17) |
| [MOCKUP_V21_CHANGES](docs/MOCKUP_V21_CHANGES.md) | Thay đổi của mockup V21, cách áp dụng, điểm cần xác nhận mới |
| [FEATURE_CHECKLIST](docs/FEATURE_CHECKLIST.md) | Đối chiếu từng chức năng của mockup với bản thật |
| [ARCHITECTURE](docs/ARCHITECTURE.md) | Kiến trúc tổng thể |
| [DATABASE](docs/DATABASE.md) | Bảng, ràng buộc, migration, seed |
| [API](docs/API.md) | Endpoint REST |
| [OFFLINE_SYNC](docs/OFFLINE_SYNC.md) | Cơ chế offline, đồng bộ, xung đột, chống trùng |
| [DEPLOYMENT](docs/DEPLOYMENT.md) | Triển khai, HTTPS, sao lưu/khôi phục |
| [MOBILE_BUILD](docs/MOBILE_BUILD.md) | Build APK/AAB Android và iOS |
| [TEST_REPORT](docs/TEST_REPORT.md) | Kết quả kiểm thử thực tế |
