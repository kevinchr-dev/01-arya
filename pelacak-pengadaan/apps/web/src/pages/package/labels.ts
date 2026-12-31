// Label tampilan untuk konsep yang tetap di skema (tabel requisitions, purchase_orders, handovers, vendors) dan
// kata UI biasa. Kebetulan sama dengan nama di data master, jadi pemindai dikecualikan per baris dengan alasannya.
export const LABEL = {
  vendor: 'Vendor', // scan-ok: label kolom vendor (tabel vendors), bukan nama pihak
  more: 'Lainnya', // scan-ok: judul menu tindakan, bukan jenis dokumen
  held: 'Ditunda', // scan-ok: keterangan status paket yang ditunda tanpa alasan terbaca
  phone: 'Telepon', // scan-ok: judul kolom nomor telepon (vendors.phone, contacts.phone), bukan kanal
  email: 'Email', // scan-ok: judul kolom alamat email (vendors.email, contacts.email), bukan kanal
} as const;

export const DOCUMENT_LABEL = {
  rf: 'RF', // scan-ok: tabel requisitions
  po: 'PO/SPK', // scan-ok: tabel purchase_orders
  handover: 'BAST', // scan-ok: tabel handovers
} as const;
