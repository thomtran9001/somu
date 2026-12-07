import type { CapacitorConfig } from '@capacitor/cli';

/**
 * App Android/iOS dùng chính bản build PWA (apps/web/dist) đóng gói bên trong ứng dụng
 * -> mở được hoàn toàn khi không có mạng. API gọi tới máy chủ cấu hình lúc build (VITE_API_URL)
 * hoặc nhập ở màn hình đăng nhập.
 */
const config: CapacitorConfig = {
  appId: 'vn.vrg.siemriep.fieldops',
  appName: 'Siêm Riệp',
  webDir: '../web/dist',
  server: {
    androidScheme: 'https',
    iosScheme: 'capacitor',
  },
  android: {
    allowMixedContent: false,
  },
  plugins: {
    SplashScreen: { launchShowDuration: 800, backgroundColor: '#143d2b', showSpinner: false },
    StatusBar: { backgroundColor: '#1f6b45', style: 'DARK' },
  },
};

export default config;
