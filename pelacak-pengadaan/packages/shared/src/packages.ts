import { z } from 'zod';

// ---------------------------------------------------------------- isian bersama

const text = (label: string, max = 4000) =>
  z
    .string(`Isi ${label}.`)
    .trim()
    .min(1, `Isi ${label}.`)
    .max(max, `${label[0]!.toUpperCase()}${label.slice(1)} terlalu panjang.`);
const optionalText = (max = 4000) =>
  z
    .string()
    .trim()
    .max(max, 'Isian terlalu panjang.')
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
const day = (msg: string) => z.iso.date(msg);
const optionalDay = (msg: string) =>
  z.iso
    .date(msg)
    .optional()
    .nullable()
    .transform((v) => v ?? null);
const amount = z
  .number('Nilai harus angka.')
  .nonnegative('Nilai tidak boleh negatif.')
  .max(999_999_999_999_999, 'Nilai terlalu besar.')
  .multipleOf(0.01, 'Nilai paling banyak dua angka di belakang koma.')
  .optional()
  .nullable()
  .transform((v) => v ?? null);
/** Waktu kejadian: wajib, ISO dengan zona. Server menolak masa depan. */
const occurredAt = z.iso.datetime({ offset: true, error: 'Isi tanggal dan jam.' });
const updatedAt = z.iso.datetime({ offset: true, error: 'Muat ulang halaman, lalu coba lagi.' });

// ---------------------------------------------------------------- follow up

export const RESPONSES = ['answered', 'promised', 'no_response'] as const;
export type FollowupResponse = (typeof RESPONSES)[number];

export const followupInput = z
  .object({
    /** RF yang dibahas. "all" = semua RF. Wajib dipilih kalau RF aktif lebih dari satu. */
    requisitionId: z
      .union([z.uuid(), z.literal('all')])
      .optional()
      .nullable(),
    occurredAt,
    contactId: z.uuid().optional().nullable(),
    /** Kontak baru yang dibuat di tempat, kalau contactId kosong. */
    newContact: z
      .object({ name: text('nama kontak', 200), phone: optionalText(50) })
      .optional()
      .nullable(),
    channelId: z.uuid('Pilih kanal.'),
    question: text('yang ditanyakan'),
    response: z.enum(RESPONSES, 'Pilih respons.'),
    answer: optionalText(),
    promise: z
      .object({ what: text('yang dijanjikan', 1000), promisedFor: day('Isi tanggal janji.') })
      .optional()
      .nullable(),
    noEvidence: z
      .object({ reason: text('alasan tidak ada bukti', 1000), witness: optionalText(200) })
      .optional()
      .nullable(),
    nextAction: text('langkah berikutnya', 1000),
    nextActionBy: z.uuid('Pilih siapa yang mengerjakan langkah berikutnya.'),
    nextFollowupOn: optionalDay('Tanggal follow up lagi tidak valid.'),
    /** Bola berpindah: pemegang dan tahap baru. */
    move: z
      .object({ partyId: z.uuid('Pilih pemegang baru.'), stageId: z.uuid('Pilih tahap baru.') })
      .optional()
      .nullable(),
  })
  .superRefine((v, ctx) => {
    if (!v.contactId && !v.newContact)
      ctx.addIssue({ code: 'custom', path: ['contactId'], message: 'Pilih kontak.' });
    if (v.response !== 'no_response' && !v.answer)
      ctx.addIssue({ code: 'custom', path: ['answer'], message: 'Isi jawaban mereka.' });
    if (v.response === 'promised' && !v.promise)
      ctx.addIssue({
        code: 'custom',
        path: ['promise.what'],
        message: 'Isi yang dijanjikan dan tanggalnya.',
      });
  });
export type FollowupInput = z.input<typeof followupInput>;

// ---------------------------------------------------------------- perpindahan, tunda, lanjutkan, tutup

export const transitionInput = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('move'),
    stageId: z.uuid('Pilih tahap.'),
    partyId: z.uuid('Pilih pemegang.'),
    /** Wajib (alasan "return") kalau pindah ke tahap sebelumnya. */
    reasonId: z.uuid().optional().nullable(),
    occurredAt,
    note: optionalText(2000),
  }),
  z.object({
    kind: z.literal('hold'),
    reasonId: z.uuid('Pilih alasan menunda.'),
    occurredAt,
    note: optionalText(2000),
  }),
  z.object({ kind: z.literal('resume'), occurredAt, note: optionalText(2000) }),
]);
export type TransitionInput = z.input<typeof transitionInput>;

export const closeInput = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('completed'), occurredAt, note: optionalText(2000) }),
  z.object({
    outcome: z.literal('cancelled'),
    reasonId: z.uuid('Pilih alasan pembatalan.'),
    occurredAt,
    note: optionalText(2000),
  }),
]);
export type CloseInput = z.input<typeof closeInput>;

// ---------------------------------------------------------------- RF, PO/SPK, BAST

