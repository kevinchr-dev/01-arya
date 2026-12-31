import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { loginAs, shot, users } from './users.ts';

test('log project: cari nama project, saring jenis, ekspor ke Excel; ekspor tercatat di log sistem', async ({
  page,
}) => {
  const name = `Uji log ${randomUUID().slice(0, 8)}`;
  await loginAs(page, users().admin);
  await page.getByRole('link', { name: 'Project baru' }).first().click();
  await page.getByLabel('Nama project').fill(name);
  await page.getByRole('radiogroup', { name: 'Prioritas' }).getByRole('radio').last().check({ force: true });
  await page.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByText('Project tersimpan.')).toBeVisible();

  await page.getByRole('link', { name: 'Log', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Log' })).toBeVisible();
  await page.getByPlaceholder('Cari project, nomor RF atau PO, vendor, kontak, atau file').fill(name);
  // Dibuat dan perpindahan pertama ke tahap awal.
  await expect(page.getByRole('status').filter({ hasText: /^2 kejadian$/ })).toBeVisible();
  const rows = page.locator('.log-tr:not(.log-thead)');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText(name);

  await page
    .getByRole('group', { name: 'Jenis kejadian' })
    .getByRole('button', { name: 'Perpindahan' })
    .click();
  await expect(page.getByRole('status').filter({ hasText: /^1 kejadian$/ })).toBeVisible();
  await page
    .getByRole('group', { name: 'Jenis kejadian' })
    .getByRole('button', { name: 'Follow up' })
    .click();
  await expect(page.getByRole('status').filter({ hasText: /^0 kejadian$/ })).toBeVisible();
  await page.getByRole('group', { name: 'Jenis kejadian' }).getByRole('button', { name: 'Semua' }).click();
  await expect(rows).toHaveCount(2);

  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Ekspor ke Excel' }).click(),
  ]);
  expect(file.suggestedFilename()).toMatch(/^log-project-\d{4}-\d{2}-\d{2}\.xlsx$/);
  await page.screenshot({ path: shot('log-project-cari'), fullPage: true });

  // Ekspor tadi muncul di log sistem sebagai Write.
  await page.getByRole('button', { name: 'Sistem' }).click();
  await page.getByPlaceholder('Cari pengguna, IP, data, atau perangkat').fill('/api/logs/project/export');
  const exportRow = page.locator('.log-tr:not(.log-thead)').first();
  await expect(exportRow).toContainText('Ekspor ke Excel');
  await expect(exportRow).toContainText('Write');
  await expect(exportRow).toContainText('Log project');
});

test('laporan terbuka dengan rentang bulan ini dan bisa diekspor', async ({ page }) => {
  await loginAs(page, users().admin);
  await page.getByRole('link', { name: 'Laporan', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Per pihak' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Per tahap' })).toBeVisible();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Ekspor ke Excel' }).click(),
  ]);
  expect(file.suggestedFilename()).toMatch(
    /^laporan-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.xlsx$/,
  );
});

test('pengguna tanpa izin log sistem tidak melihat tab Sistem', async ({ page }) => {
  await loginAs(page, users().reader);
  await expect(page.getByRole('link', { name: 'Log', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Log', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Log' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sistem' })).toHaveCount(0);
});
