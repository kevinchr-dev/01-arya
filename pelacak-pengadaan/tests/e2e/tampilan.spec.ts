// Screenshot board, project baru, detail, follow up, admin, log, dan laporan di tiga lebar layar (gambar 01 sampai 18).
// Hanya berjalan di stack uji berisi data contoh (ops/uji/tampilan-board.sh, E2E_CONTOH=1).
import { expect, test } from '@playwright/test';
import { loginAs, shot, users } from './users.ts';

test.skip(!process.env.E2E_CONTOH, 'hanya untuk ops/uji/tampilan-board.sh');

for (const width of [1440, 1024, 390]) {
  test(`board dan project baru di lebar ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await loginAs(page, users().admin);
    await expect(page.getByRole('heading', { name: 'Bola sedang di siapa' })).toBeVisible();
    await expect(page.getByText('Access point Gedung A').first()).toBeVisible();
    await page.screenshot({ path: shot(`board-pemegang-${width}`), fullPage: true, animations: 'disabled' });

    await page.getByRole('button', { name: 'Panduan prioritas' }).click();
    await expect(page.getByRole('dialog', { name: 'Arti prioritas' })).toBeVisible();
    await page.screenshot({ path: shot(`board-panduan-${width}`), fullPage: true, animations: 'disabled' });
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Tahap' }).click();
    await expect(page.getByRole('heading', { name: 'Sudah sampai tahap mana' })).toBeVisible();
    await page.screenshot({ path: shot(`board-tahap-${width}`), fullPage: true, animations: 'disabled' });

    await page.getByRole('link', { name: 'Project baru' }).first().click();
    await expect(page.getByRole('heading', { name: 'Project baru' })).toBeVisible();
    await page.screenshot({ path: shot(`project-baru-${width}`), fullPage: true, animations: 'disabled' });
  });
}

// Detail paket (gambar 05) dan follow up (04, 06, 07), ditambah layar yang belum ada di mockup.
for (const width of [1440, 1024, 390]) {
  test(`detail paket dan follow up di lebar ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await loginAs(page, users().admin);
    await expect(page.getByRole('heading', { name: 'Bola sedang di siapa' })).toBeVisible();

    if (width === 1440) {
      await page.setViewportSize({ width, height: 900 });
      await page
        .locator('article.card', { hasText: 'Server backup' })
        .getByRole('button', { name: /^Follow up/ })
        .click();
      await expect(
        page.getByRole('dialog', { name: 'Follow up' }).getByRole('heading', { name: 'Server backup' }),
      ).toBeVisible();
      await page.screenshot({ path: shot('follow-up-di-atas-board-1440'), animations: 'disabled' });
      await page.getByRole('button', { name: 'Batal' }).click();
      await page.setViewportSize({ width, height: 1000 });
    }

    await page
      .locator('article.card', { hasText: 'Barang, 2 RF' })
      .getByRole('link', { name: 'Access point Gedung A' })
      .click();
    await expect(page.getByText('Bola sedang di')).toBeVisible();
    await page.getByRole('button', { name: 'Detail' }).first().click();
    await page.screenshot({ path: shot(`detail-paket-${width}`), fullPage: true, animations: 'disabled' });
    await page.getByRole('button', { name: 'Tutup' }).first().click();

    // Form lengkap: tinggi layar dibuat cukup supaya seluruh lembar terlihat seperti gambar 06 dan 07.
    await page.setViewportSize({ width, height: width === 390 ? 2600 : 1950 });
    await page.getByRole('link', { name: 'Follow up' }).click();
    const sheet = page.getByRole('dialog', { name: 'Follow up' });
    await expect(sheet.getByText('Muncul karena paket ini punya lebih dari satu RF.')).toBeVisible();
    await sheet.getByRole('button', { name: 'Dijanjikan' }).click();
    await page.screenshot({ path: shot(`follow-up-form-${width}`), animations: 'disabled' });
    await sheet.getByLabel('Kanal').selectOption({ label: 'Telepon' });
    await sheet.getByRole('switch', { name: 'Bola berpindah' }).check();
    await sheet.getByLabel('Pindah ke').selectOption({ label: 'Vendor' });
    await sheet.getByLabel('Tahap baru').selectOption({ label: 'PO/SPK terbit' });
    await page.screenshot({ path: shot(`follow-up-telepon-bola-pindah-${width}`), animations: 'disabled' });
    await sheet.getByRole('button', { name: 'Batal' }).click();
    await page.getByRole('button', { name: 'Buang' }).click();
    await page.setViewportSize({ width, height: 1000 });

    if (width !== 1024) {
      const open = async (button: string, title: string, file: string) => {
        await page.getByRole('button', { name: button, exact: true }).first().click();
        await expect(page.getByRole('dialog', { name: title })).toBeVisible();
        await page.screenshot({ path: shot(`${file}-${width}`), animations: 'disabled' });
        await page.getByRole('dialog', { name: title }).getByRole('button', { name: 'Batal' }).click();
        await expect(page.getByRole('dialog', { name: title })).toHaveCount(0);
      };
      await open('Pindah tahap', 'Pindah tahap', 'belum-ada-mockup-pindah-tahap');
      await open('Tunda', 'Tunda paket', 'belum-ada-mockup-tunda');
      await open('Tambah RF', 'Tambah RF', 'belum-ada-mockup-tambah-rf');
      await page.getByRole('button', { name: /RF-2026-0142, Menunggu PO/ }).click();
      await page.screenshot({ path: shot(`belum-ada-mockup-dokumen-rf-${width}`), animations: 'disabled' });
      await page.getByRole('button', { name: 'Isi PO/SPK' }).click();
      await page.screenshot({ path: shot(`belum-ada-mockup-isi-po-${width}`), animations: 'disabled' });
      await page.getByRole('dialog').getByRole('button', { name: 'Batal', exact: true }).click();
      await page.getByRole('button', { name: 'Lainnya' }).click();
      await page.screenshot({ path: shot(`belum-ada-mockup-lainnya-${width}`), animations: 'disabled' });
      await page.getByRole('button', { name: 'Ubah project atau prioritas' }).click();
      await page.screenshot({ path: shot(`belum-ada-mockup-ubah-project-${width}`), animations: 'disabled' });
      await page.getByRole('dialog').getByRole('button', { name: 'Batal', exact: true }).click();
      await page.getByRole('button', { name: 'Detail' }).first().click();
      await page.getByRole('button', { name: 'Koreksi entri ini' }).click();
      await page.screenshot({ path: shot(`belum-ada-mockup-koreksi-${width}`), animations: 'disabled' });
      await page.getByRole('dialog').getByRole('button', { name: 'Batal', exact: true }).click();
      await page.getByRole('button', { name: 'Hapus isi' }).first().click();
      await page.screenshot({
        path: shot(`belum-ada-mockup-hapus-isi-bukti-${width}`),
        animations: 'disabled',
      });
      await page.getByRole('dialog').getByRole('button', { name: 'Batal', exact: true }).click();
    }
  });
}

