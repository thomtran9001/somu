import { expect, test } from '@playwright/test';
import { uiLogin } from './helpers';

test('Điện thoại: thanh điều hướng dưới đáy, không tràn ngang, ô nhập đủ lớn', async ({ page }) => {
  await uiLogin(page);
  const nav = page.locator('nav.fixed');
  for (const name of ['Báo công', 'Chốt công', 'Sổ mủ', 'Mủ chờ xe', 'Phiếu giao nhận']) await expect(nav.getByRole('link', { name })).toBeVisible();

  for (const path of ['/', '/work-reports', '/attendance', '/weighing', '/waiting', '/delivery']) {
    await page.goto(path);
    await expect(page.locator('main')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `tràn ngang ở ${path}`).toBeLessThanOrEqual(1);
  }

  // Ô nhập >= 16px (iOS không tự phóng to) và vùng chạm >= 44px
  await page.goto('/work-reports');
  const box = await page.getByLabel('Số PC vắng').boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  const fontSize = await page.getByLabel('Số PC vắng').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(fontSize).toBeGreaterThanOrEqual(16);

  // Menu ngăn kéo mở được các chức năng khác
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('link', { name: 'BC chấm công tháng' }).click();
  await expect(page.getByRole('heading', { name: 'BC chấm công tháng' })).toBeVisible();
});