export const requisitionInput = z.object({
  number: text('nomor RF', 100),
  submittedOn: day('Isi tanggal pengajuan.'),
  amount,
  occurredAt,
});
export type RequisitionInput = z.input<typeof requisitionInput>;

export const purchaseOrderInput = z.object({
  requisitionId: z.uuid('Pilih RF.'),
  vendorId: z.uuid('Pilih vendor.'),
  kind: z.enum(['PO', 'SPK'], 'Pilih jenis dokumen.'),
  number: text('nomor PO/SPK', 100),
  issuedOn: day('Isi tanggal terbit.'),
  amount,
  deliveryDue: optionalDay('Batas pengiriman tidak valid.'),
  occurredAt,
});
export type PurchaseOrderInput = z.input<typeof purchaseOrderInput>;

export const handoverInput = z.object({
  purchaseOrderId: z.uuid('Pilih PO/SPK.'),
  number: text('nomor BAST', 100),
  signedOn: day('Isi tanggal tanda tangan.'),
  occurredAt,
});
export type HandoverInput = z.input<typeof handoverInput>;

export const DOCUMENT_KINDS = ['requisition', 'purchase_order', 'handover'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];
export const cancelDocumentInput = z.object({
  kind: z.enum(DOCUMENT_KINDS),
  id: z.uuid(),
  reason: text('alasan pembatalan', 1000),
  occurredAt,
});
export type CancelDocumentInput = z.input<typeof cancelDocumentInput>;

// ---------------------------------------------------------------- vendor paket, janji, kontak, project

export const inviteVendorInput = z
  .object({
    vendorId: z.uuid().optional().nullable(),
    /** Vendor baru kalau belum ada di daftar. */
    newVendorName: optionalText(200),
    invitedOn: day('Isi tanggal undangan.'),
  })
  .refine((v) => v.vendorId || v.newVendorName, {
    path: ['vendorId'],
    message: 'Pilih vendor atau tulis nama vendor baru.',
  });
export type InviteVendorInput = z.input<typeof inviteVendorInput>;

export const updatePackageVendorInput = z.object({
  respondedOn: optionalDay('Tanggal balasan tidak valid.'),
  quotedAmount: amount,
  isWinner: z.boolean(),
  note: optionalText(2000),
  updatedAt,
});
export type UpdatePackageVendorInput = z.input<typeof updatePackageVendorInput>;

export const commitmentResultInput = z.object({
  fulfilledOn: day('Isi tanggal janji dipenuhi.'),
  note: optionalText(2000),
});
export type CommitmentResultInput = z.input<typeof commitmentResultInput>;

export const contactInput = z.object({
  partyId: z.uuid('Pilih pihak.'),
  vendorId: z.uuid().optional().nullable(),
  name: text('nama kontak', 200),
  phone: optionalText(50),
});
export type ContactInput = z.input<typeof contactInput>;

export const updateProjectInput = z.object({
  name: z.string().trim().min(1, 'Isi nama project.').max(200, 'Nama project terlalu panjang.').optional(),
  description: optionalText(4000).optional(),
  priorityId: z.uuid('Pilih prioritas.').optional(),
  priorityReason: optionalText(2000).optional(),
  dueDate: optionalDay('Due date tidak valid.').optional(),
  picId: z.uuid('Pilih PIC.').optional(),
  updatedAt,
});
export type UpdateProjectInput = z.input<typeof updateProjectInput>;

// ---------------------------------------------------------------- koreksi dan bukti

export const correctionInput = z.object({
  action: z.enum(['amend', 'void'], 'Pilih jenis koreksi.'),
  /** amend: waktu kejadian yang benar. */
  occurredAt: occurredAt.optional().nullable(),
  /** amend perpindahan: tahap atau pemegang yang benar. */
  stageId: z.uuid().optional().nullable(),
  partyId: z.uuid().optional().nullable(),
  /** amend isi teks: teks yang benar. Entri asli tetap ada; ini tersimpan sebagai nilai baru. */
  text: optionalText(4000),
  explanation: text('penjelasan koreksi', 2000),
});
export type CorrectionInput = z.input<typeof correctionInput>;

export const redactionInput = z.object({ reason: text('alasan menghapus isi file', 1000) });
export type RedactionInput = z.input<typeof redactionInput>;

export const actionResult = z.object({ eventId: z.string().nullable(), id: z.string().nullable() });
export type ActionResult = z.infer<typeof actionResult>;

// ---------------------------------------------------------------- detail paket

export interface Segment {
  eventId: string;
  seq: number;
  stageName: string;
  partyId: string;
  partyName: string;
  isPaused: boolean;
  startedAt: string;
  endedAt: string | null;
  workSeconds: number;
}

export interface PartyTotal {
  partyId: string;
  partyName: string;
  activeSeconds: number;
  pausedSeconds: number;
  followupCount: number;
  missedCommitments: number;
  stageNames: string[];
}

