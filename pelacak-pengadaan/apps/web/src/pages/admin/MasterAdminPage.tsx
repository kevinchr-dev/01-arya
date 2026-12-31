import { useState } from 'react';
import type { MasterGroup, MasterPage, MasterSave } from '@pelacak/shared';
import { useAdminPage, useAdminSave, useDraft } from '../../lib/admin.ts';
import {
  AdminFrame,
  AdminRow,
  AdminTable,
  Cell,
  inUseNote,
  RowMenu,
  SelectCell,
  ShowDeleted,
  SwitchCell,
  TextCell,
} from './AdminFrame.tsx';
import { fromRows, newRow, patchRow, ref, removeRow, type Draft } from './draft.ts';

type Flat = Draft<{
  group: MasterGroup;
  id: string;
  version: string;
  deleted: boolean;
  name: string;
  isActive: boolean;
  activeUse: number;
  isInternal?: boolean;
  color?: string;
  needsWrittenSummary?: boolean;
  kind?: 'hold' | 'return' | 'cancel';
  pausesSla?: boolean;
}>;

const GROUPS: { value: MasterGroup; label: string }[] = [
  { value: 'parties', label: 'Pemegang' },
  { value: 'packageTypes', label: 'Jenis paket' },
  { value: 'channels', label: 'Kanal' },
  { value: 'reasons', label: 'Alasan' },
  { value: 'documentTypes', label: 'Jenis dokumen' },
  { value: 'workflows', label: 'Alur kerja' },
];
const REASON_LABEL = { hold: 'Alasan tunda', return: 'Alasan mundur', cancel: 'Alasan batal' } as const;
const groupLabel = (r: Flat) =>
  r.group === 'reasons' && r.kind ? REASON_LABEL[r.kind] : GROUPS.find((g) => g.value === r.group)!.label;

const toDraft = (p: MasterPage): Flat[] =>
  GROUPS.flatMap(({ value }) => fromRows(p[value] as Flat[]).map((r) => ({ ...r, group: value })));

const blank = (group: MasterGroup): Flat => {
  const base = { group, name: '', isActive: true, activeUse: 0 };
  if (group === 'parties') return newRow({ ...base, isInternal: false, color: '#8E8E93' }) as Flat;
  if (group === 'channels') return newRow({ ...base, needsWrittenSummary: false }) as Flat;
  if (group === 'reasons') return newRow({ ...base, kind: 'hold' as const, pausesSla: true }) as Flat;
  return newRow(base) as Flat;
};

