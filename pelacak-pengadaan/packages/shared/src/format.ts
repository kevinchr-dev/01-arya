const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function parts(iso: string, timeZone: string) {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const p = Object.fromEntries(f.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { y: p.year!, m: Number(p.month), d: Number(p.day), hh: p.hour!, mm: p.minute! };
}

/** "23 Des 2026, 10.15" dalam zona app.timezone. */
export function formatDateTime(iso: string, timeZone: string, opts: { year?: boolean } = {}): string {
  const p = parts(iso, timeZone);
  const date = opts.year === false ? `${p.d} ${MONTHS[p.m - 1]}` : `${p.d} ${MONTHS[p.m - 1]} ${p.y}`;
  return `${date}, ${p.hh}.${p.mm}`;
}

/** Tanggal tanpa jam (YYYY-MM-DD), tidak lewat new Date() supaya tidak bergeser zona. */
export function formatDate(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return `${d} ${MONTHS[m! - 1]} ${y}`;
}

const DAY_NAMES = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

/** [1,2,3,4,5] -> "Senin sampai Jumat"; selain rentang berurutan: "Senin, Rabu, Jumat". */
export function formatWorkDays(isoDays: number[]): string {
  const d = [...isoDays].sort((a, b) => a - b);
  if (d.length === 0) return 'Tidak ada';
  const consecutive = d.every((v, i) => i === 0 || v === d[i - 1]! + 1);
  if (consecutive && d.length > 2) return `${DAY_NAMES[d[0]!]} sampai ${DAY_NAMES[d[d.length - 1]!]}`;
  return d.map((v) => DAY_NAMES[v]).join(', ');
}

export function formatBytes(n: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${i === 0 ? v : Math.floor(v)} ${units[i]}`;
}
