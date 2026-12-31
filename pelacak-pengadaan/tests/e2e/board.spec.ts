import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { loginAs, shot, users } from './users.ts';

test('buat project lewat form: prioritas yang wajib alasan tidak bisa disimpan tanpa alasan, lalu kartunya muncul di board', async ({
  page,
}) => {
  const name = `Uji e2e ${randomUUID().slice(0, 8)}`;
  await loginAs(page, users().admin);
  await page.getByRole('link', { name: 'Project baru' }).first().click();
  await expect(page.getByRole('heading', { name: 'Project baru' })).toBeVisible();

  const save = page.getByRole('button', { name: 'Simpan' });
  await expect(save).toBeDisabled();
  await page.getByLabel('Nama project').fill(name);
  await expect(save).toBeDisabled(); // prioritas belum dipilih, tidak terisi otomatis
  await expect(
    page.getByText('Belum dipilih. Prioritas menentukan target SLA dan urutan di board.'),
  ).toBeVisible();

  // Prioritas paling mendesak di data awal wajib alasan.
  const choices = page.getByRole('radiogroup', { name: 'Prioritas' }).getByRole('radio');
  await choices.first().check({ force: true });
  const reason = page.getByLabel(/^Alasan memilih/);
  await expect(reason).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(page.getByText(/^Target SLA \S+: .+ hari kerja\.$/)).toBeVisible();
  await page.screenshot({ path: shot('project-baru-wajib-alasan'), fullPage: true });

  await reason.fill('Server akademik mati');
  await expect(save).toBeEnabled();
  await save.click();

  await expect(page.getByRole('heading', { name: 'Bola sedang di siapa' })).toBeVisible();
  await expect(page.getByText('Project tersimpan.')).toBeVisible();
  const card = page.locator('article.card', { hasText: name });
  await expect(card).toBeVisible();
  await expect(card).toContainText('belum ada RF');

  // Kartu yang sama ada di kolom tahap pertama pada tampilan Tahap.
  await page.getByRole('button', { name: 'Tahap' }).click();
  const firstColumn = page.locator('section.column').first();
  await expect(firstColumn.locator('article.card', { hasText: name })).toBeVisible();
});

test('prioritas tanpa kewajiban alasan langsung bisa disimpan; Batal kembali ke board tanpa menyimpan', async ({
  page,
}) => {
  const name = `Uji e2e batal ${randomUUID().slice(0, 8)}`;
  await loginAs(page, users().admin);
  await page.getByRole('link', { name: 'Project baru' }).first().click();
  await page.getByLabel('Nama project').fill(name);
  await page.getByRole('radiogroup', { name: 'Prioritas' }).getByRole('radio').last().check({ force: true });
  await expect(page.getByLabel(/^Alasan memilih/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Simpan' })).toBeEnabled();
  await page.getByRole('link', { name: 'Batal' }).click();
  await expect(page.getByRole('heading', { name: 'Bola sedang di siapa' })).toBeVisible();
  await expect(page.locator('article.card', { hasText: name })).toHaveCount(0);
});

test('staf tanpa izin menulis tidak melihat tombol Project baru', async ({ page }) => {
  await loginAs(page, users().reader);
  await expect(page.getByRole('heading', { name: 'Pengadaan' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Project baru' })).toHaveCount(0);
});
