/** "Rp 2.000.000" dari numeric database (string). */
export function money(v: string): string {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 2 })
    .format(Number(v))
    .replace(/\u00a0/g, ' ');
}

/** Teks hitam atau putih di atas warna pihak, dipilih dari kontrasnya. */
export function textOn(hex: string): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return 'var(--text)';
  const lin = (c: string) => {
    const v = parseInt(c, 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * lin(m[1]!) + 0.7152 * lin(m[2]!) + 0.0722 * lin(m[3]!);
  // Kontras terhadap putih vs terhadap teks utama (#1D1D1F).
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.0618 ? '#ffffff' : '#1d1d1f';
}
