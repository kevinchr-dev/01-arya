import { useState } from 'react';
import { useSearchParams } from 'react-router';
import type { StagePage, StageRow, StageSave } from '@pelacak/shared';
import { useAdminPage, useAdminSave, useDraft } from '../../lib/admin.ts';
import { DOCUMENT_LABEL } from '../package/labels.ts';
import {
  AdminFrame,
  AdminRow,
  AdminTable,
  inUseNote,
  NumberCell,
  RowMenu,
  SelectCell,
  ShowDeleted,
  SwitchCell,
  TextCell,
} from './AdminFrame.tsx';
import { fieldError, fromRows, newRow, patchRow, ref, removeRow, type Draft } from './draft.ts';
import { useAdminMaster } from './master.ts';

type Row = Draft<StageRow>;
const toDraft = (p: StagePage) => fromRows(p.rows);

export function StagesAdminPage() {
  const [params, setParams] = useSearchParams();
  const workflowId = params.get('workflowId');
  const path = workflowId ? `/stages?workflowId=${workflowId}` : '/stages';
  const q = useAdminPage<StagePage>(path);
  const master = useAdminMaster();
  const { draft, setDraft, dirty } = useDraft(q.data, toDraft);
  const { save, saving, errors, message } = useAdminSave<StagePage>(path);
  const [showDeleted, setShowDeleted] = useState(false);
  const page = q.data;
  const rows = draft ?? [];
  const set = (key: string, patch: Partial<Row>) => setDraft((d) => d && patchRow(d, key, patch));

  const parties = master.parties.map((p) => ({
    value: p.id,
    label: p.isActive ? p.name : `${p.name} (nonaktif)`,
  }));
  const documents = Object.entries(DOCUMENT_LABEL).map(([value, label]) => ({ value, label }));

  const add = () =>
    setDraft((d) => {
      if (!d) return d;
      const next = Math.max(0, ...d.filter((r) => !r.deleted).map((r) => r.position)) + 1;
      return [
        ...d,
        newRow({
          name: '',
          position: next,
          defaultPartyId: '',
          evidenceRequired: true,
          requiresDocument: null,
          isActive: true,
          activeUse: 0,
          everUsed: false,
        }),
      ];
    });

  const submit = async () => {
    if (!page || !draft) return;
    const body: StageSave = {
      workflowId: page.workflowId,
      rows: draft.map((r) => ({
        ...ref(r),
        name: r.name,
        position: r.position,
        defaultPartyId: r.defaultPartyId,
        evidenceRequired: r.evidenceRequired,
        requiresDocument: r.requiresDocument,
        isActive: r.isActive,
      })),
    };
    await save('/stages', body);
  };

  return (
    <AdminFrame
      title={page ? `Alur kerja: ${page.workflowName}` : 'Alur kerja'}
      addLabel="Tambah tahap"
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
            <ShowDeleted
              value={showDeleted}
              onChange={setShowDeleted}
              count={rows.filter((r) => r.origDeleted).length}
            />
          </>
        )
      }
      notes={[
        'Nama dan urutan tahap bisa diganti. Tahap yang sudah pernah dipakai hanya bisa dinonaktifkan.',
        'Dokumen wajib: setiap RF aktif harus sudah punya dokumen itu sebelum paket masuk tahap ini. Alur kerja baru ditambah di Data master.',
      ]}
    >
      <AdminTable
        label="Tahap alur kerja"
        columns="84px minmax(180px, 2fr) minmax(150px, 1.6fr) 96px minmax(130px, 1fr) 64px 72px"
        heads={['Urutan', 'Nama tahap', 'Pemegang awal', 'Bukti wajib', 'Dokumen wajib', 'Status', '']}
      >
        {rows.map((r, i) => {
          if (r.origDeleted && !showDeleted) return null;
          const err = fieldError(errors, 'rows', i);
          const off = r.deleted;
          const name = r.name || 'tahap baru';
          return (
            <AdminRow
              key={r.key}
              muted={off || !r.isActive}
              note={inUseNote(r.name, r.activeUse, r.origActive, r.isActive)}
            >
              <NumberCell
                label={`Urutan ${name}`}
                value={r.position}
                disabled={off}
                onChange={(v) => set(r.key, { position: v ?? 0 })}
                error={err('position')}
              />
              <TextCell
                label={`Nama ${name}`}
                value={r.name}
                disabled={off}
                onChange={(v) => set(r.key, { name: v })}
                error={err('name')}
              />
              <SelectCell
                label={`Pemegang awal ${name}`}
                value={r.defaultPartyId}
                placeholder={r.defaultPartyId ? undefined : 'Pilih pemegang'}
                options={parties}
                disabled={off}
                onChange={(v) => set(r.key, { defaultPartyId: v })}
                error={err('defaultPartyId')}
              />
              <SwitchCell
                label={`${name} bukti wajib`}
                checked={r.evidenceRequired}
                disabled={off}
                onChange={(v) => set(r.key, { evidenceRequired: v })}
              />
              <SelectCell
                label={`${name} dokumen wajib`}
                value={r.requiresDocument ?? ''}
                placeholder="Tidak ada"
                options={documents}
                disabled={off}
                onChange={(v) => set(r.key, { requiresDocument: (v || null) as Row['requiresDocument'] })}
                error={err('requiresDocument')}
              />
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
                canDelete={!r.everUsed}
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
