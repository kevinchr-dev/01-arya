import { useState } from 'react';
import type { ContactRow, VendorPage, VendorRow, VendorSave } from '@pelacak/shared';
import { useAdminPage, useAdminSave, useDraft } from '../../lib/admin.ts';
import { Button } from '../../ui/index.ts';
import { LABEL } from '../package/labels.ts';
import {
  AdminFrame,
  AdminRow,
  AdminTable,
  inUseNote,
  RowMenu,
  SelectCell,
  ShowDeleted,
  SwitchCell,
  TextCell,
} from './AdminFrame.tsx';
import { fieldError, fromRows, newRow, patchRow, ref, removeRow, type Draft } from './draft.ts';

interface VDraft {
  vendors: Draft<VendorRow>[];
  contacts: Draft<ContactRow>[];
}
const toDraft = (p: VendorPage): VDraft => ({ vendors: fromRows(p.vendors), contacts: fromRows(p.contacts) });

/** Vendor dan kontak (belum ada di mockup; komponen sama dengan Data master). */
export function VendorsAdminPage() {
  const q = useAdminPage<VendorPage>('/vendors');
  const { draft, setDraft, dirty } = useDraft(q.data, toDraft);
  const { save, saving, errors, message } = useAdminSave<VendorPage>('/vendors');
  const [showDeleted, setShowDeleted] = useState(false);
  const page = q.data;
  const setV = (key: string, patch: Partial<Draft<VendorRow>>) =>
    setDraft((d) => d && { ...d, vendors: patchRow(d.vendors, key, patch) });
  const setC = (key: string, patch: Partial<Draft<ContactRow>>) =>
    setDraft((d) => d && { ...d, contacts: patchRow(d.contacts, key, patch) });

  const submit = async () => {
    if (!draft) return;
    const body: VendorSave = {
      vendors: draft.vendors.map((v) => ({
        ...ref(v),
        name: v.name,
        phone: v.phone,
        email: v.email,
        address: v.address,
        note: v.note,
        isActive: v.isActive,
      })),
      // Vendor baru belum punya id: kontaknya dipilih setelah vendornya tersimpan.
      contacts: draft.contacts.map((c) => ({
        ...ref(c),
        name: c.name,
        partyId: c.partyId,
        vendorId: c.vendorId,
        phone: c.phone,
        email: c.email,
        isActive: c.isActive,
      })),
    };
    await save('/vendors', body);
  };

  const parties = (page?.parties ?? []).map((p) => ({
    value: p.id,
    label: p.isActive ? p.name : `${p.name} (nonaktif)`,
  }));
  const vendors = (draft?.vendors ?? [])
    .filter((v) => !v.isNew && !v.origDeleted)
    .map((v) => ({ value: v.id, label: v.name }));
  const deletedCount =
    (draft?.vendors.filter((v) => v.origDeleted).length ?? 0) +
    (draft?.contacts.filter((c) => c.origDeleted).length ?? 0);
  const opt = (v: string) => v || null;

  return (
    <AdminFrame
      title="Vendor dan kontak"
      extraActions={
        <>
          <Button
            disabled={!draft}
            onClick={() =>
              setDraft(
                (d) =>
                  d && {
                    ...d,
                    vendors: [
                      ...d.vendors,
                      newRow({
                        name: '',
                        phone: null,
                        email: null,
                        address: null,
                        note: null,
                        isActive: true,
                        activeUse: 0,
                      }),
                    ],
                  },
              )
            }
          >
            Tambah vendor
          </Button>
          <Button
            disabled={!draft}
            onClick={() =>
              setDraft(
                (d) =>
                  d && {
                    ...d,
                    contacts: [
                      ...d.contacts,
                      newRow({
                        name: '',
                        partyId: '',
                        vendorId: null,
                        phone: null,
                        email: null,
                        isActive: true,
                      }),
                    ],
                  },
              )
            }
          >
            Tambah kontak
          </Button>
        </>
      }
      onSave={() => void submit()}
      saving={saving}
      dirty={dirty}
      message={message}
      loading={q.isPending}
      failed={q.isError}
      toolbar={<ShowDeleted value={showDeleted} onChange={setShowDeleted} count={deletedCount} />}
      notes={[
        'Kontak dipilih di form follow up. Kontak dari pihak luar bisa dikaitkan ke vendornya; kontak vendor baru bisa dipilih vendornya setelah vendor itu disimpan.',
        'Vendor dan kontak yang sudah pernah dipakai hanya bisa dinonaktifkan.',
      ]}
    >
      {draft && (
        <>
          <h2 className="admin-section-title">{LABEL.vendor}</h2>
          <AdminTable
            label={LABEL.vendor}
            columns="minmax(180px, 1.6fr) minmax(120px, 1fr) minmax(160px, 1.2fr) minmax(160px, 1.4fr) minmax(140px, 1.2fr) 64px 72px"
            minWidth={1040}
            heads={['Nama', LABEL.phone, LABEL.email, 'Alamat', 'Catatan', 'Status', '']}
          >
            {draft.vendors.map((v, i) => {
              if (v.origDeleted && !showDeleted) return null;
              const err = fieldError(errors, 'vendors', i);
              const off = v.deleted;
              const name = v.name || 'vendor baru';
              return (
                <AdminRow
                  key={v.key}
                  muted={off || !v.isActive}
                  note={inUseNote(v.name, v.activeUse, v.origActive, v.isActive)}
                >
                  <TextCell
                    label={`Nama ${name}`}
                    value={v.name}
                    disabled={off}
                    onChange={(x) => setV(v.key, { name: x })}
                    error={err('name')}
                  />
                  <TextCell
                    label={`Telepon ${name}`}
                    type="tel"
                    value={v.phone ?? ''}
                    disabled={off}
                    onChange={(x) => setV(v.key, { phone: opt(x) })}
                    error={err('phone')}
                  />
                  <TextCell
                    label={`Email ${name}`}
                    type="email"
                    value={v.email ?? ''}
                    disabled={off}
                    onChange={(x) => setV(v.key, { email: opt(x) })}
                    error={err('email')}
                  />
                  <TextCell
                    label={`Alamat ${name}`}
                    value={v.address ?? ''}
                    disabled={off}
                    onChange={(x) => setV(v.key, { address: opt(x) })}
                    error={err('address')}
                  />
                  <TextCell
                    label={`Catatan ${name}`}
                    value={v.note ?? ''}
                    disabled={off}
                    onChange={(x) => setV(v.key, { note: opt(x) })}
                    error={err('note')}
                  />
                  <SwitchCell
                    label={`${name} aktif`}
                    checked={v.isActive}
                    disabled={off}
                    onChange={(x) => setV(v.key, { isActive: x })}
                  />
                  <RowMenu
                    label={name}
                    deleted={off}
                    isNew={v.isNew}
                    canDelete
                    onDelete={() => setDraft((d) => d && { ...d, vendors: removeRow(d.vendors, v.key) })}
                    onRestore={() => setV(v.key, { deleted: false })}
                    error={err('deleted')}
                  />
                </AdminRow>
              );
            })}
          </AdminTable>

          <h2 className="admin-section-title">Kontak</h2>
          <AdminTable
            label="Kontak"
            columns="minmax(160px, 1.4fr) minmax(130px, 1fr) minmax(160px, 1.2fr) minmax(120px, 1fr) minmax(160px, 1.2fr) 64px 72px"
            minWidth={1000}
            heads={['Nama', 'Pihak', LABEL.vendor, LABEL.phone, LABEL.email, 'Status', '']}
          >
            {draft.contacts.map((c, i) => {
              if (c.origDeleted && !showDeleted) return null;
              const err = fieldError(errors, 'contacts', i);
              const off = c.deleted;
              const name = c.name || 'kontak baru';
              const internal = page?.parties.find((p) => p.id === c.partyId)?.isInternal ?? false;
              return (
                <AdminRow key={c.key} muted={off || !c.isActive}>
                  <TextCell
                    label={`Nama ${name}`}
                    value={c.name}
                    disabled={off}
                    onChange={(x) => setC(c.key, { name: x })}
                    error={err('name')}
                  />
                  <SelectCell
                    label={`Pihak ${name}`}
                    value={c.partyId}
                    placeholder={c.partyId ? undefined : 'Pilih pihak'}
                    options={parties}
                    disabled={off}
                    onChange={(x) => setC(c.key, { partyId: x })}
                    error={err('partyId')}
                  />
                  <SelectCell
                    label={`Vendor ${name}`}
                    value={c.vendorId ?? ''}
                    placeholder="Tanpa vendor"
                    options={vendors}
                    disabled={off || internal}
                    onChange={(x) => setC(c.key, { vendorId: opt(x) })}
                    error={err('vendorId')}
                  />
                  <TextCell
                    label={`Telepon ${name}`}
                    type="tel"
                    value={c.phone ?? ''}
                    disabled={off}
                    onChange={(x) => setC(c.key, { phone: opt(x) })}
                    error={err('phone')}
                  />
                  <TextCell
                    label={`Email ${name}`}
                    type="email"
                    value={c.email ?? ''}
                    disabled={off}
                    onChange={(x) => setC(c.key, { email: opt(x) })}
                    error={err('email')}
                  />
                  <SwitchCell
                    label={`${name} aktif`}
                    checked={c.isActive}
                    disabled={off}
                    onChange={(x) => setC(c.key, { isActive: x })}
                  />
                  <RowMenu
                    label={name}
                    deleted={off}
                    isNew={c.isNew}
                    canDelete
                    onDelete={() => setDraft((d) => d && { ...d, contacts: removeRow(d.contacts, c.key) })}
                    onRestore={() => setC(c.key, { deleted: false })}
                    error={err('deleted')}
                  />
                </AdminRow>
              );
            })}
          </AdminTable>
        </>
      )}
    </AdminFrame>
  );
}
