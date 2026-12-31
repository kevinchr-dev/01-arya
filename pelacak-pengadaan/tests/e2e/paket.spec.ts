import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import type { MasterData, PackageEvents } from '@pelacak/shared';
import { loginAs, shot, users } from './users.ts';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAAABJRU5ErkJggg==',
  'base64',
);

async function master(page: Page): Promise<MasterData> {
  const r = await page.request.get('/api/config');
  return (await r.json()).master as MasterData;
}

/** Project baru lewat API dengan sesi halaman ini, supaya uji berfokus ke follow up dan detail. */
async function newProject(page: Page, m: MasterData, name: string) {
  const me = await (await page.request.get('/api/auth/me')).json();
  const priority = m.priorities
    .filter((p) => p.isActive && !p.requiresReason)
    .sort((a, b) => a.level - b.level)[0]!;
  const workflow = m.workflows.find((w) => w.isActive)!;
  const r = await page.request.post('/api/projects', {
    headers: { Origin: new URL(page.url()).origin },
    data: {
      name,
      priorityId: priority.id,
      picId: me.id,
      packageTypeId: m.packageTypes.find((t) => t.isActive)!.id,
      workflowId: workflow.id,
    },
  });
  expect(r.status()).toBe(201);
  return (await r.json()) as { projectId: string; packageId: string };
}

async function events(page: Page, packageId: string, type = 'all') {
  const r = await page.request.get(`/api/packages/${packageId}/events?type=${type}`);
  return (await r.json()) as PackageEvents;
}

async function fillFollowUp(page: Page, question: string) {
  const sheet = page.getByRole('dialog', { name: 'Follow up' });
  await sheet.getByLabel('Kontak').selectOption({ label: 'Kontak baru…' });
  await sheet.getByLabel(/^Nama kontak/).fill('Bu Rina');
  await sheet.getByLabel('Yang ditanyakan').fill(question);
  await sheet.getByLabel('Jawaban mereka').fill('Masih antre di finance.');
  await sheet
    .locator('input[type=file]')
    .setInputFiles({ name: 'chat.png', mimeType: 'image/png', buffer: PNG });
  await expect(sheet.getByText('chat.png')).toBeVisible();
  await sheet.getByLabel('Langkah berikutnya').fill('Tanya lagi besok pagi');
  return sheet;
}

