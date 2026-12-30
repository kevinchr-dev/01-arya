import { expect, test } from '@playwright/test';
import { shot } from './users.ts';

test('/dev menampilkan semua kelompok seperti gambar 19, tanpa login', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/dev');
  await expect(page.getByText('Development', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Versi \d+\.\d+\.\d+$/);
  await expect(page.getByText(/^Dibuat \d{1,2} \w{3} \d{4}, \d{2}\.\d{2} WIB$/)).toBeVisible();
  for (const title of ['Aplikasi', 'Database', 'Pendukung', 'Kalender SLA', 'Riwayat build']) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
  }
  for (const label of [
    'Mode',
    'Commit',
    'API dan web',
    'Node.js',
    'Menyala sejak',
    'Status',
    'PostgreSQL',
    'Migrasi terakhir',
    'Migrasi tertinggal',
    'Ukuran',
    'Worker',
    'Penyimpanan file',
    'Backup terakhir',
    'Zona waktu',
    'Hari kerja',
    'Libur berikutnya',
  ]) {
    await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
  }
  await expect(page.getByText('Versi sama')).toBeVisible();
  await expect(page.getByText('Senin sampai Jumat')).toBeVisible();
  await expect(page.getByText(/^Terhubung, \d+ ms$/)).toBeVisible();
  await expect(page.getByText('Gagal diperiksa')).toHaveCount(0);
  await page.screenshot({ path: shot('dev-1440'), fullPage: true });

  await page.getByRole('button', { name: 'Salin info' }).click();
  await expect(page.getByText('Info disalin')).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('Aplikasi');
  expect(copied).toContain('Riwayat build');
  expect(copied).not.toMatch(/password|postgres:\/\//i);
});

test.describe('HP 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('/dev tetap terbaca', async ({ page }) => {
    await page.goto('/dev');
    await expect(page.getByRole('heading', { name: 'Database' })).toBeVisible();
    await page.screenshot({ path: shot('dev-390'), fullPage: true });
  });
});
