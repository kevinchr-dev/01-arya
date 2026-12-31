import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import type { SlaPage, SlaSave } from '@pelacak/shared';
import { useAdminPage, useAdminSave, useDraft } from '../../lib/admin.ts';
import {
  AdminFrame,
  AdminRow,
  AdminTable,
  Cell,
  NumberCell,
  RowMenu,
  SelectCell,
  SwitchCell,
  tempKey,
} from './AdminFrame.tsx';
import { useAdminMaster } from './master.ts';

interface CellDraft {
  id?: string;
  version?: string;
  targetDays: number | null;
}
interface RowDraft {
  key: string;
  isNew: boolean;
  stageId: string;
  partyId: string;
  isDefault: boolean;
  stageName: string;
  stageActive: boolean;
  partyName: string;
  warningPct: number | null;
  isActive: boolean;
  cells: Record<string, CellDraft>;
}

const toDraft = (p: SlaPage): RowDraft[] =>
  p.rows.map((r) => ({
    key: `${r.stageId}:${r.partyId}`,
    isNew: false,
    stageId: r.stageId,
    partyId: r.partyId,
    isDefault: r.isDefault,
    stageName: r.stageName,
    stageActive: r.stageActive,
    partyName: r.partyName,
    warningPct: r.warningPct,
    isActive: r.isActive,
    cells: Object.fromEntries(
      p.priorities.map((pr) => {
        const c = r.cells[pr.id];
        return [pr.id, c ? { id: c.id, version: c.version, targetDays: c.targetDays } : { targetDays: null }];
      }),
    ),
  }));