export function MasterAdminPage() {
  const q = useAdminPage<MasterPage>('/master');
  const { draft, setDraft, dirty } = useDraft(q.data, toDraft);
  const { save, saving, errors, message } = useAdminSave<MasterPage>('/master');
  const [filter, setFilter] = useState<MasterGroup | ''>('');
  const [showDeleted, setShowDeleted] = useState(false);
  const rows = draft ?? [];
  const set = (key: string, patch: Partial<Flat>) => setDraft((d) => d && patchRow(d, key, patch));

  // Nomor baris per kelompok, sama dengan urutan yang dikirim, untuk mencocokkan error dari server.
  const indexInGroup = new Map<string, number>();
  const counters: Record<string, number> = {};
  for (const r of rows) indexInGroup.set(r.key, (counters[r.group] = (counters[r.group] ?? -1) + 1));

  const submit = async () => {
    if (!draft) return;
    const body: Record<MasterGroup, unknown[]> = {
      parties: [],
      packageTypes: [],
      channels: [],
      reasons: [],
      documentTypes: [],
      workflows: [],
    };
    for (const r of draft) {
      const common = { ...ref(r), name: r.name, isActive: r.isActive };
      const extra =
        r.group === 'parties'
          ? { isInternal: r.isInternal, color: r.color }
          : r.group === 'channels'
            ? { needsWrittenSummary: r.needsWrittenSummary }
            : r.group === 'reasons'
              ? { kind: r.kind, pausesSla: r.pausesSla }
              : {};
      body[r.group].push({ ...common, ...extra });
    }
    await save('/master', body as MasterSave);
  };

  const penanda = (r: Flat, err: (f: string) => string | undefined) => {
    const off = r.deleted;
    switch (r.group) {
      case 'parties':
        return (
          <Cell>
            <span className="admin-penanda">
              <select
                className="admin-input"
                aria-label={`Penanda ${r.name}`}
                value={r.isInternal ? 'internal' : 'external'}
                disabled={off}
                onChange={(e) => set(r.key, { isInternal: e.target.value === 'internal' })}
              >
                <option value="internal">Pihak internal</option>
                <option value="external">Pihak luar</option>
              </select>
              <input
                type="color"
                className="admin-input"
                aria-label={`Warna ${r.name}`}
                value={r.color}
                disabled={off}
                onChange={(e) => set(r.key, { color: e.target.value.toUpperCase() })}
              />
            </span>
            {err('color') && <span className="field-error admin-cell-error">{err('color')}</span>}
          </Cell>
        );
      case 'channels':
        return (
          <SelectCell
            label={`Penanda ${r.name}`}
            value={r.needsWrittenSummary ? 'yes' : 'no'}
            options={[
              { value: 'yes', label: 'Butuh ringkasan tertulis' },
              { value: 'no', label: 'Tanpa penanda' },
            ]}
            disabled={off}
            onChange={(v) => set(r.key, { needsWrittenSummary: v === 'yes' })}
          />
        );
      case 'reasons':
        return r.kind === 'hold' ? (
          <SelectCell
            label={`Penanda ${r.name}`}
            value={r.pausesSla ? 'yes' : 'no'}
            options={[
              { value: 'yes', label: 'Menghentikan SLA' },
              { value: 'no', label: 'SLA tetap berjalan' },
            ]}
            disabled={off}
            onChange={(v) => set(r.key, { pausesSla: v === 'yes' })}
            error={err('pausesSla')}
          />
        ) : (
          <Cell>Tanpa penanda</Cell>
        );
      default:
        return <Cell>Tanpa penanda</Cell>;
    }
  };

  return (
    <AdminFrame
      title="Data master"
      addLabel="Tambah pilihan"
      onAdd={() => setDraft((d) => d && [...d, blank(filter || 'packageTypes')])}
      onSave={() => void submit()}
      saving={saving}
      dirty={dirty}
      message={message}
      loading={q.isPending}
      failed={q.isError}
      toolbar={
        <>
          <label className="admin-penanda">
            <span className="admin-subtext">Kelompok</span>
            <select
              className="admin-input"
              value={filter}
              onChange={(e) => setFilter(e.target.value as MasterGroup | '')}
            >
              <option value="">Semua kelompok</option>
              {GROUPS.map((g) => (
                <option key={g.value} value={g.value}>
                  {g.label}
                </option>
              ))}
            </select>
          </label>
          <ShowDeleted
            value={showDeleted}
            onChange={setShowDeleted}
            count={rows.filter((r) => r.origDeleted).length}
          />
        </>
      }
      notes={[
        'Isi semua pilihan yang muncul di form. Penanda menentukan perilakunya, jadi namanya bebas diganti.',
        'Pilihan yang sudah pernah dipakai hanya bisa dinonaktifkan. Jenis alasan tidak bisa diubah setelah disimpan.',
      ]}
    >
      <AdminTable
        label="Data master"
        columns="minmax(150px, 1fr) minmax(200px, 2.2fr) minmax(200px, 1.6fr) 64px 72px"
        heads={['Kelompok', 'Nama', 'Penanda', 'Status', '']}
      >
        {rows.map((r) => {
          if (filter && r.group !== filter) return null;
          if (r.origDeleted && !showDeleted) return null;
          const i = indexInGroup.get(r.key)!;
          const err = (f: string) => errors[`${r.group}.${i}.${f}`];
          const off = r.deleted;
          const name = r.name || 'pilihan baru';
          return (
            <AdminRow
              key={r.key}
              muted={off || !r.isActive}
              note={inUseNote(r.name, r.activeUse, r.origActive, r.isActive)}
            >
              {r.isNew ? (
                <Cell>
                  <span className="admin-penanda">
                    <select
                      className="admin-input"
                      aria-label="Kelompok pilihan baru"
                      value={r.group === 'reasons' ? `reasons:${r.kind}` : r.group}
                      onChange={(e) => {
                        const [g, kind] = e.target.value.split(':') as [MasterGroup, Flat['kind']];
                        setDraft(
                          (d) =>
                            d &&
                            d.map((x) =>
                              x.key === r.key
                                ? {
                                    ...blank(g),
                                    key: x.key,
                                    name: x.name,
                                    ...(kind ? { kind, pausesSla: kind === 'hold' } : {}),
                                  }
                                : x,
                            ),
                        );
                      }}
                    >
                      {GROUPS.flatMap((g) =>
                        g.value === 'reasons'
                          ? (['hold', 'return', 'cancel'] as const).map((k) => (
                              <option key={k} value={`reasons:${k}`}>
                                {REASON_LABEL[k]}
                              </option>
                            ))
                          : [
                              <option key={g.value} value={g.value}>
                                {g.label}
                              </option>,
                            ],
                      )}
                    </select>
                  </span>
                  {err('kind') && <span className="field-error admin-cell-error">{err('kind')}</span>}
                </Cell>
              ) : (
                <Cell>{groupLabel(r)}</Cell>
              )}
              <TextCell
                label={`Nama ${groupLabel(r)} ${name}`}
                value={r.name}
                disabled={off}
                onChange={(v) => set(r.key, { name: v })}
                error={err('name')}
              />
              {penanda(r, err)}
              <SwitchCell
                label={`${name} aktif`}
                checked={r.isActive}
                disabled={off}
                onChange={(v) => set(r.key, { isActive: v })}
                error={err('isActive')}
              />
              <RowMenu
                label={name}
                deleted={off}
                isNew={r.isNew}
                canDelete={!r.isNew}
                onDelete={() => setDraft((d) => d && removeRow(d, r.key))}
                onRestore={() => set(r.key, { deleted: false })}
                error={err('deleted')}
              />
            </AdminRow>
          );
        })}
      </AdminTable>
    </AdminFrame>
  );
}
