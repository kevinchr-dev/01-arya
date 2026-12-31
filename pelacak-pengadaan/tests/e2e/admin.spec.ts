// Admin panel lewat UI: menambah prioritas, tahap, dan kanal, lalu memakainya sampai tersimpan (RENCANA tahap 5).
// Mengubah data master bersama, jadi hanya berjalan di stack uji terpisah (ops/uji/tampilan-board.sh tests/e2e).
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { loginAs, shot, users } from './users.ts';

test.skip(!process.env.E2E_CONTOH, 'hanya untuk stack uji terpisah (mengubah data master)');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAAABJRU5ErkJggg==',
  'base64',
);

test('prioritas, tahap, dan kanal baru dari admin langsung dipakai project, perpindahan, dan follow up', async ({
  page,
}) => {
  const run = randomUUID().slice(0, 4).toUpperCase();
  const code = `Q${run}`;
  const stageName = `Uji tahap ${run}`;
  const channelName = `Uji kanal ${run}`;
  const projectName = `Uji e2e admin ${run}`;
  await loginAs(page, users().admin);
  await expect(page.getByRole('heading', { name: 'Bola sedang di siapa' })).toBeVisible();

  // Prioritas baru.
  await page.goto('/admin/prioritas');
  await expect(page.getByRole('heading', { name: 'Prioritas' })).toBeVisible();
  await page.getByRole('button', { name: 'Tambah tingkat' }).click();
  await page.getByLabel('Kode prioritas baru').fill(code);
  await page.getByLabel(`Nama ${code}`).fill('Uji tingkat');
  await page.getByLabel(`Pertanyaan penentu ${code}`).fill('Apakah ini uji?');
  await page.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByLabel('Kode prioritas baru')).toHaveCount(0);
  await expect(page.getByRole('cell', { name: code, exact: true })).toBeVisible();

  // Tahap baru di akhir alur kerja, tanpa bukti wajib.
  await page.getByRole('link', { name: 'Alur kerja' }).click();
  await page.getByRole('button', { name: 'Tambah tahap' }).click();
  await page.getByLabel('Nama tahap baru').fill(stageName);
  await page.getByLabel(`Pemegang awal ${stageName}`).selectOption({ index: 1 });
  await page.getByLabel(`${stageName} bukti wajib`).uncheck();
  await page.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByRole('button', { name: `Hapus ${stageName}` })).toBeVisible();

  // Kanal baru.
  await page.getByRole('link', { name: 'Data master' }).click();
  await page.locator('.admin-toolbar select').selectOption({ label: 'Kanal' });
  await page.getByRole('button', { name: 'Tambah pilihan' }).click();
  await page.getByLabel('Nama Kanal pilihan baru').fill(channelName);
  await page.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByRole('button', { name: `Hapus ${channelName}` })).toBeVisible();

  // Dipakai: project dengan prioritas baru.
  await page.goto('/project-baru');
  await page.getByLabel('Nama project').fill(projectName);
  await page
    .getByRole('radiogroup', { name: 'Prioritas' })
    .getByRole('radio', { name: new RegExp(code) })
    .check({ force: true });
  await page.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByRole('heading', { name: 'Bola sedang di siapa' })).toBeVisible();
  await page.getByRole('link', { name: projectName }).click();
  await expect(page.getByText('Bola sedang di')).toBeVisible();

  // Pindah ke tahap baru.
  await page.getByRole('button', { name: 'Pindah tahap' }).click();
  let sheet = page.getByRole('dialog', { name: 'Pindah tahap' });
  await sheet.getByLabel('Tahap baru').selectOption({ label: stageName });
  await sheet.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByText('Perpindahan tersimpan.')).toBeVisible();
  await expect(page.locator('.side-row', { hasText: 'Tahap' }).first()).toContainText(stageName);

  // Follow up lewat kanal baru.
  await page.getByRole('link', { name: 'Follow up' }).first().click();
  sheet = page.getByRole('dialog', { name: 'Follow up' });
  await sheet.getByLabel('Kontak').selectOption({ label: 'Kontak baru…' });
  await sheet.getByLabel(/^Nama kontak/).fill('Pak Uji');
  await sheet.getByLabel('Kanal').selectOption({ label: channelName });
  await sheet.getByLabel('Yang ditanyakan').fill('Sudah sampai mana?');
  await sheet.getByLabel('Jawaban mereka').fill('Sedang diproses.');
  await sheet
    .locator('input[type=file]')
    .setInputFiles({ name: 'chat.png', mimeType: 'image/png', buffer: PNG });
  await sheet.getByLabel('Langkah berikutnya').fill('Tanya lagi besok');
  await sheet.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByText('Follow up tersimpan.')).toBeVisible();
  await expect(page.getByText(channelName).first()).toBeVisible();

  // Menonaktifkan yang masih dipakai: ada peringatan, dan pilihannya hanya bisa dinonaktifkan.
  await page.goto('/admin/alur-kerja');
  await expect(page.getByRole('button', { name: `Hapus ${stageName}` })).toHaveCount(0);
  await page.getByLabel(`${stageName} aktif`).uncheck();
  await expect(page.getByText(`${stageName} masih dipakai 1 paket aktif`)).toBeVisible();
  await page.screenshot({ path: shot('admin-nonaktif-masih-dipakai'), animations: 'disabled' });
  await page.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByLabel(`${stageName} aktif`)).not.toBeChecked();
  await expect(page.getByText(`${stageName} masih dipakai`)).toHaveCount(0);

  // Prioritas dan kanal uji dinonaktifkan lagi supaya uji lain di stack ini tidak terpengaruh.
  await page.getByRole('link', { name: 'Prioritas' }).click();
  await page.getByLabel(`${code} aktif`).uncheck();
  await page.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByLabel(`${code} aktif`)).not.toBeChecked();
  await page.getByRole('link', { name: 'Data master' }).click();
  await page.getByLabel(`${channelName} aktif`).uncheck();
  await page.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByLabel(`${channelName} aktif`)).not.toBeChecked();
});

test('admin terakhir tidak bisa melepas role adminnya; pindah halaman dengan isian belum disimpan meminta konfirmasi', async ({
  page,
}) => {
  await loginAs(page, users().admin);
  await expect(page.getByRole('heading', { name: 'Bola sedang di siapa' })).toBeVisible();
  await page.goto('/admin/pengguna');
  await expect(page.getByRole('heading', { name: 'Pengguna dan hak akses' })).toBeVisible();
  const me = await (await page.request.get('/api/auth/me')).json();
  const self = page.getByLabel(`${me.name} aktif`);
  await expect(self).toBeDisabled();

  const role = page.getByLabel(`Role ${me.name}`);
  const options = await role.locator('option').allTextContents();
  const current = await role.locator('option:checked').textContent();
  await role.selectOption({ label: options.find((o) => o !== current)! });
  await page.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'minimal satu admin aktif' })).toBeVisible();
  await page.screenshot({ path: shot('admin-terakhir-ditolak'), animations: 'disabled' });

  await page.getByRole('link', { name: 'Prioritas' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Isian belum disimpan' })).toBeVisible();
  await page.getByRole('button', { name: 'Buang' }).click();
  await expect(page.getByRole('heading', { name: 'Prioritas' })).toBeVisible();
});
