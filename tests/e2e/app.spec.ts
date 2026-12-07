import { expect, test } from '@playwright/test';
import { apiGet, ensureServiceWorker, randomPastDate, todayISO, uiLogin, waitSynced } from './helpers';

test.describe('Chức năng + Offline-First', () => {
  test('Báo công: công thức SL báo công và đồng bộ lên server', async ({ page, baseURL }) => {
    await uiLogin(page);
    await page.goto('/work-reports');
    const date = randomPastDate();
    await page.getByLabel('Ngày').fill(date);
    const total = Number(await page.getByLabel(/Tổng số PC/).inputValue());
    expect(total).toBeGreaterThan(0);
    // V21: Số PC chưa có CN nhập tay
    const noWorker = 1;
    await page.getByLabel(/Số PC chưa có CN/).fill(String(noWorker));
    await page.getByRole('group', { name: /Vườn cạo chính/ }).getByRole('radio', { name: 'B' }).click();
    await page.getByLabel('Số PC vắng').fill('3');
    await page.getByLabel('Số PC cạo choàng').fill('2');
    // SL báo công = Tổng − vắng − chưa có CN + cạo choàng
    await expect(page.getByLabel(/^SL báo công/)).toHaveValue(String(total - 3 - noWorker + 2));
    await page.getByRole('button', { name: 'Lưu báo công' }).click();
    await expect(page.getByText(/Đã lưu báo công Tổ 1 \(1\/1 phiếu/)).toBeVisible();
    await waitSynced(page);

    const res = await apiGet<{ items: Array<{ reportDate: string; reportedQty: number; mainGarden: string }> }>(baseURL!, `/v1/work-reports?from=${date}&to=${date}`);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({ reportDate: date, reportedQty: total - 3 - noWorker + 2, mainGarden: 'B' });
  });

  test('Sổ mủ nhập khi mất mạng, mở lại app khi offline, tự đồng bộ khi có mạng', async ({ page, context, baseURL }) => {
    await uiLogin(page);
    await page.goto('/weighing');
    await waitSynced(page);
    await ensureServiceWorker(page);
    await expect(page.getByLabel('Số phần cây').first()).toBeVisible();

    // ---- Mất mạng
    await context.setOffline(true);
    const rows = page.locator('div.rounded-xl').filter({ has: page.getByLabel('Số phần cây') });
    await rows.nth(0).getByRole('button', { name: 'A', exact: true }).click();
    await rows.nth(0).getByLabel('Khối lượng các sọt').fill('20;20;20.5');
    await expect(rows.nth(0).getByText('KL100 60,5')).toBeVisible();
    await expect(rows.nth(0).getByText('KL85 51')).toBeVisible(); // round(60.5*85/100) = 51
    await rows.nth(1).getByRole('button', { name: 'B', exact: true }).click();
    await rows.nth(1).getByLabel('Khối lượng các sọt').fill('15 15');
    await page.getByRole('button', { name: 'Lưu sổ mủ' }).click();
    await expect(page.getByText(/Đã lưu sổ mủ .* Mủ chờ xe/)).toBeVisible();
    await expect(page.getByText('Không kết nối được máy chủ')).toBeVisible();

    const ledgerRow = page.locator('tbody tr').filter({ hasText: 'số tạm' }).first();
    await expect(ledgerRow).toBeVisible();
    const provisional = (await ledgerRow.locator('td').nth(2).innerText()).split(/\s/)[0];

    // ---- Tắt/mở lại app khi vẫn offline: dữ liệu còn nguyên, phiên offline còn hiệu lực
    await page.reload();
    await expect(page.getByRole('button', { name: 'Lưu sổ mủ' })).toBeVisible();
    await expect(page.locator('tbody tr').filter({ hasText: provisional })).toBeVisible();
    await expect(page.getByRole('button', { name: /ngoại tuyến/ })).toBeVisible();

    // ---- Có mạng lại: tự đồng bộ, server cấp số chính thức
    await context.setOffline(false); // không bấm gì: app tự đồng bộ khi có mạng
    await waitSynced(page);
    await expect(page.locator('tbody tr').filter({ hasText: 'số tạm' })).toHaveCount(0);

    const today = todayISO();
    const res = await apiGet<{ items: Array<{ deliveryCode: string; vehicleCode: string | null; lines: Array<{ kl100: number; kl85: number; garden: string }> }> }>(
      baseURL!,
      `/v1/latex-slips?from=${today}&to=${today}&pageSize=200`,
    );
    const mine = res.items.find((s) => s.lines.length === 2 && s.lines.some((l) => l.kl100 === 60.5 && l.kl85 === 51 && l.garden === 'A') && s.lines.some((l) => l.kl100 === 30 && l.garden === 'B'));
    expect(mine, 'phiếu đã lên server').toBeTruthy();
    expect(mine!.vehicleCode).toBeNull();
    // Không bị tạo trùng
    expect(res.items.filter((s) => s.deliveryCode === mine!.deliveryCode)).toHaveLength(1);

    // Mủ chờ xe hiển thị phiếu
    await page.goto('/waiting');
    await expect(page.locator('tr').filter({ hasText: mine!.deliveryCode }).first()).toBeVisible();
  });

  test('Xung đột: hai thiết bị sửa cùng báo công -> màn hình so sánh, chọn giữ bản của tôi', async ({ browser, baseURL }) => {
    const date = randomPastDate();
    const a = await browser.newContext();
    const b = await browser.newContext();
    const pa = await a.newPage();
    const pb = await b.newPage();

    // Thiết bị A tạo báo công
    await uiLogin(pa);
    await pa.goto('/work-reports');
    await pa.getByLabel('Ngày').fill(date);
    await pa.getByRole('group', { name: /Vườn cạo chính/ }).getByRole('radio', { name: 'A' }).click();
    await pa.getByLabel('Số PC vắng').fill('1');
    await pa.getByRole('button', { name: 'Lưu báo công' }).click();
    await expect(pa.getByText(/Đã lưu báo công/)).toBeVisible();
    await waitSynced(pa);

    // Thiết bị B tải về rồi mất mạng
    await uiLogin(pb);
    await pb.goto('/work-reports');
    await waitSynced(pb);
    await pb.getByLabel('Ngày').fill(date);
    await expect(pb.getByLabel('Số PC vắng')).toHaveValue('1');
    await b.setOffline(true);

    // A sửa và đồng bộ (version 2)
    await pa.getByLabel('Số PC vắng').fill('2');
    await pa.getByRole('button', { name: 'Lưu thay đổi' }).click();
    await expect(pa.getByText(/Đã lưu báo công/).last()).toBeVisible();
    await waitSynced(pa);
    await expect.poll(async () => (await apiGet<{ items: Array<{ absentPc: number }> }>(baseURL!, `/v1/work-reports?from=${date}&to=${date}`)).items[0]?.absentPc).toBe(2);

    // B sửa trên bản cũ khi offline, rồi có mạng lại
    await pb.getByLabel('Số PC vắng').fill('3');
    await pb.getByRole('button', { name: 'Lưu thay đổi' }).click();
    await expect(pb.getByText(/Đã lưu báo công/)).toBeVisible();
    await b.setOffline(false);
    await expect(pb.getByRole('button', { name: /1 Xung đột/ })).toBeVisible({ timeout: 30_000 });

    // Không tự áp dụng last-write-wins: server vẫn giữ bản của A
    let res = await apiGet<{ items: Array<{ absentPc: number }> }>(baseURL!, `/v1/work-reports?from=${date}&to=${date}`);
    expect(res.items[0].absentPc).toBe(2);

    await pb.goto('/sync');
    const card = pb.locator('.card').filter({ hasText: 'Báo công · Tổ 1' });
    await expect(card.getByRole('row', { name: /PC vắng 3 2/ })).toBeVisible();
    await card.getByRole('button', { name: 'Giữ bản của tôi' }).click();
    await pb.getByRole('button', { name: 'Đồng ý' }).click();
    await expect(pb.getByText('Đã giải quyết xung đột')).toBeVisible();
    await waitSynced(pb);

    res = await apiGet(baseURL!, `/v1/work-reports?from=${date}&to=${date}`);
    expect(res.items).toHaveLength(1);
    expect(res.items[0].absentPc).toBe(3);
    await a.close();
    await b.close();
  });

  test('Mủ chờ xe -> phiếu ghép xe phát sinh -> phiếu giao nhận; xóa sổ mủ xóa dây chuyền', async ({ page, baseURL }) => {
    await uiLogin(page);
    await page.goto('/weighing');
    await waitSynced(page);
    const rows = page.locator('div.rounded-xl').filter({ has: page.getByLabel('Số phần cây') });
    await rows.nth(2).getByRole('button', { name: 'C', exact: true }).click();
    await rows.nth(2).getByLabel('Khối lượng các sọt').fill('40;37');
    await page.getByRole('button', { name: 'Lưu sổ mủ' }).click();
    const toast = page.getByText(/Đã lưu sổ mủ/);
    await expect(toast).toBeVisible();
    await waitSynced(page);
    // Mã phiếu chính thức sau đồng bộ (dòng mới nhất có KL100 77)
    const slipRow = page.locator('tbody tr').filter({ hasText: '77' }).filter({ hasText: 'Không có xe' }).first();
    const slipCode = (await slipRow.locator('td').nth(2).innerText()).split(/\s/)[0];

    await page.goto('/waiting');
    // V21: Mủ chờ xe gộp theo (ngày, tổ, số phần cây) -> dòng có thể gồm cả phiếu khác cùng ngày của phần cây này
    const wrow = page.locator('tbody tr').filter({ hasText: slipCode });
    const num = async () => Number((await wrow.locator('td').nth(3).innerText()).replace(/\./g, '').replace(',', '.'));
    const remainBefore = await num();
    expect(remainBefore).toBeGreaterThanOrEqual(77);
    await page.getByRole('button', { name: '+ Tạo phiếu ghép xe phát sinh' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/Mã xe/).selectOption('R005');
    await dialog.getByLabel(`Chọn ${slipCode} C`).check();
    const kg = dialog.locator('tr').filter({ hasText: slipCode }).getByRole('textbox');
    await expect(kg).toHaveValue('77'); // điền sẵn KL còn lại
    await kg.fill('50');
    await dialog.getByRole('button', { name: 'Tạo phiếu giao nhận' }).click();
    await expect(page.getByText(/Đã tạo phiếu phát sinh PS-T01-/)).toBeVisible();
    await waitSynced(page);
    // KL100 còn chờ giảm đúng 50 kg (phiếu này còn 27 kg), trạng thái Ghép một phần
    await expect.poll(num).toBe(Math.round((remainBefore - 50) * 100) / 100);
    await expect(wrow).toContainText('Ghép một phần');

    const notes = await apiGet<{ items: Array<{ code: string; vehicleCode: string; lines: Array<{ kl100: number; kl85: number; sourceSlipId: string }> }> }>(baseURL!, `/v1/generated-notes?pageSize=200`);
    const note = notes.items.find((n) => n.lines.some((l) => l.kl100 === 50 && l.kl85 === 43)); // round(50*0.85)=43
    expect(note, 'phiếu phát sinh trên server').toBeTruthy();
    expect(note!.vehicleCode).toBe('R005');

    // Phiếu giao nhận hiển thị phiếu phát sinh, xem chi tiết
    await page.goto('/delivery');
    await page.locator('tr').filter({ hasText: note!.code }).getByRole('link', { name: 'Xem / In' }).click();
    await expect(page.getByRole('heading', { name: 'PHIẾU GIAO NHẬN', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Tổng hợp theo vườn' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Chi tiết phiếu giao nhận' })).toBeVisible(); // chỉ có ở phiếu phát sinh
    await expect(page.getByText(slipCode).first()).toBeVisible();

    // Xóa phiếu sổ mủ nguồn -> phiếu phát sinh rỗng bị xóa theo (cả trên máy và server)
    await page.goto('/weighing');
    await page.locator('tbody tr').filter({ hasText: slipCode }).getByRole('button', { name: 'Xóa' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Xóa' }).click();
    await expect(page.getByText('Đã xóa phiếu sổ mủ')).toBeVisible();
    await waitSynced(page);
    const after = await apiGet<{ items: Array<{ code: string }> }>(baseURL!, `/v1/generated-notes?pageSize=200`);
    expect(after.items.some((n) => n.code === note!.code)).toBe(false);
    await page.goto('/delivery');
    await expect(page.locator('tr').filter({ hasText: note!.code })).toHaveCount(0);
  });

  test('PWA: manifest, icon và service worker hợp lệ; API không bị cache', async ({ page, request }) => {
    const m = await (await request.get('/manifest.webmanifest')).json();
    expect(m.display).toBe('standalone');
    expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
    for (const i of m.icons) expect((await request.get(i.src)).ok()).toBeTruthy();
    const health = await request.get('/v1/health');
    expect(health.headers()['cache-control']).toContain('no-store');
    await uiLogin(page);
    await ensureServiceWorker(page);
    // Service worker không trả dữ liệu /v1 từ cache
    const cached = await page.evaluate(async () => {
      const keys = await caches.keys();
      for (const k of keys) for (const r of await (await caches.open(k)).keys()) if (new URL(r.url).pathname.startsWith('/v1/')) return r.url;
      return null;
    });
    expect(cached).toBeNull();
  });
});
