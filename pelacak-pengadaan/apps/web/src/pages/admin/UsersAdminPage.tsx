import { PERMISSIONS, type UserPage, type UserRow, type UserSave } from '@pelacak/shared';
import { useAdminPage, useAdminSave, useDraft } from '../../lib/admin.ts';
import { AdminFrame, AdminRow, AdminTable, Cell, SelectCell, SwitchCell, TextCell } from './AdminFrame.tsx';
import { fieldError, fromRows, newRow, patchRow, ref, type Draft } from './draft.ts';

type Row = Draft<UserRow & { password: string; resetting: boolean }>;
const toDraft = (p: UserPage): Row[] =>
  fromRows(p.rows.map((r) => ({ ...r, password: '', resetting: false })));

export function UsersAdminPage() {
  const q = useAdminPage<UserPage>('/users');
  const { draft, setDraft, dirty } = useDraft(q.data, toDraft);
  const { save, saving, errors, message } = useAdminSave<UserPage>('/users');
  const page = q.data;
  const rows = draft ?? [];
  const set = (key: string, patch: Partial<Row>) => setDraft((d) => d && patchRow(d, key, patch));
  const roleOf = (id: string | null) => page?.roles.find((r) => r.id === id);
  // Izin ikut role. Kolom ini menunjukkan isi role yang dipilih; izinnya diubah di Role dan izin.
  const can = (r: Row, code: string) => roleOf(r.roleId)?.permissions.includes(code) ?? false;

  const add = () =>
    setDraft(
      (d) =>
        d && [
          ...d,
          newRow({
            name: '',
            username: '',
            roleId: null,
            roleName: null,
            otherRoles: [],
            permissions: [],
            isActive: true,
            mustChangePassword: true,
            activeUse: 0,
            isSelf: false,
            password: '',
            resetting: true,
          }),
        ],
    );

  const submit = async () => {
    if (!draft) return;
    const body: UserSave = {
      rows: draft.map((r) => ({
        ...ref(r),
        name: r.name,
        ...(r.isNew ? { username: r.username } : {}),
        roleId: r.roleId ?? '',
        isActive: r.isActive,
        ...(r.resetting && r.password ? { password: r.password } : {}),
      })),
    };
    await save('/users', body);
  };

  const roles = (page?.roles ?? []).map((r) => ({ value: r.id, label: r.name }));

  return (
    <AdminFrame
      title="Pengguna dan hak akses"
      addLabel="Tambah pengguna"
      onAdd={add}
      onSave={() => void submit()}
      saving={saving}
      dirty={dirty}
      message={message}
      loading={q.isPending}
      failed={q.isError}
      notes={[
        'Hanya untuk internal departemen. Finance dan vendor belum punya akses.', // scan-ok: kalimat dari mockup 15, bukan nama pihak yang dibaca kode
        `Pengguna baru dan password yang diatur ulang wajib diganti saat login berikutnya. Password paling sedikit ${page?.passwordMinLength ?? ''} huruf. Menonaktifkan pengguna langsung mengakhiri sesinya.`,
        'Harus selalu ada minimal satu admin aktif, yaitu pengguna aktif yang boleh mengelola pengguna.',
      ]}
    >
      <AdminTable
        label="Pengguna"
        columns="minmax(160px, 2fr) minmax(140px, 1fr) minmax(140px, 1fr) 120px 130px 64px 170px"
        minWidth={1000}
        heads={['Nama', 'Username', 'Role', 'Lihat log sistem', 'Ubah pengaturan', 'Status', '']}
      >
        {rows.map((r, i) => {
          const err = fieldError(errors, 'rows', i);
          const name = r.name || 'pengguna baru';
          const notes = [
            r.otherRoles.length > 0 && (
              <span key="roles" className="admin-warn">
                Juga punya role {r.otherRoles.join(', ')}. Menyimpan role lain akan menggantikan semuanya.
              </span>
            ),
            r.origActive && !r.isActive && r.activeUse > 0 && (
              <span key="pic" className="admin-warn">
                {r.name} masih PIC {r.activeUse} paket aktif. Pindahkan PIC-nya setelah ini.
              </span>
            ),
            r.resetting && (
              <span key="pw" className="admin-penanda">
                <input
                  className="admin-input"
                  type="password"
                  autoComplete="new-password"
                  aria-label={`${r.isNew ? 'Password awal' : 'Password baru'} ${name}`}
                  placeholder={r.isNew ? 'Password awal' : 'Password baru'}
                  value={r.password}
                  onChange={(e) => set(r.key, { password: e.target.value })}
                  aria-invalid={err('password') ? true : undefined}
                />
                {err('password') && <span className="field-error">{err('password')}</span>}
              </span>
            ),
          ].filter(Boolean);
          return (
            <AdminRow key={r.key} muted={!r.isActive} note={notes.length ? <>{notes}</> : null}>
              <TextCell
                label={`Nama ${name}`}
                value={r.name}
                onChange={(v) => set(r.key, { name: v })}
                error={err('name')}
              />
              {r.isNew ? (
                <TextCell
                  label="Username pengguna baru"
                  value={r.username}
                  onChange={(v) => set(r.key, { username: v.toLowerCase() })}
                  error={err('username')}
                />
              ) : (
                <Cell>{r.username}</Cell>
              )}
              <SelectCell
                label={`Role ${name}`}
                value={r.roleId ?? ''}
                placeholder={r.roleId ? undefined : 'Pilih role'}
                options={roles}
                onChange={(v) => set(r.key, { roleId: v || null })}
                error={err('roleId')}
              />
              <SwitchCell
                label={`${name} lihat log sistem (dari role)`}
                checked={can(r, PERMISSIONS.logSystemRead)}
              />
              <SwitchCell
                label={`${name} ubah pengaturan (dari role)`}
                checked={can(r, PERMISSIONS.adminManage)}
              />
              <SwitchCell
                label={`${name} aktif`}
                checked={r.isActive}
                disabled={r.isSelf}
                onChange={(v) => set(r.key, { isActive: v })}
                error={err('isActive')}
              />
              <Cell className="admin-td-menu">
                {!r.isNew && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => set(r.key, { resetting: !r.resetting, password: '' })}
                  >
                    {r.resetting ? 'Batal atur ulang' : 'Atur ulang password'}
                  </button>
                )}
                {r.isNew && (
                  <button
                    type="button"
                    className="link-btn is-danger"
                    onClick={() => setDraft((d) => d && d.filter((x) => x.key !== r.key))}
                  >
                    Buang
                  </button>
                )}
              </Cell>
            </AdminRow>
          );
        })}
      </AdminTable>
    </AdminFrame>
  );
}
