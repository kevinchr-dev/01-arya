import { expect, inject, it } from 'vitest';

it('db/tests/uji_skema.sql lulus di PostgreSQL 18 asli, setelah db/migrate.sh', () => {
  const { exitCode, output } = inject('schemaTest');
  if (exitCode !== 0) console.error(output);
  expect(exitCode).toBe(0);
  expect(output).not.toMatch(/GAGAL/);
  expect(output).toContain('SEMUA UJI LULUS');
  // Jumlah pemeriksaan ikut dicetak supaya uji yang hilang diam-diam ketahuan.
  const checks = output.match(/NOTICE: {2}ok/g)?.length ?? 0;
  console.log(`uji skema: ${checks} pemeriksaan lulus`);
  expect(checks).toBeGreaterThanOrEqual(64);
});