// Admin (gambar 10 sampai 16), ditambah Vendor dan kontak serta Role dan izin yang belum ada di mockup.
const ADMIN = [
  ['sla', 'Target SLA', 'admin-sla'],
  ['prioritas', 'Prioritas', 'admin-prioritas'],
  ['alur-kerja', /^Alur kerja/, 'admin-alur-kerja'],
  ['kalender', 'Kalender kerja', 'admin-kalender'],
  ['data-master', 'Data master', 'admin-data-master'],
  ['pengguna', 'Pengguna dan hak akses', 'admin-pengguna'],
  ['umum', 'Pengaturan umum', 'admin-umum'],
  ['vendor', 'Vendor dan kontak', 'belum-ada-mockup-admin-vendor'],
  ['role', 'Role dan izin', 'belum-ada-mockup-admin-role'],
] as const;
for (const width of [1440, 1024, 390]) {
  test(`admin di lebar ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await loginAs(page, users().admin);
    await expect(page.getByRole('heading', { name: 'Bola sedang di siapa' })).toBeVisible();
    for (const [path, title, file] of ADMIN) {
      await page.goto(`/admin/${path}`);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      await expect(page.locator('.admin-table').first()).toBeVisible();
      await page.screenshot({ path: shot(`${file}-${width}`), fullPage: true, animations: 'disabled' });
    }
  });
}

for (const width of [1440, 1024, 390]) {
  test(`log dan laporan di lebar ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await loginAs(page, users().admin);
    await expect(page.getByRole('heading', { name: 'Bola sedang di siapa' })).toBeVisible();
    await page.goto('/log');
    await expect(page.locator('.log-tr').nth(1)).toBeVisible();
    await page.screenshot({ path: shot(`log-project-${width}`), fullPage: true, animations: 'disabled' });
    await page.getByRole('button', { name: 'Sistem' }).click();
    await expect(page.getByPlaceholder('Cari pengguna, IP, data, atau perangkat')).toBeVisible();
    await expect(page.locator('.log-tr').nth(1)).toBeVisible();
    await page.screenshot({ path: shot(`log-sistem-${width}`), fullPage: true, animations: 'disabled' });
    await page.goto('/laporan');
    await expect(page.getByRole('heading', { name: 'Per pihak' })).toBeVisible();
    await page.screenshot({
      path: shot(`belum-ada-mockup-laporan-${width}`),
      fullPage: true,
      animations: 'disabled',
    });
  });
}
