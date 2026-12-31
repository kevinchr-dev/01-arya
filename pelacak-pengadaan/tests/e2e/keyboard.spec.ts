import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import type { MasterData } from '@pelacak/shared';
import { users } from './users.ts';

// Uji keyboard (tahap 7): alur utama bisa dikerjakan tanpa mouse, fokus selalu terlihat, lembar mengunci fokus
// dan mengembalikannya ke tombol yang membukanya.

/** Menekan Tab sampai fokus ada di elemen yang cocok. Gagal kalau tidak tercapai dalam `max` kali. */
async function tabTo(page: Page, matches: () => Promise<boolean>, max = 40) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    if (await matches()) return;
  }
  throw new Error('fokus tidak pernah sampai ke elemen yang dicari');
}

const focusRing = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return 'none';
    const s = getComputedStyle(el);
    return s.outlineStyle === 'none' || s.outlineWidth === '0px' ? 'none' : s.outlineStyle;
  });

async function keyboardLogin(page: Page) {
  const a = users().admin;
  await page.goto('/login');
  const username = page.getByLabel('Username');
  const password = page.getByLabel('Password', { exact: true });
  await tabTo(page, () => username.evaluate((el) => el === document.activeElement));
  expect(await focusRing(page)).not.toBe('none');
  await page.keyboard.type(a.username);
  await page.keyboard.press('Tab');
  await expect(password).toBeFocused();
  await page.keyboard.type(a.password);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Bola sedang di siapa' })).toBeVisible();
}

test('login dan pindah halaman hanya dengan keyboard, fokus selalu terlihat', async ({ page }) => {
  await keyboardLogin(page);
  const nav = page.getByRole('navigation', { name: 'Menu utama' });
  const log = nav.getByRole('link', { name: 'Log', exact: true });
  await tabTo(page, () => log.evaluate((el) => el === document.activeElement));
  expect(await focusRing(page)).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/log/);
});

test('follow up dari kartu dengan keyboard: fokus terkunci di lembar, Escape menutup dan fokus kembali ke tombol', async ({
  page,
}) => {
  await keyboardLogin(page);
  const name = `Uji keyboard ${randomUUID().slice(0, 8)}`;
  const m = (await (await page.request.get('/api/config')).json()).master as MasterData;
  const me = await (await page.request.get('/api/auth/me')).json();
  const r = await page.request.post('/api/projects', {
    headers: { Origin: new URL(page.url()).origin },
    data: {
      name,
      priorityId: m.priorities
        .filter((p) => p.isActive && !p.requiresReason)
        .sort((a, b) => a.level - b.level)[0]!.id,
      picId: me.id,
      packageTypeId: m.packageTypes.find((t) => t.isActive)!.id,
      workflowId: m.workflows.find((w) => w.isActive)!.id,
    },
  });
  expect(r.status()).toBe(201);
  await page.reload();

  const button = page.getByRole('button', { name: `Follow up ${name}, Barang, belum ada RF` });
  await expect(button).toBeVisible();
  await tabTo(page, () => button.evaluate((el) => el === document.activeElement), 200);
  expect(await focusRing(page)).not.toBe('none');
  await page.keyboard.press('Enter');

  const sheet = page.getByRole('dialog', { name: 'Follow up' });
  await expect(sheet).toBeVisible();
  const inSheet = () => sheet.evaluate((d) => d.contains(document.activeElement));
  // showModal() memindahkan fokus ke elemen pertama di lembar; tunggu isinya selesai dimuat (tombol Simpan ada).
  await expect(sheet.getByRole('button', { name: 'Simpan' })).toBeVisible();
  await expect.poll(inSheet, { message: 'fokus pindah ke dalam lembar' }).toBe(true);

  // Tab dan Shift+Tab tidak pernah sampai ke halaman di belakang lembar (inert). Setelah elemen terakhir, <dialog>
  // bawaan browser memberi giliran ke kontrol browser (document.activeElement = body), lalu kembali ke lembar.
  const where = () =>
    sheet.evaluate((d) =>
      d.contains(document.activeElement)
        ? 'lembar'
        : document.activeElement === document.body || !document.activeElement
          ? 'browser'
          : `luar: ${document.activeElement.tagName} ${document.activeElement.textContent?.slice(0, 30)}`,
    );
  let wrapped = 0;
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press(i < 35 ? 'Tab' : 'Shift+Tab');
    const at = await where();
    expect(at, `Tab ke-${i + 1}`).toMatch(/^(lembar|browser)$/);
    if (at === 'browser') wrapped++;
  }
  expect(wrapped, 'fokus melewati kontrol browser lalu kembali ke lembar').toBeGreaterThan(0);

  // Isian bisa diisi dengan keyboard. Escape dengan isian terisi meminta konfirmasi; pilihannya juga lewat keyboard.
  await sheet.getByLabel('Yang ditanyakan').focus();
  await page.keyboard.type('Sudah sampai mana?');
  await page.keyboard.press('Escape');
  await expect(page.getByText('Isian belum disimpan. Tutup dan buang isiannya?')).toBeVisible();
  const resume = page.getByRole('button', { name: 'Lanjut mengisi' });
  await tabTo(page, () => resume.evaluate((el) => el === document.activeElement));
  await page.keyboard.press('Enter');
  await expect(sheet.getByLabel('Yang ditanyakan')).toHaveValue('Sudah sampai mana?');

  await page.keyboard.press('Escape');
  const discard = page.getByRole('button', { name: 'Buang' });
  await tabTo(page, () => discard.evaluate((el) => el === document.activeElement));
  await page.keyboard.press('Enter');
  await expect(sheet).toHaveCount(0);
  await expect(button).toBeFocused();
});
