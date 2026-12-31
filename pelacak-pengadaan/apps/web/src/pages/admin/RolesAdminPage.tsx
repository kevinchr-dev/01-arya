import { useState } from 'react';
import type { RolePage, RoleRow, RoleSave } from '@pelacak/shared';
import { useAdminPage, useAdminSave, useDraft } from '../../lib/admin.ts';
import { AdminFrame, AdminRow, AdminTable, Cell, RowMenu, ShowDeleted, TextCell } from './AdminFrame.tsx';
import { fieldError, fromRows, newRow, patchRow, ref, removeRow, type Draft } from './draft.ts';

type Row = Draft<RoleRow>;
const toDraft = (p: RolePage) => fromRows(p.rows);

/** Role dan izin (belum ada di mockup). Izin melekat ke role; pengguna mendapat izin lewat role-nya. */
export function RolesAdminPage() {
  const q = useAdminPage<RolePage>('/roles');
  const { draft, setDraft, dirty } = useDraft(q.data, toDraft);
  const { save, saving, errors, message } = useAdminSave<RolePage>('/roles');
  const [showDeleted, setShowDeleted] = useState(false);
  const page = q.data;
  const rows = draft ?? [];
  const set = (key: string, patch: Partial<Row>) => setDraft((d) => d && patchRow(d, key, patch));
  const toggle = (r: Row, code: string, on: boolean) =>
    set(r.key, {
      permissions: on ? [...r.permissions, code].sort() : r.permissions.filter((c) => c !== code),
    });

  const submit = async () => {
    if (!draft) return;
    const body: RoleSave = {
      rows: draft.map((r) => ({ ...ref(r), name: r.name, permissions: r.permissions })),
    };
    await save('/roles', body);
  };

  return (
    <AdminFrame
      title="Role dan izin"
      addLabel="Tambah role"
      onAdd={() => setDraft((d) => d && [...d, newRow({ name: '', permissions: [], userCount: 0 })])}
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
        'Izin berlaku untuk semua pengguna dengan role itu, mulai permintaan berikutnya.',
        'Role yang masih dipakai pengguna tidak bisa dihapus. Harus selalu ada minimal satu admin aktif.',
      ]}
    >
      <AdminTable
        label="Role"
        columns="minmax(200px, 2fr) 120px 72px"
        minWidth={520}
        heads={['Nama role', 'Pengguna aktif', '']}
      >
        {rows.map((r, i) => {
          if (r.origDeleted && !showDeleted) return null;
          const err = fieldError(errors, 'rows', i);
          const off = r.deleted;
          const name = r.name || 'role baru';
          return (
            <AdminRow
              key={r.key}
              muted={off}
              note={
                <fieldset className="admin-perms" disabled={off}>
                  <legend className="visually-hidden">Izin {name}</legend>
                  {(page?.permissions ?? []).map((p) => (
                    <label key={p.code} className="admin-perm">
                      <input
                        type="checkbox"
                        role="switch"
                        className="switch"
                        checked={r.permissions.includes(p.code)}
                        onChange={(e) => toggle(r, p.code, e.target.checked)}
                      />
                      <span>{p.description}</span>
                    </label>
                  ))}
                  {err('permissions') && <span className="field-error">{err('permissions')}</span>}
                </fieldset>
              }
            >
              <TextCell
                label={`Nama ${name}`}
                value={r.name}
                disabled={off}
                onChange={(v) => set(r.key, { name: v })}
                error={err('name')}
              />
              <Cell>{r.userCount}</Cell>
              <RowMenu
                label={name}
                deleted={off}
                isNew={r.isNew}
                canDelete={r.userCount === 0}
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
