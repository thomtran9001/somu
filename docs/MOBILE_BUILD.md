# Build ứng dụng Android / iOS (Capacitor)

App mobile đóng gói **chính bản PWA** (`apps/web/dist`) bên trong ứng dụng, nên mở được hoàn toàn khi không có mạng. Dữ liệu offline nằm trong IndexedDB của WebView, giống bản web. App dùng `HashRouter` và không đăng ký Service Worker (tài nguyên đã nằm sẵn trong app).

Cấu hình: `apps/mobile/capacitor.config.ts`

- `appId`: `vn.vrg.siemriep.fieldops`
- `appName`: `Siêm Riệp`
- Android: `androidScheme: https`, origin là `https://localhost`. iOS: origin là `capacitor://localhost`.

Máy chủ cần cho phép các origin này trong `CORS_ORIGINS` (mặc định đã có).

## Địa chỉ máy chủ

Chọn một trong hai cách:

- Build sẵn: `VITE_API_URL=https://caosu.example.com npm run build -w @cs/web`
- Hoặc để trống, người dùng nhập ở màn hình đăng nhập (nút **Máy chủ**). Giá trị này được lưu trên máy.

## Android (APK / AAB)

Yêu cầu: JDK 21, Android Studio (Android SDK 35+).

```bash
npm install
VITE_API_URL=https://caosu.example.com npm run build -w @cs/web
cd apps/mobile
npx cap sync android
# APK debug để cài thử:
cd android && ./gradlew assembleDebug        # -> app/build/outputs/apk/debug/app-debug.apk
# Bản phát hành (Google Play):
./gradlew bundleRelease                      # -> app/build/outputs/bundle/release/app-release.aab
```

Ký bản phát hành: tạo keystore (`keytool -genkey -v -keystore caosu.jks -alias caosu -keyalg RSA -keysize 2048 -validity 10000`), sau đó cấu hình `signingConfigs` trong `android/app/build.gradle`, hoặc dùng *Build > Generate Signed Bundle* trong Android Studio. Không commit keystore.

## iOS

Yêu cầu: macOS, Xcode 16+, tài khoản Apple Developer. Project dùng Swift Package Manager (không cần CocoaPods).

```bash
npm install
VITE_API_URL=https://caosu.example.com npm run build -w @cs/web
cd apps/mobile
npx cap sync ios
npx cap open ios         # mở Xcode: chọn Team, Bundle ID, rồi Product > Archive
```

## Icon và splash

Ảnh nguồn nằm ở `apps/mobile/resources/` (`icon.png`, `icon-foreground.png`). Sinh icon cho mọi kích thước:

```bash
cd apps/mobile && npx @capacitor/assets generate --iconBackgroundColor '#1f6b45' --splashBackgroundColor '#143d2b'
```

## Mỗi lần cập nhật giao diện

```bash
npm run build -w @cs/web && (cd apps/mobile && npx cap sync)
```

Sau đó build lại APK/IPA. App mobile không tự cập nhật như PWA; cần phát hành phiên bản mới.

## Trạng thái trong lần bàn giao này

- Đã tạo project `apps/mobile/android` và `apps/mobile/ios` (`npx cap add android`, `npx cap add ios` chạy thành công), và đã copy web assets vào project.
- **Chưa build APK hay IPA**: máy dùng để phát triển không có JDK/Android SDK, và iOS bắt buộc phải build trên macOS. Làm theo các bước ở trên trên máy có công cụ tương ứng.