export interface CommitmentRow {
  id: string;
  partyName: string;
  contactName: string;
  what: string;
  promisedFor: string;
  fulfilledOn: string | null;
  status: 'kept' | 'missed' | 'waiting';
}

export interface RequisitionRow {
  requisitionId: string;
  rfNumber: string;
  submittedOn: string;
  rfAmount: string | null;
  purchaseOrderId: string | null;
  poKind: string | null;
  poNumber: string | null;
  vendorName: string | null;
  handoverId: string | null;
  handoverNumber: string | null;
  status: 'cancelled' | 'waiting_po' | 'waiting_handover' | 'done';
  cancelReason: string | null;
}

export interface PackageVendorRow {
  id: string;
  vendorId: string;
  vendorName: string;
  invitedOn: string;
  respondedOn: string | null;
  quotedAmount: string | null;
  isWinner: boolean;
  note: string | null;
  updatedAt: string;
}

export interface SiblingPackage {
  packageId: string;
  packageName: string;
  document: { rfNumbers: string[]; poNumbers: string[] };
  stageName: string | null;
  outcome: string | null;
  isPaused: boolean;
  pauseReason: string | null;
}

export interface PackageDetail {
  packageId: string;
  projectId: string;
  projectName: string;
  projectDescription: string | null;
  projectUpdatedAt: string;
  packageName: string;
  workflowId: string;
  priorityId: string;
  priorityCode: string;
  priorityLevel: number;
  priorityReason: string | null;
  dueDate: string | null;
  picId: string;
  picName: string;
  estimatedValue: string | null;
  stageId: string | null;
  stageName: string | null;
  partyId: string | null;
  partyName: string | null;
  reasonId: string | null;
  outcome: 'completed' | 'cancelled' | null;
  isPaused: boolean;
  pauseReason: string | null;
  startedAt: string | null;
  targetDays: number | null;
  usedSeconds: number | null;
  remainingSeconds: number | null;
  dueAt: string | null;
  slaStatus: 'late' | 'near' | 'ok' | 'none' | 'paused' | 'closed';
  rfNumbers: string[];
  poNumbers: string[];
  segments: Segment[];
  partyTotals: PartyTotal[];
  commitments: CommitmentRow[];
  requisitions: RequisitionRow[];
  vendors: PackageVendorRow[];
  siblings: SiblingPackage[];
  lastFollowup: {
    occurredAt: string;
    channelName: string;
    summary: string;
    promiseWhat: string | null;
    promisedFor: string | null;
  } | null;
  /** Ada RF yang belum dimiliki? Untuk tombol yang tidak boleh dipakai. */
  canDeleteProject: boolean;
}

export interface EventAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  redacted: boolean;
}

export interface PackageEvent {
  id: string;
  seq: number;
  prevSeq: number | null;
  eventType: 'created' | 'transition' | 'closed' | 'followup' | 'document' | 'change' | 'note' | 'correction';
  /** Waktu yang berlaku: hasil koreksi kalau ada. */
  occurredAt: string;
  originalOccurredAt: string;
  recordedAt: string;
  recordedLate: boolean;
  recordedById: string;
  recordedByName: string;
  summary: string;
  stageId: string | null;
  stageName: string | null;
  partyId: string | null;
  partyName: string | null;
  reasonName: string | null;
  isPaused: boolean;
  outcome: string | null;
  /** Perpindahan: pemegang sebelumnya dan berapa lama ia memegang (detik kerja, dari v_segments). */
  fromPartyName: string | null;
  fromStageName: string | null;
  heldSeconds: number | null;
  rfNumber: string | null;
  sourceEventSeq: number | null;
  followup: {
    contactName: string;
    channelName: string;
    question: string;
    response: 'answered' | 'promised' | 'no_response';
    answer: string | null;
    nextAction: string;
    nextActionByName: string;
    nextFollowupOn: string | null;
    noEvidenceReason: string | null;
    witness: string | null;
    commitment: {
      id: string;
      what: string;
      promisedFor: string;
      status: 'kept' | 'missed' | 'waiting';
      fulfilledOn: string | null;
    } | null;
  } | null;
  attachments: EventAttachment[];
  /** Kejadian koreksi: kejadian yang dikoreksinya. */
  correction: {
    targetSeq: number;
    action: 'amend' | 'void';
    newText: string | null;
    newOccurredAt: string | null;
  } | null;
  /** Koreksi yang diterapkan ke kejadian ini, terbaru terakhir. */
  corrections: {
    seq: number;
    action: 'amend' | 'void';
    explanation: string;
    newText: string | null;
    recordedByName: string;
    recordedAt: string;
  }[];
  isVoided: boolean;
}

export const EVENT_FILTERS = ['all', 'followup', 'transition'] as const;
export type EventFilter = (typeof EVENT_FILTERS)[number];
export const eventsQuery = z.object({
  type: z.enum(EVENT_FILTERS).default('all'),
  limit: z.coerce.number().int().min(1).max(200).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
export interface PackageEvents {
  items: PackageEvent[];
  total: number;
}
