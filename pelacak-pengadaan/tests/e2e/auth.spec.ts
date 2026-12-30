import { expect, test } from '@playwright/test';
import { loginAs, shot, users } from './users.ts';

test('login gagal menampilkan pesan yang sama untuk username dan password salah', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login\?next=%2F$/);
  await page.screenshot({ path: shot('login-1440'), fullPage: true });
  await loginAs(page, { username: users().admin.username, password: 'password-salah' });
  await expect(page.getByRole('alert')).toHaveText('Username atau password salah.');
  await loginAs(page, { username: 'tidak-ada-orangnya', password: 'password-salah' });
  await expect(page.getByRole('alert')).toHaveText('Username atau password salah.');
});

test('admin login: sidebar dengan menu sesuai izin, tanda Development membuka /dev, lalu keluar', async ({
  page,
}) => {
  const { admin } = users();
  await loginAs(page, admin);
  await expect(page).toHaveURL('/');
  const nav = page.getByRole('navigation', { name: 'Menu utama' });
  await expect(nav.getByRole('link', { name: 'Board' })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: 'Log' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Admin' })).toBeVisible();
  await expect(nav.getByText('Admin', { exact: true }).last()).toBeVisible();
  await page.screenshot({ path: shot('board-kosong-1440'), fullPage: true });

  await nav.getByRole('button', { name: 'Sembunyikan sidebar' }).click();
  await expect(nav).toBeHidden();
  await page.getByRole('button', { name: 'Tampilkan sidebar' }).click();
  await expect(nav).toBeVisible();

  await nav.getByRole('link', { name: 'Development' }).click();
  await expect(page).toHaveURL('/dev');
  await page.goBack();
  await page.getByRole('button', { name: 'Keluar' }).click();
  await expect(page).toHaveURL('/login');
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
});

test('staf hanya melihat menu yang diizinkan', async ({ page }) => {
  await loginAs(page, users().reader);
  const nav = page.getByRole('navigation', { name: 'Menu utama' });
  await expect(nav.getByRole('link', { name: 'Board' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Admin' })).toHaveCount(0);
  await page.goto('/admin');
  await expect(page.getByText('Anda tidak punya izin untuk halaman ini')).toBeVisible();
});

test('pengguna baru wajib mengganti password awal', async ({ page }) => {
  const { fresh } = users();
  await loginAs(page, fresh);
  await expect(page).toHaveURL('/ganti-password');
  await page.goto('/');
  await expect(page).toHaveURL('/ganti-password');
  await page.screenshot({ path: shot('ganti-password-awal-1440'), fullPage: true });

  await page.getByLabel('Password sekarang').fill(fresh.password);
  await page.getByLabel('Password baru', { exact: true }).fill('pendek');
  await page.getByLabel('Ulangi password baru').fill('pendek');
  await page.getByRole('button', { name: 'Simpan password' }).click();
  await expect(page.getByText('Password baru minimal 10 karakter.')).toBeVisible();
  // Pesan error terhubung ke isiannya.
  await expect(page.getByLabel('Password baru', { exact: true })).toHaveAttribute('aria-invalid', 'true');

  const next = `${fresh.password}-baru`;
  await page.getByLabel('Password baru', { exact: true }).fill(next);
  await page.getByLabel('Ulangi password baru').fill(next);
  await page.getByRole('button', { name: 'Simpan password' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name: 'Pengadaan' })).toBeVisible();

  await page.getByRole('button', { name: 'Keluar' }).click();
  await loginAs(page, { username: fresh.username, password: next });
  await expect(page).toHaveURL('/');
});

test.describe('HP 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('sidebar menjadi menu buka-tutup', async ({ page }) => {
    await page.goto('/login');
    await page.screenshot({ path: shot('login-390'), fullPage: true });
    await loginAs(page, users().admin);
    const nav = page.getByRole('navigation', { name: 'Menu utama' });
    await expect(nav).toBeHidden();
    await page.getByRole('button', { name: 'Buka menu' }).click();
    await expect(nav).toBeVisible();
    await page.screenshot({ path: shot('menu-hp-390') });
    await page.keyboard.press('Escape');
    await expect(nav).toBeHidden();
    await expect(page.getByRole('button', { name: 'Buka menu' })).toBeFocused();
  });
});