test('Follow up di dua kartu berbeda tersimpan di paket masing-masing; tombol kembali menutup lembar', async ({
  page,
}) => {
  await loginAs(page, users().admin);
  await expect(page.getByRole('heading', { name: 'Bola sedang di siapa' })).toBeVisible();
  const m = await master(page);
  const run = randomUUID().slice(0, 6);
  const a = await newProject(page, m, `Uji e2e A ${run}`);
  const b = await newProject(page, m, `Uji e2e B ${run}`);
  await page.reload();

  for (const [p, label] of [
    [a, 'A'],
    [b, 'B'],
  ] as const) {
    await page
      .getByRole('button', { name: `Follow up Uji e2e ${label} ${run}, Barang, belum ada RF` })
      .click();
    await expect(page).toHaveURL(new RegExp(`/follow-up/${p.packageId}$`));
    const sheet = await fillFollowUp(page, `Pertanyaan untuk ${label}`);
    await expect(sheet.getByRole('heading', { name: `Uji e2e ${label} ${run}` })).toBeVisible();
    if (label === 'A') await page.screenshot({ path: shot('follow-up-di-atas-board') });
    await sheet.getByRole('button', { name: 'Simpan' }).click();
    await expect(page.getByText('Follow up tersimpan.')).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  }
  const ea = (await events(page, a.packageId, 'followup')).items.map((e) => e.followup?.question);
  const eb = (await events(page, b.packageId, 'followup')).items.map((e) => e.followup?.question);
  expect(ea).toEqual(['Pertanyaan untuk A']);
  expect(eb).toEqual(['Pertanyaan untuk B']);

  // Lembar kosong ditutup tombol kembali browser; lembar terisi meminta konfirmasi dulu.
  await page.getByRole('button', { name: `Follow up Uji e2e A ${run}, Barang, belum ada RF` }).click();
  await expect(page.getByRole('dialog', { name: 'Follow up' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog', { name: 'Follow up' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole('button', { name: `Follow up Uji e2e A ${run}, Barang, belum ada RF` }).click();
  await page.getByRole('dialog', { name: 'Follow up' }).getByLabel('Yang ditanyakan').fill('Belum selesai');
  await page.keyboard.press('Escape');
  await expect(page.getByText('Isian belum disimpan. Tutup dan buang isiannya?')).toBeVisible();
  await page.getByRole('button', { name: 'Lanjut mengisi' }).click();
  await expect(page.getByRole('dialog', { name: 'Follow up' }).getByLabel('Yang ditanyakan')).toHaveValue(
    'Belum selesai',
  );
  await page.getByRole('button', { name: 'Batal' }).click();
  await page.getByRole('button', { name: 'Buang' }).click();
  await expect(page.getByRole('dialog', { name: 'Follow up' })).toHaveCount(0);
  expect((await events(page, a.packageId, 'followup')).items).toHaveLength(1);
});

test('Simpan dua kali cepat hanya membuat satu follow up', async ({ page }) => {
  await loginAs(page, users().admin);
  await expect(page.getByRole('heading', { name: 'Bola sedang di siapa' })).toBeVisible();
  const m = await master(page);
  const p = await newProject(page, m, `Uji e2e ganda ${randomUUID().slice(0, 6)}`);
  await page.goto(`/paket/${p.packageId}/follow-up`);
  const sheet = await fillFollowUp(page, 'Sekali saja');
  const save = sheet.getByRole('button', { name: 'Simpan' });
  // Tiga klik di tick yang sama, sebelum React sempat menonaktifkan tombol.
  await save.evaluate((b: HTMLButtonElement) => {
    b.click();
    b.click();
    b.click();
  });
  await expect(page.getByText('Follow up tersimpan.')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/paket/${p.packageId}$`));
  expect((await events(page, p.packageId, 'followup')).items).toHaveLength(1);
});

test('Satu paket dari spesifikasi sampai BAST lewat UI', async ({ page }) => {
  test.setTimeout(120_000);
  await loginAs(page, users().admin);
  await expect(page.getByRole('heading', { name: 'Bola sedang di siapa' })).toBeVisible();
  const m = await master(page);
  const run = randomUUID().slice(0, 6);
  const p = await newProject(page, m, `Uji e2e alur ${run}`);
  const stages = m.stages.filter((s) => s.isActive).sort((x, y) => x.position - y.position);
  const rfStage = stages.find((s) => s.requiresDocument === 'rf')!;
  const poStage = stages.find((s) => s.requiresDocument === 'po')!;

  await page.goto('/');
  await page.getByRole('link', { name: `Uji e2e alur ${run}` }).click();
  await expect(page).toHaveURL(new RegExp(`/paket/${p.packageId}$`));
  await expect(page.getByText('Bola sedang di')).toBeVisible();

  const move = async (stageName: string) => {
    await page.getByRole('button', { name: 'Pindah tahap' }).click();
    const sheet = page.getByRole('dialog', { name: 'Pindah tahap' });
    await sheet.getByLabel('Tahap baru').selectOption({ label: stageName });
    await sheet
      .locator('input[type=file]')
      .setInputFiles({ name: 'bukti.png', mimeType: 'image/png', buffer: PNG });
    await sheet.getByRole('button', { name: 'Simpan' }).click();
    await expect(page.getByText('Perpindahan tersimpan.')).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Pindah tahap' })).toHaveCount(0);
    await expect(page.locator('.side-row', { hasText: 'Tahap' }).first()).toContainText(stageName);
  };

  for (const s of stages.slice(1).filter((s) => s.position < rfStage.position)) await move(s.name);

  await page.getByRole('button', { name: 'Tambah RF' }).click();
  let sheet = page.getByRole('dialog', { name: 'Tambah RF' });
  await sheet.getByLabel('Nomor RF').fill(`RF-E2E-${run}`);
  await sheet.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByText('RF tersimpan.')).toBeVisible();

  for (const s of stages.filter((s) => s.position >= rfStage.position && s.position < poStage.position))
    await move(s.name);

  // Sebelum ada PO, tahap yang butuh PO ditolak dengan menyebut RF yang tertinggal.
  await page.getByRole('button', { name: 'Pindah tahap' }).click();
  sheet = page.getByRole('dialog', { name: 'Pindah tahap' });
  await sheet.getByLabel('Tahap baru').selectOption({ label: poStage.name });
  await expect(sheet.getByText(new RegExp(`RF-E2E-${run} belum punya PO/SPK`))).toBeVisible();
  await page.screenshot({ path: shot('pindah-tahap-rf-tertinggal') });
  await sheet.getByRole('button', { name: 'Batal' }).click();
  await page.getByRole('button', { name: 'Buang' }).click();

  await page.getByRole('button', { name: 'Undang vendor' }).click();
  sheet = page.getByRole('dialog', { name: 'Undang vendor' });
  await sheet.getByRole('combobox', { name: 'Vendor', exact: true }).selectOption({ label: 'Vendor baru…' });
  await sheet.getByLabel('Nama vendor baru').fill(`PT Uji E2E ${run}`);
  await sheet.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByText('Vendor diundang.')).toBeVisible();

  await page.getByRole('button', { name: new RegExp(`RF-E2E-${run}, Menunggu PO`) }).click();
  await page.getByRole('button', { name: 'Isi PO/SPK' }).click();
  sheet = page.getByRole('dialog', { name: `PO/SPK untuk RF-E2E-${run}` });
  await sheet.getByLabel('Nomor PO').fill(`PO-E2E-${run}`);
  await sheet
    .getByRole('combobox', { name: 'Vendor', exact: true })
    .selectOption({ label: `PT Uji E2E ${run} (diundang)` });
  await page.screenshot({ path: shot('isi-po') });
  await sheet.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByText('PO tersimpan.')).toBeVisible();

  for (const s of stages.filter((s) => s.position >= poStage.position)) await move(s.name);

  await page.getByRole('button', { name: new RegExp(`RF-E2E-${run}, Menunggu BAST`) }).click();
  await page.getByRole('button', { name: 'Isi BAST' }).click();
  sheet = page.getByRole('dialog', { name: `BAST untuk PO PO-E2E-${run}` });
  await sheet.getByLabel('Nomor BAST').fill(`BAST-E2E-${run}`);
  await sheet.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByText('BAST tersimpan.')).toBeVisible();

  await page.getByRole('button', { name: 'Lainnya' }).click();
  await page.getByRole('button', { name: 'Tandai selesai' }).click();
  sheet = page.getByRole('dialog', { name: 'Tandai selesai' });
  await sheet.getByRole('button', { name: 'Selesai' }).click();
  await expect(page.getByText('Paket ini sudah selesai.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pindah tahap' })).toHaveCount(0);
  await page.screenshot({ path: shot('detail-selesai'), fullPage: true });
});

test('Paket dengan dua RF: follow up tanpa memilih RF ditolak di isian RF', async ({ page }) => {
  await loginAs(page, users().admin);
  await expect(page.getByRole('heading', { name: 'Bola sedang di siapa' })).toBeVisible();
  const m = await master(page);
  const run = randomUUID().slice(0, 6);
  const p = await newProject(page, m, `Uji e2e dua RF ${run}`);
  const origin = new URL(page.url()).origin;
  for (const n of ['1', '2']) {
    const r = await page.request.post(`/api/packages/${p.packageId}/requisitions`, {
      headers: { Origin: origin },
      data: { number: `RF-E2E-${run}-${n}`, submittedOn: '2026-12-01', occurredAt: new Date().toISOString() },
    });
    expect(r.status()).toBe(201);
  }
  await page.goto(`/paket/${p.packageId}/follow-up`);
  const sheet = await fillFollowUp(page, 'Kapan PO terbit?');
  await expect(sheet.getByText('Muncul karena paket ini punya lebih dari satu RF.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Simpan' }).click();
  await expect(sheet.getByText('Pilih RF yang dibahas, atau Semua RF.').first()).toBeVisible();
  // Isian tidak hilang setelah ditolak.
  await expect(sheet.getByLabel('Yang ditanyakan')).toHaveValue('Kapan PO terbit?');
  await sheet.getByLabel('RF yang dibahas').selectOption({ label: `RF-E2E-${run}-2` });
  await sheet.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByText('Follow up tersimpan.')).toBeVisible();
  const ev = (await events(page, p.packageId, 'followup')).items;
  expect(ev.map((e) => e.rfNumber)).toEqual([`RF-E2E-${run}-2`]);
});
