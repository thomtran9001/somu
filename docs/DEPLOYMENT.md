# Triển khai

## 1. Yêu cầu

- Máy chủ Linux có Docker và Docker Compose v2. Tối thiểu 2 vCPU, 2 GB RAM, 20 GB ổ đĩa.
- Tên miền trỏ về máy chủ (cần HTTPS để PWA cài được và Service Worker hoạt động).

## 2. Cấu hình

```bash
git clone <repo> caosu && cd caosu
cp .env.example .env
openssl rand -base64 48      # dán vào JWT_SECRET
```

| Biến | Bắt buộc | Mô tả |
|---|---|---|
| `POSTGRES_PASSWORD` | ✓ | Mật khẩu PostgreSQL |
| `JWT_SECRET` | ✓ | ≥ 32 ký tự ngẫu nhiên. Đổi giá trị này sẽ đăng xuất mọi thiết bị |
| `SEED_ADMIN_PASSWORD` | | Mật khẩu ban đầu của `admin`. Bỏ trống thì tạo Admin trên màn hình đăng nhập |
| `WEB_PORT` | | Cổng Nginx (mặc định 8080) |
| `CORS_ORIGINS` | | Origin của app mobile: `capacitor://localhost,https://localhost` |
| `OFFLINE_SESSION_DAYS` | | Số ngày được làm việc offline kể từ lần xác thực online cuối (mặc định 7) |
| `ACCESS_TOKEN_TTL`, `REFRESH_TOKEN_DAYS` | | `15m`, `30` |
| `LOGIN_RATE_LIMIT` | | Số lần đăng nhập mỗi phút trên một IP (mặc định 10) |
| `SEED_DEMO_ACCOUNTS` | | **Để 0 khi chạy thật** |
| `TZ` | | `Asia/Phnom_Penh` |

## 3. Khởi động

```bash
docker compose up -d --build
docker compose ps            # db, api, web đều healthy
docker compose logs -f api
```

API tự chạy migration và seed khi khởi động (`RUN_MIGRATIONS=1`). Đăng nhập bằng `admin`, **đổi mật khẩu ngay**, tạo tài khoản cho các tổ (Quản lý tài khoản), rồi đặt `SEED_ADMIN_PASSWORD=` (trống) trong `.env`.

## 4. HTTPS và reverse proxy

Container `web` (Nginx) phục vụ PWA ở cổng 8080 và chuyển `/v1` vào API. Đặt một reverse proxy có HTTPS phía trước. Ví dụ dùng **Caddy** (tự xin chứng chỉ Let's Encrypt):

```caddyfile
caosu.example.com {
    encode gzip
    reverse_proxy 127.0.0.1:8080
    header Strict-Transport-Security "max-age=31536000"
}
```

Hoặc Nginx của máy chủ:

```nginx
server {
    listen 443 ssl http2;
    server_name caosu.example.com;
    ssl_certificate     /etc/letsencrypt/live/caosu.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/caosu.example.com/privkey.pem;
    add_header Strict-Transport-Security "max-age=31536000" always;
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }
}
server { listen 80; server_name caosu.example.com; return 301 https://$host$request_uri; }
```

Khi đặt reverse proxy trên cùng máy, đổi phần `ports` của `web` thành `"127.0.0.1:8080:8080"` để không mở cổng 8080 ra ngoài. PostgreSQL chỉ lắng nghe `127.0.0.1`.

## 5. Sao lưu và khôi phục

**Sao lưu** (nên chạy cron hằng ngày, giữ bản sao ở máy khác):

```bash
mkdir -p backups
docker compose exec -T db pg_dump -U caosu -d caosu -Fc > backups/caosu-$(date +%F-%H%M).dump
# giữ 30 ngày
find backups -name 'caosu-*.dump' -mtime +30 -delete
```

Ví dụ crontab: `0 2 * * * cd /opt/caosu && ./backup.sh` (đặt các lệnh trên vào `backup.sh`).

**Khôi phục**:

```bash
docker compose stop api web
docker compose exec -T db dropdb -U caosu --if-exists caosu
docker compose exec -T db createdb -U caosu caosu
docker compose exec -T db pg_restore -U caosu -d caosu --no-owner < backups/caosu-YYYY-MM-DD-HHMM.dump
docker compose start api web
```

Sau khi khôi phục về một thời điểm cũ, các thiết bị vẫn còn dữ liệu chưa đồng bộ sẽ gửi lại khi có mạng. Bản ghi đã có trên server được bảo vệ bằng version, nên chỗ nào lệch sẽ thành xung đột để người dùng chọn, không bị ghi đè âm thầm.

## 6. Cập nhật phiên bản

```bash
git pull
docker compose up -d --build     # migration mới tự chạy khi API khởi động
```

Người dùng PWA thấy thông báo "Đã có phiên bản mới" và bấm Cập nhật. Dữ liệu chưa đồng bộ nằm trong IndexedDB nên không bị ảnh hưởng.

## 7. Giám sát

- `GET /v1/health` (API) và `GET /healthz` (Nginx) dùng cho uptime monitor.
- Log API dạng JSON (pino) ra stdout: `docker compose logs api`. Token và mật khẩu đã được ẩn (redact).
- Nhật ký nghiệp vụ nằm trong bảng `audit_logs` (`GET /v1/audit-logs`, quyền Admin).

## 8. Kiểm tra bảo mật trước khi chạy thật

- [ ] `JWT_SECRET` và `POSTGRES_PASSWORD` ngẫu nhiên, không commit `.env`
- [ ] `SEED_DEMO_ACCOUNTS=0`; đã đổi mật khẩu `admin`
- [ ] Chỉ mở cổng 443 (và 80 để chuyển hướng); PostgreSQL không mở ra ngoài
- [ ] Sao lưu tự động đã chạy thử và khôi phục thử thành công
