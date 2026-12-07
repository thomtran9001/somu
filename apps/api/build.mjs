// Đóng gói API thành 1 file ESM (dist/server.js) + thư mục migrations.
// Bundle cả dependency npm -> image runtime không cần node_modules.
import { build } from 'esbuild';
import { cpSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, 'dist');
rmSync(out, { recursive: true, force: true });

await build({
  entryPoints: [resolve(here, 'src/index.ts')],
  outfile: resolve(out, 'server.js'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  legalComments: 'none',
  // pg-native là tùy chọn của thư viện pg (không dùng)
  external: ['pg-native'],
  // Một số thư viện CommonJS cần require/__dirname khi chạy trong ESM
  banner: {
    js: [
      "import { createRequire as __cr } from 'node:module';",
      "import { fileURLToPath as __fu } from 'node:url';",
      "import { dirname as __dn } from 'node:path';",
      'const require = __cr(import.meta.url);',
      'const __filename = __fu(import.meta.url);',
      'const __dirname = __dn(__filename);',
    ].join('\n'),
  },
  logLevel: 'info',
});

cpSync(resolve(here, '../../packages/database/migrations'), resolve(out, 'migrations'), { recursive: true });
console.log('✔ dist/server.js + dist/migrations');
