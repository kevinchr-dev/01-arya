import { describe, expect, it } from 'vitest';
import { mapDbError } from '../src/db/errors.js';

describe('pemetaan error PostgreSQL', () => {
  it('23505 dengan nama constraint dikenal', () => {
    expect(
      mapDbError({ code: '23505', constraint: 'purchase_orders_one_per_rf', message: 'duplicate key ...' }),
    ).toEqual({
      status: 409,
      message: 'RF ini sudah punya PO/SPK. Batalkan dulu kalau ingin menggantinya.',
      isBug: false,
    });
  });
  it('23505 lain tidak membocorkan pesan mentah', () => {
    const m = mapDbError({
      code: '23505',
      constraint: 'x_key',
      message: 'duplicate key value violates unique constraint "x_key"',
    });
    expect(m.status).toBe(409);
    expect(m.message).not.toContain('constraint');
  });
  it('23514 dari RAISE EXCEPTION buatan kita boleh ditampilkan', () => {
    expect(mapDbError({ code: '23514', message: 'Prioritas ini wajib disertai alasan' }).message).toBe(
      'Prioritas ini wajib disertai alasan',
    );
  });
  it('23514 dari CHECK biasa tidak ditampilkan mentah', () => {
    const m = mapDbError({
      code: '23514',
      constraint: 'vendors_name_check',
      message: 'new row violates check constraint',
    });
    expect(m).toMatchObject({ status: 422 });
    expect(m.message).not.toContain('check constraint');
  });
  it('23001, 23503, 42501', () => {
    expect(mapDbError({ code: '23001', message: 'Tabel x tidak boleh dihapus permanen.' }).status).toBe(409);
    expect(mapDbError({ code: '23503', constraint: 'fk', message: 'x' }).status).toBe(422);
    expect(mapDbError({ code: '42501', message: 'app.user_id belum diisi' })).toMatchObject({
      status: 500,
      isBug: true,
    });
  });
});
