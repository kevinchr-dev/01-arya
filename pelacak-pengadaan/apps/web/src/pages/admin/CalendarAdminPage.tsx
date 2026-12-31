import type { CalendarPage, CalendarSave, HolidayRow, WorkDayRow } from '@pelacak/shared';
import { useAdminPage, useAdminSave, useDraft } from '../../lib/admin.ts';
import { AdminFrame, AdminRow, AdminTable, Cell, SelectCell, SwitchCell, TextCell } from './AdminFrame.tsx';
import { fieldError, fromRows, newRow, patchRow, ref, type Draft } from './draft.ts';

const DAY_NAMES = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
const KINDS = [
  { value: 'national', label: 'Libur nasional' },
  { value: 'campus', label: 'Libur kampus' },
];

interface CalDraft {
  holidays: Draft<HolidayRow>[];
  workDays: WorkDayRow[];
  origWorkDays: Record<string, boolean>;
}
const toDraft = (p: CalendarPage): CalDraft => ({
  holidays: fromRows(p.holidays),
  workDays: p.workDays,
  origWorkDays: Object.fromEntries(p.workDays.map((d) => [d.id, d.isWorking])),
});

export function CalendarAdminPage() {
  const q = useAdminPage<CalendarPage>('/calendar');
  const { draft, setDraft, dirty } = useDraft(q.data, toDraft);
  const { save, saving, errors, message } = useAdminSave<CalendarPage>('/calendar');
  const setHoliday = (key: string, patch: Partial<Draft<HolidayRow>>) =>
    setDraft((d) => d && { ...d, holidays: patchRow(d.holidays, key, patch) });

  const add = () =>
    setDraft(
      (d) =>
        d && { ...d, holidays: [...d.holidays, newRow({ day: '', name: '', kind: 'national' as const })] },
    );

  const submit = async () => {
    if (!draft) return;
    const body: CalendarSave = {
      holidays: draft.holidays.map((h) => ({ ...ref(h), day: h.day, name: h.name, kind: h.kind })),
      // Hanya hari yang berubah, supaya versi hari lain tidak ikut diperiksa.
      workDays: draft.workDays.filter((w) => w.isWorking !== draft.origWorkDays[w.id]),
    };
    await save('/calendar', body);
  };

  return (
    <AdminFrame
      title="Kalender kerja"
      addLabel="Tambah hari libur"
      onAdd={add}
      onSave={() => void submit()}
      saving={saving}
      dirty={dirty}
      message={message}
      loading={q.isPending}
      failed={q.isError}
      notes={[
        'Hari libur dan hari nonaktif tidak dihitung dalam SLA. Mematikan status hari libur menghapusnya; nyalakan lagi untuk memulihkan.',
        'Hari libur yang sudah lewat lebih dari setahun tidak ditampilkan.',
      ]}
    >
      {draft && (
        <AdminTable
          label="Kalender kerja"
          columns="minmax(160px, 1fr) minmax(220px, 2fr) minmax(140px, 1fr) 64px"
          minWidth={700}
          heads={['Tanggal', 'Keterangan', 'Jenis', 'Status']}
        >
          {draft.holidays.map((h, i) => {
            const err = fieldError(errors, 'holidays', i);
            const label = h.name || 'hari libur baru';
            return (
              <AdminRow key={h.key} muted={h.deleted}>
                <TextCell
                  label={`Tanggal ${label}`}
                  type="date"
                  value={h.day}
                  disabled={h.deleted}
                  onChange={(v) => setHoliday(h.key, { day: v })}
                  error={err('day')}
                />
                <TextCell
                  label={`Keterangan ${label}`}
                  value={h.name}
                  disabled={h.deleted}
                  onChange={(v) => setHoliday(h.key, { name: v })}
                  error={err('name')}
                />
                <SelectCell
                  label={`Jenis ${label}`}
                  value={h.kind}
                  options={KINDS}
                  disabled={h.deleted}
                  onChange={(v) => setHoliday(h.key, { kind: v as HolidayRow['kind'] })}
                  error={err('kind')}
                />
                <SwitchCell
                  label={`${label} berlaku`}
                  checked={!h.deleted}
                  onChange={(on) =>
                    setDraft(
                      (d) =>
                        d && {
                          ...d,
                          holidays:
                            h.isNew && !on
                              ? d.holidays.filter((x) => x.key !== h.key)
                              : patchRow(d.holidays, h.key, { deleted: !on }),
                        },
                    )
                  }
                  error={err('deleted')}
                />
              </AdminRow>
            );
          })}
          {draft.workDays.map((w) => (
            <AdminRow key={w.id}>
              <Cell>Setiap {DAY_NAMES[w.isoDay - 1]}</Cell>
              <Cell>
                <span className="admin-subtext">
                  {w.isWorking ? 'Hari kerja' : 'Tidak dihitung dalam SLA'}
                </span>
              </Cell>
              <Cell>Hari nonaktif</Cell>
              <SwitchCell
                label={`${DAY_NAMES[w.isoDay - 1]} hari nonaktif`}
                checked={!w.isWorking}
                onChange={(on) =>
                  setDraft(
                    (d) =>
                      d && {
                        ...d,
                        workDays: d.workDays.map((x) => (x.id === w.id ? { ...x, isWorking: !on } : x)),
                      },
                  )
                }
              />
            </AdminRow>
          ))}
        </AdminTable>
      )}
    </AdminFrame>
  );
}
