import { expect, test } from '@playwright/test';
import { randomPastDate, uiLogin, waitSynced } from './helpers';

test('Chốt công theo số phần cây (mặc định chọn tất cả) -> BC chấm công tháng; sửa phiếu không tạo phiếu mới', async ({ page }) => {
  await uiLogin(page);
  await page.goto('/attendance');
  const date = randomPastDate();
  await page.getByLabel('Ngày').fill(date);
  // Chọn đúng 1 loại công: Lát cạo bù, vườn D
  const row = page.locator('div.rounded-lg').filter({ hasText: 'Lát cạo bù' }).first();
  await row.getByRole('radio', { name: 'D' }).click();
  const picker = page.getByRole('button', { name: /Đã chọn \d+ phần cây/ }); // mặc định chọn tất cả phần cây của tổ
  await expect(picker).toBeVisible();
  const count = Number((await picker.innerText()).match(/\d+/)![0]);
  expect(count).toBeGreaterThan(20);
  await page.getByRole('button', { name: 'Chốt công' }).click();
  await expect(page.getByText(`Đã tạo phiếu Lát cạo bù 1/1: ${count} phần cây`)).toBeVisible();
  await expect(page.locator('p').filter({ hasText: /Lát cạo bù 1\/1/ })).toBeVisible(); // dòng giới hạn số phiếu
  const stat = page.locator('div.card').filter({ hasText: /^Lát cạo bù\s*\d+$/ });
  await expect(stat.locator('.text-xl')).toHaveText(String(count));

  // Giới hạn 1 phiếu/ngày: chọn lại cùng loại -> nạp phiếu cũ, nút "Cập nhật phiếu", bỏ chọn 1 phần cây
  await row.getByRole('radio', { name: 'D' }).click(); // bỏ chọn
  await row.getByRole('radio', { name: 'D' }).click(); // chọn lại -> nạp phiếu cũ
  await page.getByRole('button', { name: /Đã chọn/ }).click();
  await page.locator('label').filter({ has: page.locator('input[type=checkbox]') }).first().click();
  await page.getByRole('button', { name: 'Xong' }).click();
  await page.getByRole('button', { name: 'Cập nhật phiếu Lát cạo bù' }).click();
  await expect(page.getByText(`Đã cập nhật phiếu Lát cạo bù: ${count - 1} phần cây`)).toBeVisible();
  await expect(page.locator('p').filter({ hasText: /Lát cạo bù 1\/1/ })).toBeVisible();
  await waitSynced(page);

  // BC chấm công tháng hiển thị chữ vườn D ở cột B (Lát cạo bù) của ngày đó
  await page.goto('/reports/attendance-month');
  await page.getByLabel('Tháng').fill(date.slice(0, 7));
  const teamRow = page.locator('tr').filter({ hasText: /\d+ PC/ }).first();
  await expect(teamRow).toContainText(String(count - 1));
  await expect(page.locator('td', { hasText: /^D$/ }).first()).toBeVisible();
});

test('Xuất Excel BC sản lượng ngày', async ({ page }) => {
  await uiLogin(page);
  await page.goto('/reports/production-daily');
  await expect(page.getByRole('columnheader', { name: 'Vườn - Khối lượng các sọt' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Excel' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^bc-san-luong-\d{4}-\d{2}-\d{2}(-to-\w+)?\.xlsx$/);
  const path = await file.path();
  expect(path).toBeTruthy();
});

test('Admin: xuất Excel danh mục phần cây rồi nhập lại chính file đó (thay thế theo tổ, không tạo trùng)', async ({ page }) => {
  await uiLogin(page, 'admin', process.env.E2E_ADMIN_PASS ?? 'Admin@12345');
  await page.goto('/workers');
  await page.getByRole('combobox').first().selectOption('1');
  const before = await page.locator('tbody tr').count();
  expect(before).toBeGreaterThan(0);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Excel' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^so-phan-cay-\d{4}-\d{2}-\d{2}\.xlsx$/);
  const path = await file.path();

  await page.locator('input[type=file]').setInputFiles(path);
  await expect(page.getByText(new RegExp(`Đọc được ${before} dòng`))).toBeVisible();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText(`Đã import ${before} dòng phần cây`)).toBeVisible();
  await waitSynced(page);
  await expect(page.locator('tbody tr')).toHaveCount(before);
});
