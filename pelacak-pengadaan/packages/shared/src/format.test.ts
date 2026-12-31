import { describe, expect, it } from 'vitest';
import {
  formatDate,
  formatDateLong,
  formatDateTime,
  formatDuration,
  formatWorkDays,
  packageDocument,
  zonedLocalToIso,
  formatDayShort,
  isoToLocalParts,
  offDay,
} from './format.js';
import { isKnownWebRoute, matchesRoute } from './routes.js';
import { appEnvError } from './env.js';

describe('format', () => {
  it('waktu dalam zona aplikasi, format Indonesia 24 jam', () => {
    expect(formatDateTime('2026-12-23T03:15:00Z', 'Asia/Jakarta')).toBe('23 Des 2026, 10.15');
    expect(formatDateTime('2026-12-23T15:05:00Z', 'Asia/Jakarta', { year: false })).toBe('23 Des, 22.05');
  });
  it('tanggal tanpa jam tidak bergeser zona', () => {
    expect(formatDate('2027-01-01')).toBe('1 Jan 2027');
  });
  it('hari kerja', () => {
    expect(formatWorkDays([5, 1, 2, 3, 4])).toBe('Senin sampai Jumat');
    expect(formatWorkDays([1, 3])).toBe('Senin, Rabu');
  });
});

describe('durasi (detik waktu kerja), dibulatkan ke bawah', () => {
  const D = 86_400;
  it('1 hari atau lebih', () => {
    expect(formatDuration(4 * D + 3_600 + 59, 'card')).toBe('4 hari');
    expect(formatDuration(4 * D + 3_600 + 59)).toBe('4 hari 1 jam');
    expect(formatDuration(3 * D)).toBe('3 hari');
    expect(formatDuration(2 * D + 5 * 3_600 + 3_599)).toBe('2 hari 5 jam');
  });
  it('kurang dari 1 hari dan kurang dari 1 jam', () => {
    expect(formatDuration(D - 1, 'card')).toBe('23 jam');
    expect(formatDuration(18 * 3_600)).toBe('18 jam');
    expect(formatDuration(3_599)).toBe('59 menit');
    expect(formatDuration(25 * 60 + 59, 'card')).toBe('25 menit');
    expect(formatDuration(0)).toBe('0 menit');
  });
  it('nilai negatif (terlewat) dibaca sebagai besarnya', () => {
    expect(formatDuration(-4 * D - 10, 'card')).toBe('4 hari');
  });
});

describe('isian waktu dibaca di zona aplikasi', () => {
  it('jam Jakarta ke UTC, tidak bergantung zona browser', () => {
    expect(zonedLocalToIso('2026-12-28T09:30', 'Asia/Jakarta')).toBe('2026-12-28T02:30:00.000Z');
    expect(zonedLocalToIso('2027-01-01T03:00', 'Asia/Jakarta')).toBe('2026-12-31T20:00:00.000Z');
    expect(zonedLocalToIso('2026-07-01T12:00', 'Europe/Amsterdam')).toBe('2026-07-01T10:00:00.000Z');
  });
});

describe('dokumen paket di kartu', () => {
  it('belum ada, satu RF tanpa dan dengan PO, beberapa RF', () => {
    expect(packageDocument([], [])).toBe('belum ada RF');
    expect(packageDocument(['RF-2026-0153'], [])).toBe('RF-2026-0153');
    expect(packageDocument(['RF-2026-0150'], ['PO-2026-0088'])).toBe('PO-2026-0088');
    expect(packageDocument(['RF-1', 'RF-2'], ['PO-1'])).toBe('2 RF');
  });
});

describe('rute web', () => {
  it('pola dengan parameter', () => {
    expect(matchesRoute('/paket/:id', '/paket/abc')).toBe(true);
    expect(matchesRoute('/paket/:id', '/paket')).toBe(false);
  });
  it('/dev hanya dikenal di development', () => {
    expect(isKnownWebRoute('/dev', true)).toBe(true);
    expect(isKnownWebRoute('/dev', false)).toBe(false);
    expect(isKnownWebRoute('/login', false)).toBe(true);
    expect(isKnownWebRoute('/tidak-ada', true)).toBe(false);
  });
});

describe('APP_ENV', () => {
  it('menolak kosong dan nilai lain', () => {
    expect(appEnvError(undefined)).toContain('kosong');
    expect(appEnvError('prod')).toContain('"prod"');
    expect(appEnvError('stage')).toBeNull();
  });
});

describe('isian tanggal dan hari libur', () => {
  const cal = { workDays: [1, 2, 3, 4, 5], holidays: [{ day: '2026-12-25', name: 'Natal' }] };
  it('waktu ISO ke isian lokal di zona aplikasi', () => {
    expect(isoToLocalParts('2026-12-28T03:30:00Z', 'Asia/Jakarta')).toEqual({
      date: '2026-12-28',
      time: '10:30',
    });
    expect(isoToLocalParts('2026-12-31T18:05:00Z', 'Asia/Jakarta')).toEqual({
      date: '2027-01-01',
      time: '01:05',
    });
  });
  it('libur dan akhir pekan menawarkan hari kerja berikutnya', () => {
    expect(offDay('2026-12-25', cal)).toEqual({ reason: 'Natal', next: '2026-12-28' });
    expect(offDay('2026-12-26', cal)).toEqual({ reason: 'bukan hari kerja', next: '2026-12-28' });
    expect(offDay('2026-12-28', cal)).toBeNull();
    expect(formatDayShort('2026-12-30')).toBe('30 Des');
  });
});

it('formatDateLong memakai nama bulan lengkap', () => {
  expect(formatDateLong('2027-01-29')).toBe('29 Januari 2027');
  expect(formatDateLong('2026-11-09', { year: false })).toBe('9 November');
});
