import { expect, test } from '@playwright/test';
import { randomPastDate, TEAM_PASS, uiLogin, waitSynced } from './helpers';
import { adminRequest } from './settings-setup';

/** Tính năng mới của mockup V21: khung giờ, số phiếu/ngày, Nhóm trưởng, phiếu đo DRC. */
test.describe('Mockup V21', () => {
  test('Khóa giờ: ngoài khung giờ tài khoản tổ không lưu được báo công', async ({ page, baseURL }) => {
    const { ctx, headers } = await adminRequest(baseURL!);
    const before = await (await ctx.get('/v1/settings', { headers })).json();
    // Khung giờ mở = 2 giờ tới -> hiện tại đang KHÓA
    const now = new Date();
    const hh = (h: number) => `${String((now.getHours() + h) % 24).padStart(2, '0')}:00`;
    try {
      const put = await ctx.put('/v1/settings', { headers, data: { ...before, lock: { enabled: true, windows: [{ from: hh(2), to: hh(3) }] } } });
      expect(put.ok(), await put.text()).toBeTruthy();

      await uiLogin(page);
      await page.goto('/work-reports');
      await expect(page.getByRole('status').filter({ hasText: 'Khung giờ báo công / chốt công' })).toContainText('KHÓA');
      await page.getByLabel('Ngày').fill(randomPastDate());
      await page.getByRole('group', { name: /Vườn cạo chính/ }).getByRole('radio', { name: 'A' }).click();
      await page.getByRole('button', { name: 'Lưu báo công' }).click();
      await expect(page.getByText(/Quá giờ báo công: hiện không được lưu phiếu/)).toBeVisible();
    } finally {
      await ctx.put('/v1/settings', { headers, data: before });
      await ctx.dispose();
    }
  });

  test('Cấu hình số phiếu/ngày: Tổ 1 được 2 báo công/ngày, phiếu thứ 3 bị chặn', async ({ browser, baseURL }) => {
    const admin = await browser.newContext();
    const ap = await admin.newPage();
    await uiLogin(ap, 'admin', process.env.E2E_ADMIN_PASS ?? 'Admin@12345');
    await ap.goto('/settings');
    await ap.getByLabel('Tổ 1 · Báo công').fill('2');
    await ap.getByRole('button', { name: 'Lưu cấu hình' }).click();
    await expect(ap.getByText('Đã lưu cấu hình')).toBeVisible();
    // Kiểm tra dữ liệu không hợp lệ
    await ap.getByLabel('Mặc định · Báo công').fill('');
    await ap.getByRole('button', { name: 'Lưu cấu hình' }).click();
    await expect(ap.getByText('Dòng Mặc định phải có đủ số phiếu')).toBeVisible();

    const team = await browser.newContext();
    const page = await team.newPage();
    try {
      await uiLogin(page);
      await page.goto('/work-reports');
      await waitSynced(page);
      const date = randomPastDate();
      await page.getByLabel('Ngày').fill(date);
      await page.getByRole('group', { name: /Vườn cạo chính/ }).getByRole('radio', { name: 'A' }).click();
      await page.getByRole('button', { name: 'Lưu báo công' }).click();
      await expect(page.getByText(/Đã lưu báo công Tổ 1 \(1\/2 phiếu/)).toBeVisible();

      await page.getByLabel('Phiếu báo công').selectOption('new');
      await page.getByRole('group', { name: /Vườn cạo chính/ }).getByRole('radio', { name: 'B' }).click();
      await page.getByRole('button', { name: 'Lưu báo công' }).click();
      await expect(page.getByText(/Đã lưu báo công Tổ 1 \(2\/2 phiếu/)).toBeVisible();

      await page.getByLabel('Phiếu báo công').selectOption('new');
      await page.getByRole('group', { name: /Vườn cạo chính/ }).getByRole('radio', { name: 'C' }).click();
      await page.getByRole('button', { name: 'Lưu báo công' }).click();
      await expect(page.getByText('Đã tạo báo công trong ngày')).toBeVisible();
      await waitSynced(page);
    } finally {
      const { ctx, headers } = await adminRequest(baseURL!);
      const cur = await (await ctx.get('/v1/settings', { headers })).json();
      await ctx.put('/v1/settings', { headers, data: { ...cur, quota: { default: { report: 1, main: 1, increase: 1, return: 1 }, teams: {} } } });
      await ctx.dispose();
      await admin.close();
      await team.close();
    }
  });

  test('Nhóm trưởng: chỉ nhập sản lượng, chỉ thấy phần cây trong phạm vi PC 31+', async ({ page }) => {
    await uiLogin(page, 'to1nt', TEAM_PASS);
    await expect(page.getByRole('link', { name: 'Sổ mủ' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Báo công' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Chốt công' })).toHaveCount(0);
    await page.goto('/work-reports');
    await expect(page.getByText('Bạn không có quyền truy cập chức năng này.')).toBeVisible();

    await page.goto('/weighing');
    const first = page.getByLabel('Số phần cây').first();
    await expect(first).toBeVisible();
    const labels = await first.locator('option').allInnerTexts();
    const pcs = labels.map((l) => Number(l.match(/Phần cây số (\d+)/)?.[1])).filter((n) => Number.isFinite(n));
    expect(pcs.length).toBeGreaterThan(0);
    expect(Math.min(...pcs)).toBeGreaterThanOrEqual(31);
  });

  test('Phòng KHĐT: phiếu đo DRC cho phiếu giao nhận hôm nay, DRC tự tính và DRC tổ', async ({ browser }) => {
    // Tổ 1 tạo phiếu sổ mủ có xe (= phiếu giao nhận thường)
    const team = await browser.newContext();
    const tp = await team.newPage();
    await uiLogin(tp);
    await tp.goto('/weighing');
    await waitSynced(tp);
    await tp.getByLabel('Mã xe').first().selectOption('R006');
    const rows = tp.locator('div.rounded-xl').filter({ has: tp.getByLabel('Số phần cây') });
    await rows.nth(3).getByRole('button', { name: 'B', exact: true }).click();
    await rows.nth(3).getByLabel('Khối lượng các sọt').fill('25;25');
    await tp.getByRole('button', { name: 'Lưu sổ mủ' }).click();
    await expect(tp.getByText(/Đã lưu sổ mủ T01-/)).toBeVisible();
    await waitSynced(tp);
    const code = (await tp.locator('tbody tr').filter({ hasText: 'R006' }).first().locator('td').nth(2).innerText()).split(/\s/)[0];
    await team.close();

    const st = await browser.newContext();
    const page = await st.newPage();
    await uiLogin(page, 'khdt', TEAM_PASS);
    await expect(page).toHaveURL(/\/drc$/);
    await waitSynced(page);
    await page.getByRole('button', { name: '+ Phiếu đo DRC' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Ngày *')).toHaveAttribute('readonly', '');
    await dialog.getByLabel('Mã mẫu *').selectOption('1');
    await dialog.getByLabel('ID phiếu giao nhận *').selectOption({ label: code });
    await expect(dialog.getByText('Xe: R006')).toBeVisible();
    await dialog.getByLabel('m1 (g) *').fill('10');
    await dialog.getByLabel('m2 (g) *').fill('5');
    await expect(dialog.getByLabel('DRC (%) — tự tính')).toHaveValue('35'); // Test nhanh: 5 × 0,7 / 10 × 100
    await dialog.getByText('Sấy mẫu', { exact: true }).click();
    await expect(dialog.getByLabel('DRC (%) — tự tính')).toHaveValue('50'); // Sấy mẫu: 5 / 10 × 100
    await dialog.getByText('Test nhanh', { exact: true }).click();
    await expect(dialog.getByLabel('Lần đo')).toHaveValue('1');
    await dialog.getByRole('button', { name: 'Lưu phiếu đo' }).click();
    await expect(page.getByText('Đã lưu phiếu đo DRC')).toBeVisible();
    await waitSynced(page);
    await expect(page.locator('tbody tr').filter({ hasText: '35%' }).first()).toBeVisible();

    await page.getByRole('button', { name: 'DRC tổ' }).click();
    const g = page.locator('tbody tr').filter({ hasText: 'Tổ 1' }).filter({ hasText: 'Test nhanh' }).first();
    await expect(g).toContainText('35,00%');
    await st.close();
  });
});
