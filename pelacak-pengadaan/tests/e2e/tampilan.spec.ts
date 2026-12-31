// Screenshot board dan project baru di tiga lebar layar, untuk dibandingkan dengan gambar 01, 02, 03, 17, 18.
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
    await page.screenshot({ path: shot(`board-pemegang-${width}`), fullPage: true });

    await page.getByRole('button', { name: 'Panduan prioritas' }).click();
    await expect(page.getByRole('dialog', { name: 'Arti prioritas' })).toBeVisible();
    await page.screenshot({ path: shot(`board-panduan-${width}`), fullPage: true });
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Tahap' }).click();
    await expect(page.getByRole('heading', { name: 'Sudah sampai tahap mana' })).toBeVisible();
    await page.screenshot({ path: shot(`board-tahap-${width}`), fullPage: true });

    await page.getByRole('link', { name: 'Project baru' }).first().click();
    await expect(page.getByRole('heading', { name: 'Project baru' })).toBeVisible();
    await page.screenshot({ path: shot(`project-baru-${width}`), fullPage: true });
  });
}
