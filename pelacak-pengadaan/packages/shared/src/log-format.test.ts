import { describe, expect, it } from 'vitest';
import { deviceLabel, projectLogText, systemLogKind, systemLogText, systemLogUser } from './log-format.js';
import type { ProjectLogRow, SystemLogRow } from './logs.js';

const TZ = 'Asia/Jakarta';
const base: ProjectLogRow = {
  id: 'e',
  seq: 11,
  prevSeq: 10,
  eventType: 'transition',
  occurredAt: '2026-12-07T02:20:00Z',
  recordedAt: '2026-12-07T02:24:00Z',
  recordedLate: false,
  recordedByName: 'Dimas',
  projectId: 'p',
  projectName: 'Access point Gedung A',
  packageId: 'k',
  packageName: 'Barang',
  rfNumber: 'RF-2026-0142',
  summary: 'RF diajukan kembali',
  stageName: 'Proses finance',
  partyName: 'Finance',
  contactName: null,
  channelName: null,
  question: null,
  answer: null,
  response: null,
  promisedFor: null,
  commitmentStatus: null,
  files: null,
  correctionAction: null,
  targetSeq: null,
  isVoided: false,
  fromPartyName: 'Internal',
  fromStageName: 'Pengajuan RF',
  heldSeconds: 18 * 3600,
  isPaused: false,
  correctedOccurredAt: null,
};

describe('teks log project (gambar 08)', () => {
  it('perpindahan: pemegang lama ke baru, lalu lama di pemegang lama', () => {
    expect(projectLogText(base, TZ)).toEqual({
      title: 'Internal ke Finance',
      detail: 'RF diajukan kembali, 18 jam di Internal',
    });
  });
  it('follow up: jawaban sebagai judul, janji meleset dan bukti sebagai keterangan', () => {
    const r = {
      ...base,
      eventType: 'followup' as const,
      answer: 'RF sedang negosiasi harga',
      response: 'promised' as const,
      promisedFor: '2026-12-18',
      commitmentStatus: 'missed' as const,
      files: 'wa.png',
    };
    expect(projectLogText(r, TZ)).toEqual({
      title: 'RF sedang negosiasi harga',
      detail: 'Dijanjikan 18 Des, meleset, bukti wa.png',
    });
  });
  it('koreksi: ringkasan sebagai judul, entri yang dikoreksi di keterangan', () => {
    const r = {
      ...base,
      eventType: 'correction' as const,
      summary: 'Tanggal penawaran vendor diperbaiki',
      correctionAction: 'amend' as const,
      targetSeq: 5,
    };
    expect(projectLogText(r, TZ).title).toBe('Tanggal penawaran vendor diperbaiki');
    expect(projectLogText(r, TZ).detail).toBe('Koreksi entri #5');
  });
});

const sys: SystemLogRow = {
  id: 's',
  logClass: 'write',
  occurredAt: '2026-12-28T01:31:44Z',
  source: 'api',
  action: 'login',
  outcome: 'failed',
  userId: null,
  actorLabel: 'bayu',
  roles: null,
  httpMethod: 'POST',
  httpPath: '/api/auth/login',
  httpStatus: 401,
  ipAddress: '10.20.4.52',
  userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  resourceType: null,
  resourceId: null,
  resourceName: null,
  changes: null,
  detail: { reason: 'wrong_credentials' },
};

describe('teks log sistem (gambar 09)', () => {
  it('login gagal', () => {
    expect(systemLogKind(sys).label).toBe('Login');
    expect(systemLogText(sys)).toEqual({ title: 'Akun bayu', detail: 'Username atau password salah' });
    expect(deviceLabel(sys.userAgent)).toBe('Firefox, Linux');
  });
  it('perubahan dari trigger menyebut kolom, nilai lama, dan nilai baru', () => {
    const r: SystemLogRow = {
      ...sys,
      source: 'database',
      action: 'update',
      outcome: 'success',
      resourceType: 'sla_policies',
      resourceName: null,
      changes: [{ field: 'target_days', from: '8', to: '10' }],
    };
    expect(systemLogKind(r).label).toBe('Write');
    expect(systemLogText(r)).toEqual({ title: 'Target SLA', detail: 'target_days: 8 menjadi 10' });
  });
  it('permintaan tanpa login tidak ditulis sebagai Sistem', () => {
    expect(systemLogUser({ ...sys, actorLabel: null }).title).toBe('Tanpa login');
    expect(systemLogUser({ ...sys, actorLabel: null, source: 'worker' }).title).toBe('Sistem');
  });
  it('perangkat dari user agent', () => {
    expect(
      deviceLabel(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Safari, iPhone');
    expect(
      deviceLabel(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
      ),
    ).toBe('Chrome, Windows');
  });
});