export function SlaAdminPage() {
  const [params, setParams] = useSearchParams();
  const workflowId = params.get('workflowId');
  const path = workflowId ? `/sla?workflowId=${workflowId}` : '/sla';
  const q = useAdminPage<SlaPage>(path);
  const master = useAdminMaster();
  const { draft, setDraft, dirty } = useDraft(q.data, toDraft);
  const { save, saving, errors, message } = useAdminSave<SlaPage>(path);
  const page = q.data;
  const rows = draft ?? [];

  const gaps = useMemo(
    () =>
      rows.filter((r) => r.isDefault && r.stageActive).length === 0
        ? 0
        : rows
            .filter((r) => r.isDefault && r.stageActive)
            .reduce(
              (n, r) =>
                n +
                (page?.priorities ?? []).filter((p) => !r.isActive || r.cells[p.id]?.targetDays == null)
                  .length,
              0,
            ),
    [rows, page],
  );

  const set = (key: string, patch: Partial<RowDraft>) =>
    setDraft((d) => d && d.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const setCell = (key: string, priorityId: string, targetDays: number | null) =>
    setDraft(
      (d) =>
        d &&
        d.map((r) =>
          r.key === key
            ? { ...r, cells: { ...r.cells, [priorityId]: { ...r.cells[priorityId], targetDays } } }
            : r,
        ),
    );

  const add = () =>
    setDraft(
      (d) =>
        d && [
          ...d,
          {
            key: tempKey(),
            isNew: true,
            stageId: '',
            partyId: '',
            isDefault: false,
            stageName: '',
            stageActive: true,
            partyName: '',
            warningPct: 80,
            isActive: true,
            cells: Object.fromEntries((page?.priorities ?? []).map((p) => [p.id, { targetDays: null }])),
          },
        ],
    );

  const submit = async () => {
    if (!page || !draft) return;
    const body: SlaSave = {
      workflowId: page.workflowId,
      rows: draft.map((r) => ({
        stageId: r.stageId,
        partyId: r.partyId,
        warningPct: r.warningPct as number,
        isActive: r.isActive,
        cells: page.priorities.map((p) => ({
          priorityId: p.id,
          ...r.cells[p.id],
          targetDays: r.cells[p.id]?.targetDays ?? null,
        })),
      })),
    };
    await save('/sla', body);
  };

  const stageOptions = master.stages
    .filter((s) => s.workflowId === page?.workflowId)
    .map((s) => ({ value: s.id, label: s.name }));
  const partyOptions = master.parties.filter((p) => p.isActive).map((p) => ({ value: p.id, label: p.name }));
  const pct = page ? page.priorities.length : 0;
  const columns = `minmax(150px, 1.6fr) minmax(110px, 1fr) ${'minmax(72px, 0.8fr) '.repeat(pct)} minmax(90px, 1fr) 64px 72px`;

  return (
    <AdminFrame
      title="Target SLA"
      addLabel="Tambah aturan"
      onAdd={add}
      onSave={() => void submit()}
      saving={saving}
      dirty={dirty}
      message={message}
      loading={q.isPending}
      failed={q.isError}
      toolbar={
        page && (
          <>
            {page.workflows.length > 1 && (
              <label className="admin-penanda">
                <span className="admin-subtext">Alur kerja</span>
                <select
                  className="admin-input"
                  value={page.workflowId}
                  onChange={(e) => setParams({ workflowId: e.target.value })}
                >
                  {page.workflows.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {gaps > 0 && (
              <span className="admin-gap" role="status">
                {gaps} kombinasi tahap, pemegang, dan prioritas belum punya target. Paket di sana tidak punya
                batas waktu.
              </span>
            )}
          </>
        )
      }
      notes={[
        'Target dalam hari kerja. Satu hari kerja = 24 jam, Sabtu, Minggu, dan hari libur dilewati. Perubahan berlaku untuk tahap yang dimulai setelah disimpan, jadi laporan lama tidak berubah.',
        'Tambah aturan untuk pemegang selain pemegang awal tahap itu. Kosongkan angka untuk menghapus targetnya.',
      ]}
    >
      {page && (
        <AdminTable
          label="Target SLA"
          columns={columns}
          minWidth={560 + pct * 90}
          heads={['Tahap', 'Pemegang', ...page.priorities.map((p) => p.code), 'Peringatan (%)', 'Status', '']}
        >
          {rows.map((r, i) => {
            const err = (f: string) => errors[`rows.${i}.${f}`];
            return (
              <AdminRow key={r.key} muted={!r.isActive || !r.stageActive}>
                {r.isNew ? (
                  <SelectCell
                    label="Tahap"
                    value={r.stageId}
                    placeholder="Pilih tahap"
                    options={stageOptions}
                    onChange={(v) => set(r.key, { stageId: v })}
                    error={err('stageId')}
                  />
                ) : (
                  <Cell>
                    {r.stageName}
                    {!r.stageActive && <span className="admin-subtext">Tahap nonaktif</span>}
                  </Cell>
                )}
                {r.isNew ? (
                  <SelectCell
                    label="Pemegang"
                    value={r.partyId}
                    placeholder="Pilih pemegang"
                    options={partyOptions}
                    onChange={(v) => set(r.key, { partyId: v })}
                    error={err('partyId')}
                  />
                ) : (
                  <Cell>{r.partyName}</Cell>
                )}
                {page.priorities.map((p, j) => {
                  const value = r.cells[p.id]?.targetDays ?? null;
                  const gap = r.isDefault && r.stageActive && value === null;
                  return (
                    <NumberCell
                      key={p.id}
                      label={`${r.stageName || 'Aturan baru'}, ${p.code}, hari kerja`}
                      value={value}
                      placeholder={gap ? 'Kosong' : ''}
                      className={gap ? 'is-gap' : undefined}
                      onChange={(v) => setCell(r.key, p.id, v)}
                      error={err(`cells.${j}.targetDays`)}
                    />
                  );
                })}
                <NumberCell
                  label={`${r.stageName || 'Aturan baru'}, peringatan persen`}
                  value={r.warningPct}
                  onChange={(v) => set(r.key, { warningPct: v })}
                  error={err('warningPct')}
                />
                <SwitchCell
                  label={`${r.stageName || 'Aturan baru'} ${r.partyName} aktif`}
                  checked={r.isActive}
                  onChange={(v) => set(r.key, { isActive: v })}
                />
                {r.isNew ? (
                  <RowMenu
                    label="aturan baru"
                    deleted={false}
                    isNew
                    canDelete
                    onDelete={() => setDraft((d) => d && d.filter((x) => x.key !== r.key))}
                    onRestore={() => undefined}
                  />
                ) : (
                  <Cell>{null}</Cell>
                )}
              </AdminRow>
            );
          })}
        </AdminTable>
      )}
    </AdminFrame>
  );
}
