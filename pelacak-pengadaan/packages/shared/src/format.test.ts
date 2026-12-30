import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatWorkDays } from './format.js';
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
