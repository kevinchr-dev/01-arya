import { useState } from 'react';
import type { PriorityRow, PrioritySave } from '@pelacak/shared';
import { useAdminPage, useAdminSave, useDraft } from '../../lib/admin.ts';
import {
  AdminFrame,
  AdminRow,
  AdminTable,
  Cell,
  inUseNote,
  RowMenu,
  ShowDeleted,
  SwitchCell,
  TextCell,
} from './AdminFrame.tsx';
import { fieldError, fromRows, newRow, ref, removeRow, patchRow, type Draft } from './draft.ts';

type Row = Draft<PriorityRow>;

export function PrioritiesAdminPage() {
  const q = useAdminPage<PriorityRow[]>('/priorities');
  const { draft, setDraft, dirty } = useDraft(q.data, fromRows);
  const { save, saving, errors, message } = useAdminSave<PriorityRow[]>('/priorities');
  const [showDeleted, setShowDeleted] = useState(false);
  const rows = draft ?? [];
  const set = (key: string, patch: Partial<Row>) => setDraft((d) => d && patchRow(d, key, patch));

  const add = () =>
    setDraft(
      (d) =>
        d && [
          ...d,
          newRow({
            code: '',
            name: '',
            level: 0,
            guideQuestion: '',
            guideExample: null,
            requiresReason: false,
            isActive: true,
            activeUse: 0,
            everUsed: false,
          }),
        ],
    );

  const submit = async () => {
    if (!draft) return;
    const body: PrioritySave = {
      rows: draft.map((r) => ({
        ...ref(r),
        code: r.code,
        name: r.name,
        guideQuestion: r.guideQuestion,
        guideExample: r.guideExample,
        requiresReason: r.requiresReason,
        isActive: r.isActive,
      })),
    };
    await save('/priorities', body);
  };

  return (
    <AdminFrame
      title="Prioritas"
      addLabel="Tambah tingkat"
      onAdd={add}
      onSave={() => void submit()}
      saving={saving}
      dirty={dirty}
      message={message}
      loading={q.isPending}
      failed={q.isError}
      toolbar={
        <ShowDeleted
          value={showDeleted}
          onChange={setShowDeleted}
          count={rows.filter((r) => r.origDeleted).length}
        />
      }
      notes={[
        'Teks panduan di sini muncul di form project baru dan di board. Tingkat baru ditaruh paling bawah, sesudah tingkat yang sudah ada.',
        'Prioritas yang sudah pernah dipakai hanya bisa dinonaktifkan.',
      ]}
    >
      <AdminTable
        label="Prioritas"
        columns="64px minmax(110px, 1fr) minmax(200px, 2.4fr) minmax(160px, 1.8fr) 96px 64px 72px"
        heads={['Kode', 'Nama', 'Pertanyaan penentu', 'Contoh', 'Wajib alasan', 'Status', '']}
      >
        {rows.map((r, i) => {
          if (r.origDeleted && !showDeleted) return null;
          const err = fieldError(errors, 'rows', i);
          const off = r.deleted;
          return (
            <AdminRow
              key={r.key}
              muted={off || !r.isActive}
              note={inUseNote(r.name, r.activeUse, r.origActive, r.isActive)}
            >
              {r.isNew ? (
                <TextCell
                  label="Kode prioritas baru"
                  value={r.code}
                  placeholder="P5"
                  onChange={(v) => set(r.key, { code: v.toUpperCase() })}
                  error={err('code')}
                />
              ) : (
                <Cell>{r.code}</Cell>
              )}
              <TextCell
                label={`Nama ${r.code}`}
                value={r.name}
                disabled={off}
                onChange={(v) => set(r.key, { name: v })}
                error={err('name')}
              />
              <TextCell
                label={`Pertanyaan penentu ${r.code}`}
                value={r.guideQuestion}
                disabled={off}
                onChange={(v) => set(r.key, { guideQuestion: v })}
                error={err('guideQuestion')}
              />
              <TextCell
                label={`Contoh ${r.code}`}
                value={r.guideExample ?? ''}
                disabled={off}
                onChange={(v) => set(r.key, { guideExample: v || null })}
                error={err('guideExample')}
              />
              <SwitchCell
                label={`${r.code} wajib alasan`}
                checked={r.requiresReason}
                disabled={off}
                onChange={(v) => set(r.key, { requiresReason: v })}
              />
              <SwitchCell
                label={`${r.code} aktif`}
                checked={r.isActive}
                disabled={off}
                onChange={(v) => set(r.key, { isActive: v })}
                error={err('isActive')}
              />
              <RowMenu
                label={r.code || 'prioritas baru'}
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
