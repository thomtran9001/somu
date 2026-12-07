// Sinh icon PWA/Android/iOS từ SVG bằng Chromium (Playwright). Chạy: npm run icons -w @cs/web
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/icons');
mkdirSync(out, { recursive: true });
const svg = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${pad ? 0 : 112}" fill="#1f6b45"/>
  <g transform="translate(256 ${pad ? 250 : 240}) scale(${pad ? 0.72 : 0.9})">
    <path d="M0-170c-70 70-120 140-120 210a120 120 0 0 0 240 0c0-70-50-140-120-210z" fill="#d8f3e3"/>
    <path d="M0-60v200M0 10l-46-40M0 60l52-46" stroke="#1f6b45" stroke-width="18" stroke-linecap="round" fill="none"/>
  </g>
  <text x="256" y="${pad ? 430 : 470}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="900" font-size="${pad ? 46 : 56}" fill="#ffffff">SIÊM RIỆP</text>
</svg>`;
const targets = [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['icon-maskable-512.png', 512, true],
  ['apple-touch-icon.png', 180, true],
];
// CHROMIUM_PATH: dùng Chromium có sẵn trên máy nếu không muốn tải bản mới
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage();
for (const [name, size, pad] of targets) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg(pad).replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.screenshot({ path: path.join(out, name), omitBackground: !pad, clip: { x: 0, y: 0, width: size, height: size } });
}
await browser.close();
console.log('✔ icons ->', out);
