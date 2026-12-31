const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function parts(iso: string, timeZone: string) {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const p = Object.fromEntries(f.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { y: p.year!, m: Number(p.month), d: Number(p.day), hh: p.hour!, mm: p.minute!, ss: p.second! };
}

/** "23 Des 2026, 10.15" dalam zona app.timezone. */
export function formatDateTime(
  iso: string,
  timeZone: string,
  opts: { year?: boolean; seconds?: boolean; comma?: boolean } = {},
): string {
  const p = parts(iso, timeZone);
  const date = opts.year === false ? `${p.d} ${MONTHS[p.m - 1]}` : `${p.d} ${MONTHS[p.m - 1]} ${p.y}`;
  const time = opts.seconds ? `${p.hh}.${p.mm}.${p.ss}` : `${p.hh}.${p.mm}`;
  return opts.comma === false ? `${date} ${time}` : `${date}, ${time}`;
}

/** Tanggal tanpa jam (YYYY-MM-DD), tidak lewat new Date() supaya tidak bergeser zona. */
const MONTHS_LONG = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

/** "2027-01-29" -> "29 Januari 2027"; tanpa tahun: "29 Januari". Untuk tanggal yang berdiri sendiri (detail paket). */
export function formatDateLong(day: string, opts: { year?: boolean } = {}): string {
  const [y, m, d] = day.split('-').map(Number);
  return `${d} ${MONTHS_LONG[m! - 1]}${opts.year === false ? '' : ` ${y}`}`;
}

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

const DAY = 86_400;
const HOUR = 3_600;

/**
 * Detik waktu kerja -> teks. Satu fungsi untuk semua layar, dibulatkan ke bawah.
 *   kartu board: "4 hari", "18 jam", "25 menit"
 *   tempat lain: "4 hari 1 jam", "18 jam", "25 menit"
 * Nilai negatif dibaca sebagai besarnya; tanda terlewat ditentukan dari sla_status, bukan dari teks ini.
 */
export function formatDuration(seconds: number, style: 'card' | 'full' = 'full'): string {
  const s = Math.floor(Math.abs(seconds));
  const days = Math.floor(s / DAY);
  const hours = Math.floor((s % DAY) / HOUR);
  if (days >= 1) return style === 'card' || hours === 0 ? `${days} hari` : `${days} hari ${hours} jam`;
  if (s >= HOUR) return `${Math.floor(s / HOUR)} jam`;
  return `${Math.floor(s / 60)} menit`;
}

/** Dokumen paket di kartu: satu RF -> nomor PO kalau ada, kalau tidak nomor RF; lebih dari satu -> "2 RF". */
export function packageDocument(rfNumbers: readonly string[], poNumbers: readonly string[]): string {
  if (rfNumbers.length === 0) return 'belum ada RF';
  if (rfNumbers.length > 1) return `${rfNumbers.length} RF`;
  return poNumbers[0] ?? rfNumbers[0]!;
}

/** Selisih jam dinding zona waktu terhadap UTC pada saat tertentu (milidetik). */
function zoneOffsetMs(ts: number, timeZone: string): number {
  const p = parts(new Date(ts).toISOString(), timeZone);
  const wall = Date.UTC(Number(p.y), p.m - 1, p.d, Number(p.hh), Number(p.mm));
  return wall - Math.floor(ts / 60_000) * 60_000;
}

/** Isian datetime-local ("2026-12-28T09:30") dibaca sebagai jam di zona app.timezone, lalu ke ISO UTC. */
export function zonedLocalToIso(local: string, timeZone: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (!m) throw new Error(`Waktu tidak valid: ${local}`);
  const guess = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  let ts = guess - zoneOffsetMs(guess, timeZone);
  const again = guess - zoneOffsetMs(ts, timeZone);
  if (again !== ts) ts = again;
  return new Date(ts).toISOString();
}

/** "23 Des" untuk tanggal YYYY-MM-DD. */
export function formatDayShort(day: string): string {
  const [, m, d] = day.split('-').map(Number);
  return `${d} ${MONTHS[m! - 1]}`;
}

/** Waktu ISO -> isian tanggal ("2026-12-28") dan jam ("09:30") di zona app.timezone. */
export function isoToLocalParts(iso: string, timeZone: string): { date: string; time: string } {
  const p = parts(iso, timeZone);
  return {
    date: `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`,
    time: `${p.hh}:${p.mm}`,
  };
}

export interface WorkCalendar {
  workDays: number[];
  holidays: { day: string; name: string }[];
}

function isoWeekday(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  const w = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  return w === 0 ? 7 : w;
}

function addDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + 1)).toISOString().slice(0, 10);
}

/**
 * Kalau tanggal jatuh di hari libur atau bukan hari kerja: alasannya dan hari kerja berikutnya.
 * Hanya untuk peringatan di form; hitungan durasi tetap di database.
 */
export function offDay(day: string, cal: WorkCalendar): { reason: string; next: string } | null {
  const why = (d: string) =>
    cal.holidays.find((h) => h.day === d)?.name ??
    (cal.workDays.includes(isoWeekday(d)) ? null : 'bukan hari kerja');
  const reason = why(day);
  if (!reason || cal.workDays.length === 0) return null;
  let next = addDay(day);
  for (let i = 0; i < 366 && why(next); i++) next = addDay(next);
  return { reason, next };
}
