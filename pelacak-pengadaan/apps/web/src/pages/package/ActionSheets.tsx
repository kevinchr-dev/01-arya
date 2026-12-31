import { useId, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  formatDayShort,
  formatDuration,
  isoToLocalParts,
  zonedLocalToIso,
  type ActionResult,
  type CommitmentRow,
  type Created,
  type EventAttachment,
  type PackageEvent,
  type PackageVendorRow,
  type RequisitionRow,
} from '@pelacak/shared';
import { useAction } from '../../lib/packages.ts';
import {
  Button,
  DiscardPrompt,
  FilePicker,
  FormLine,
  FormStack,
  SegmentedControl,
  Sheet,
  SheetBar,
  Switch,
  useToast,
} from '../../ui/index.ts';
import type { PackageContext } from './PackagePage.tsx';
import { money } from './format.ts';
import { DOCUMENT_LABEL, LABEL } from './labels.ts';

export type OpenAction =
  | { kind: 'move' }
  | { kind: 'hold' }
  | { kind: 'resume' }
  | { kind: 'complete' }
  | { kind: 'cancel' }
  | { kind: 'project' }
  | { kind: 'deleteProject' }
  | { kind: 'requisition' }
  | { kind: 'document'; requisitionId: string }
  | { kind: 'inviteVendor' }
  | { kind: 'vendor'; vendor: PackageVendorRow }
  | { kind: 'addPackage' }
  | { kind: 'commitment'; commitment: CommitmentRow }
  | { kind: 'correct'; event: PackageEvent }
  | { kind: 'redact'; attachment: EventAttachment };

type Props = { ctx: PackageContext; onClose: () => void };

export function ActionSheets({ ctx, action, onClose }: Props & { action: OpenAction }) {
  switch (action.kind) {
    case 'move':
      return <MoveSheet ctx={ctx} onClose={onClose} />;
    case 'hold':
      return <HoldSheet ctx={ctx} onClose={onClose} />;
    case 'resume':
      return <ResumeSheet ctx={ctx} onClose={onClose} />;
    case 'complete':
      return <CompleteSheet ctx={ctx} onClose={onClose} />;
    case 'cancel':
      return <CancelSheet ctx={ctx} onClose={onClose} />;
    case 'project':
      return <ProjectSheet ctx={ctx} onClose={onClose} />;
    case 'deleteProject':
      return <DeleteProjectSheet ctx={ctx} onClose={onClose} />;
    case 'requisition':
      return <RequisitionSheet ctx={ctx} onClose={onClose} />;
    case 'document': {
      const rf = ctx.pkg.requisitions.find((r) => r.requisitionId === action.requisitionId);
      return rf ? <DocumentSheet ctx={ctx} onClose={onClose} rf={rf} /> : null;
    }
    case 'inviteVendor':
      return <InviteVendorSheet ctx={ctx} onClose={onClose} />;
    case 'vendor':
      return <VendorSheet ctx={ctx} onClose={onClose} vendor={action.vendor} />;
    case 'addPackage':
      return <AddPackageSheet ctx={ctx} onClose={onClose} />;
    case 'commitment':
      return <CommitmentSheet ctx={ctx} onClose={onClose} commitment={action.commitment} />;
    case 'correct':
      return <CorrectionSheet ctx={ctx} onClose={onClose} event={action.event} />;
    case 'redact':
      return <RedactSheet ctx={ctx} onClose={onClose} attachment={action.attachment} />;
  }
}

// ---------------------------------------------------------------- kerangka bersama

type Action = ReturnType<typeof useAction>;

/** Lembar berisi satu form. Menutup form yang sudah diisi meminta konfirmasi. */
function ActionSheet({
  title,
  saveLabel = 'Simpan',
  action,
  onClose,
  onSubmit,
  children,
  canSave = true,
}: {
  title: string;
  saveLabel?: string;
  action: Action;
  onClose: () => void;
  onSubmit: () => Promise<void>;
  children: ReactNode;
  canSave?: boolean;
}) {
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState(false);
  const cancel = () => (dirty ? setAsking(true) : onClose());
  return (
    <Sheet label={title} onClose={cancel}>
      <form
        className="action-form"
        noValidate
        onChange={() => setDirty(true)}
        onSubmit={(e) => {
          e.preventDefault();
          void onSubmit();
        }}
      >
        <SheetBar
          title={title}
          onCancel={cancel}
          action={
            canSave ? (
              <Button type="submit" variant="primary" disabled={action.saving} aria-disabled={action.saving}>
                {action.saving ? 'Menyimpan…' : saveLabel}
              </Button>
            ) : undefined
          }
        />
        {asking && <DiscardPrompt onStay={() => setAsking(false)} onLeave={onClose} />}
        {action.message && (
          <p className="notice notice-error" role="alert">
            {action.message}
          </p>
        )}
        {children}
      </form>
    </Sheet>
  );
}

/** Pesan error per isian, terhubung lewat aria-describedby. */
function useErrors(action: Action) {
  const id = useId();
  return {
    err: (f: string) =>
      action.errors[f] ? (
        <span id={`${id}-${f}`} className="field-error form-error-line">
          {action.errors[f]}
        </span>
      ) : null,
    desc: (f: string) => (action.errors[f] ? `${id}-${f}` : undefined),
  };
}

/** Tanggal dan jam kejadian, bawaan sekarang, tidak boleh di masa depan. */
function useWhen(tz: string) {
  const now = useMemo(() => isoToLocalParts(new Date().toISOString(), tz), [tz]);
  const [date, setDate] = useState(now.date);
  const [time, setTime] = useState(now.time);
  const iso = () => zonedLocalToIso(`${date}T${time}`, tz);
  const fields = (error: ReactNode, label = 'Waktu kejadian') => (
    <>
      <FormLine label={`${label}, tanggal`} error={error}>
        <input
          type="date"
          className="form-control"
          value={date}
          max={now.date}
          onChange={(e) => setDate(e.target.value)}
          required
        />
      </FormLine>
      <FormLine label="Jam">
        <input
          type="time"
          step={60}
          className="form-control"
          value={time}
          onChange={(e) => setTime(e.target.value)}
          required
        />
      </FormLine>
    </>
  );
  return { iso, fields, today: now.date };
}

function Note({
  value,
  onChange,
  label = 'Catatan (opsional)',
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
}) {
  return (
    <FormStack label={label}>
      <textarea
        className="form-input"
        rows={2}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={2000}
      />
    </FormStack>
  );
}

function useDone(ctx: PackageContext, onClose: () => void) {
  const toast = useToast();
  return (msg: string) => {
    toast(msg);
    onClose();
  };
}

// ---------------------------------------------------------------- pindah tahap, tunda, lanjutkan

function MoveSheet({ ctx, onClose }: Props) {
  const { pkg, config } = ctx;
  const master = config.master!;
  const action = useAction();
  const { err, desc } = useErrors(action);
  const when = useWhen(config.timezone);
  const done = useDone(ctx, onClose);
  const stages = master.stages
    .filter((s) => s.workflowId === pkg.workflowId && (s.isActive || s.id === pkg.stageId))
    .sort((a, b) => a.position - b.position);
  const current = stages.find((s) => s.id === pkg.stageId);
  const [stageId, setStageId] = useState('');
  const [partyId, setPartyId] = useState('');
  const [reasonId, setReasonId] = useState('');
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const stage = stages.find((s) => s.id === stageId);
  const backwards = Boolean(stage && current && stage.position < current.position);
  const from = master.parties.find((p) => p.id === pkg.partyId);
  const to = master.parties.find((p) => p.id === partyId);
  const proofNeeded =
    master.settings.evidenceRequired &&
    Boolean(stage?.evidenceRequired) &&
    Boolean(from && to && from.id !== to.id && (!from.isInternal || !to.isInternal));
  const lagging =
    stage?.requiresDocument === 'po'
      ? pkg.requisitions.filter((r) => r.status === 'waiting_po')
      : stage?.requiresDocument === 'handover'
        ? pkg.requisitions.filter((r) => r.status === 'waiting_po' || r.status === 'waiting_handover')
        : [];
  const noRf = stage?.requiresDocument && pkg.requisitions.every((r) => r.status === 'cancelled');

  return (
    <ActionSheet
      title="Pindah tahap"
      action={action}
      onClose={onClose}
      onSubmit={async () => {
        const r = await action.submit<ActionResult>(`/packages/${pkg.packageId}/transitions`, {
          body: {
            kind: 'move',
            stageId,
            partyId,
            reasonId: backwards ? reasonId || null : null,
            occurredAt: when.iso(),
            note: note || null,
          },
          files,
        });
        if (r) done('Perpindahan tersimpan.');
      }}
    >
      <p className="form-note">
        Sekarang di {pkg.stageName}, dipegang {pkg.partyName}.
      </p>
      <div className="form-group">
        <FormLine label="Tahap baru" error={err('stageId')}>
          <select
            className="form-control"
            value={stageId}
            onChange={(e) => {
              setStageId(e.target.value);
              setPartyId(stages.find((s) => s.id === e.target.value)?.defaultPartyId ?? '');
            }}
            aria-describedby={desc('stageId')}
            required
          >
            <option value="">Pilih tahap</option>
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.id === pkg.stageId ? ' (sekarang)' : ''}
              </option>
            ))}
          </select>
        </FormLine>
        <FormLine label="Pemegang" error={err('partyId')}>
          <select
            className="form-control"
            value={partyId}
            onChange={(e) => setPartyId(e.target.value)}
            required
          >
            <option value="">Pilih</option>
            {master.parties
              .filter((p) => p.isActive)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </FormLine>
        {backwards && (
          <FormLine label="Alasan mundur" error={err('reasonId')}>
            <select
              className="form-control"
              value={reasonId}
              onChange={(e) => setReasonId(e.target.value)}
              aria-describedby={desc('reasonId')}
              required
            >
              <option value="">Pilih alasan</option>
              {master.reasons
                .filter((r) => r.kind === 'return' && r.isActive)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
            </select>
          </FormLine>
        )}
        <Note value={note} onChange={setNote} />
      </div>
      {(lagging.length > 0 || noRf) && (
        <p className="notice notice-warn" role="status">
          {noRf
            ? `Tahap ${stage!.name} butuh RF. Isi RF paket ini dulu.`
            : `Belum bisa pindah ke ${stage!.name}: ${lagging.map((r) => r.rfNumber).join(', ')} belum punya ${DOCUMENT_LABEL[stage!.requiresDocument!]}. Bola mengikuti RF yang paling belakang.`}
        </p>
      )}
      <div className="form-group">{when.fields(err('occurredAt'))}</div>
      <section className="form-section">
        <h3 className="form-heading">Bukti{proofNeeded ? '' : ' (opsional)'}</h3>
        <FilePicker
          files={files}
          onChange={setFiles}
          maxMb={master.settings.attachmentMaxMb}
          error={action.errors.files}
          hint={proofNeeded ? 'Wajib, karena bola pindah ke atau dari pihak luar.' : undefined}
        />
      </section>
    </ActionSheet>
  );
}

function HoldSheet({ ctx, onClose }: Props) {
  const { pkg, config } = ctx;
  const master = config.master!;
  const action = useAction();
  const { err, desc } = useErrors(action);
  const when = useWhen(config.timezone);
  const done = useDone(ctx, onClose);
  const [reasonId, setReasonId] = useState('');
  const [note, setNote] = useState('');
  const reason = master.reasons.find((r) => r.id === reasonId);
  return (
    <ActionSheet
      title="Tunda paket"
      saveLabel="Tunda"
      action={action}
      onClose={onClose}
      onSubmit={async () => {
        const r = await action.submit<ActionResult>(`/packages/${pkg.packageId}/transitions`, {
          body: { kind: 'hold', reasonId, occurredAt: when.iso(), note: note || null },
        });
        if (r) done('Paket ditunda.');
      }}
    >
      <div className="form-group">
        <FormLine label="Alasan" error={err('reasonId')}>
          <select
            className="form-control"
            value={reasonId}
            onChange={(e) => setReasonId(e.target.value)}
            aria-describedby={desc('reasonId')}
            required
          >
            <option value="">Pilih alasan</option>
            {master.reasons
              .filter((r) => r.kind === 'hold' && r.isActive)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
          </select>
        </FormLine>
        <Note value={note} onChange={setNote} />
      </div>
      <p className="form-note" aria-live="polite">
        {reason
          ? reason.pausesSla
            ? 'Hitungan SLA berhenti sampai paket dilanjutkan.'
            : 'Hitungan SLA tetap berjalan selama ditunda dengan alasan ini.'
          : `Paket tetap di ${pkg.stageName}, ${pkg.partyName}.`}
      </p>
      <div className="form-group">{when.fields(err('occurredAt'))}</div>
    </ActionSheet>
  );
}

function ResumeSheet({ ctx, onClose }: Props) {
  const { pkg, config } = ctx;
  const action = useAction();
  const { err } = useErrors(action);
  const when = useWhen(config.timezone);
  const done = useDone(ctx, onClose);
  const [note, setNote] = useState('');
  return (
    <ActionSheet
      title="Lanjutkan paket"
      saveLabel="Lanjutkan"
      action={action}
      onClose={onClose}
      onSubmit={async () => {
        const r = await action.submit<ActionResult>(`/packages/${pkg.packageId}/transitions`, {
          body: { kind: 'resume', occurredAt: when.iso(), note: note || null },
        });
        if (r) done('Paket dilanjutkan.');
      }}
    >
      <p className="form-note">
        Kembali ke {pkg.stageName}, {pkg.partyName}.
        {pkg.usedSeconds !== null
          ? ` Hitungan meneruskan dari ${formatDuration(pkg.usedSeconds, 'full')}, tidak mulai dari nol.`
          : ''}
      </p>
      <div className="form-group">
        <Note value={note} onChange={setNote} />
      </div>
      <div className="form-group">{when.fields(err('occurredAt'))}</div>
    </ActionSheet>
  );
}

// ---------------------------------------------------------------- selesai dan batal

const RF_STATUS = {
  waiting_po: 'belum punya PO/SPK',
  waiting_handover: 'belum punya BAST',
  done: 'lengkap',
  cancelled: 'dibatalkan',
};

function CompleteSheet({ ctx, onClose }: Props) {
  const { pkg, config } = ctx;
  const master = config.master!;
  const action = useAction();
  const { err } = useErrors(action);
  const when = useWhen(config.timezone);
  const done = useDone(ctx, onClose);
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const active = pkg.requisitions.filter((r) => r.status !== 'cancelled');
  const ready = active.length > 0 && active.every((r) => r.status === 'done');
  return (
    <ActionSheet
      title="Tandai selesai"
      saveLabel="Selesai"
      action={action}
      onClose={onClose}
      canSave={ready}
      onSubmit={async () => {
        const r = await action.submit<ActionResult>(`/packages/${pkg.packageId}/close`, {
          body: { outcome: 'completed', occurredAt: when.iso(), note: note || null },
          files,
        });
        if (r) done('Paket selesai. Pelacakan berhenti.');
      }}
    >
      <p className={ready ? 'form-note' : 'notice notice-warn'} role="status">
        {active.length === 0
          ? 'Paket ini belum punya RF. Paket hanya bisa selesai setelah semua RF punya PO/SPK dan BAST.'
          : ready
            ? 'Semua RF sudah punya PO/SPK dan BAST. Setelah selesai, paket tidak bisa diubah lagi kecuali lewat koreksi.'
            : 'Paket hanya bisa selesai setelah semua RF punya PO/SPK dan BAST.'}
      </p>
      {active.length > 0 && (
        <ul className="form-group plain-list">
          {active.map((r) => (
            <li key={r.requisitionId} className="form-line">
              <span>{r.rfNumber}</span>
              <span className={r.status === 'done' ? 'pkg-muted' : 'tone-late'}>{RF_STATUS[r.status]}</span>
            </li>
          ))}
        </ul>
      )}
      {ready && (
        <>
          <div className="form-group">
            <Note value={note} onChange={setNote} />
          </div>
          <div className="form-group">{when.fields(err('occurredAt'))}</div>
          <section className="form-section">
            <h3 className="form-heading">Bukti (opsional)</h3>
            <FilePicker
              files={files}
              onChange={setFiles}
              maxMb={master.settings.attachmentMaxMb}
              error={action.errors.files}
            />
          </section>
        </>
      )}
    </ActionSheet>
  );
}

function CancelSheet({ ctx, onClose }: Props) {
  const { pkg, config } = ctx;
  const master = config.master!;
  const action = useAction();
  const { err, desc } = useErrors(action);
  const when = useWhen(config.timezone);
  const done = useDone(ctx, onClose);
  const [reasonId, setReasonId] = useState('');
  const [note, setNote] = useState('');
  return (
    <ActionSheet
      title="Batalkan paket"
      saveLabel="Batalkan paket"
      action={action}
      onClose={onClose}
      onSubmit={async () => {
        const r = await action.submit<ActionResult>(`/packages/${pkg.packageId}/close`, {
          body: { outcome: 'cancelled', reasonId, occurredAt: when.iso(), note: note || null },
        });
        if (r) done('Paket dibatalkan.');
      }}
    >
      <p className="form-note">Paket yang dibatalkan berhenti dilacak. Riwayatnya tetap ada.</p>
      <div className="form-group">
        <FormLine label="Alasan" error={err('reasonId')}>
          <select
            className="form-control"
            value={reasonId}
            onChange={(e) => setReasonId(e.target.value)}
            aria-describedby={desc('reasonId')}
            required
          >
            <option value="">Pilih alasan</option>
            {master.reasons
              .filter((r) => r.kind === 'cancel' && r.isActive)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
          </select>
        </FormLine>
        <Note value={note} onChange={setNote} />
      </div>
      <div className="form-group">{when.fields(err('occurredAt'))}</div>
    </ActionSheet>
  );
}

// ---------------------------------------------------------------- RF, PO/SPK, BAST

function RequisitionSheet({ ctx, onClose }: Props) {
  const { pkg, config } = ctx;
  const master = config.master!;
  const action = useAction();
  const { err, desc } = useErrors(action);
  const when = useWhen(config.timezone);
  const done = useDone(ctx, onClose);
  const [number, setNumber] = useState('');
  const [submittedOn, setSubmittedOn] = useState(when.today);
  const [amount, setAmount] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  return (
    <ActionSheet
      title="Tambah RF"
      action={action}
      onClose={onClose}
      onSubmit={async () => {
        const r = await action.submit<ActionResult>(`/packages/${pkg.packageId}/requisitions`, {
          body: {
            number,
            submittedOn,
            amount: amount === '' ? null : Number(amount),
            occurredAt: when.iso(),
          },
          files,
        });
        if (r) done('RF tersimpan.');
      }}
    >
      <div className="form-group">
        <FormLine label="Nomor RF" error={err('number')}>
          <input
            className="form-control"
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            aria-describedby={desc('number')}
            maxLength={100}
            required
          />
        </FormLine>
        <FormLine label="Tanggal pengajuan" error={err('submittedOn')}>
          <input
            type="date"
            className="form-control"
            value={submittedOn}
            onChange={(e) => setSubmittedOn(e.target.value)}
            required
          />
        </FormLine>
        <FormLine label="Nilai (Rp)" error={err('amount')}>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step="0.01"
            className="form-control form-number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Opsional"
          />
        </FormLine>
      </div>
      <div className="form-group">{when.fields(err('occurredAt'), 'Dicatat untuk waktu')}</div>
      <section className="form-section">
        <h3 className="form-heading">Lampiran (opsional)</h3>
        <FilePicker
          files={files}
          onChange={setFiles}
          maxMb={master.settings.attachmentMaxMb}
          error={action.errors.files}
        />
      </section>
    </ActionSheet>
  );
}

function DocumentSheet({ ctx, onClose, rf }: Props & { rf: RequisitionRow }) {
  const { pkg, can } = ctx;
  const [mode, setMode] = useState<'view' | 'po' | 'bast' | 'cancel'>('view');
  if (mode === 'po') return <PurchaseOrderSheet ctx={ctx} onClose={onClose} rf={rf} />;
  if (mode === 'bast') return <HandoverSheet ctx={ctx} onClose={onClose} rf={rf} />;
  if (mode === 'cancel') return <CancelDocumentSheet ctx={ctx} onClose={onClose} rf={rf} />;
  const isOpen = !pkg.outcome && can.write;
  return (
    <Sheet label={rf.rfNumber} onClose={onClose}>
      <SheetBar title={rf.rfNumber} onCancel={onClose} />
      <ul className="form-group plain-list">
        <li className="form-line">
          <span>RF</span>
          <span className="pkg-muted">
            {rf.rfNumber}, {formatDayShort(rf.submittedOn)}
            {rf.rfAmount ? `, ${money(rf.rfAmount)}` : ''}
          </span>
        </li>
        <li className="form-line">
          <span>PO/SPK</span>
          <span className="pkg-muted">
            {rf.poNumber ? `${rf.poKind} ${rf.poNumber}, ${rf.vendorName}` : 'Belum ada'}
          </span>
        </li>
        <li className="form-line">
          <span>BAST</span>
          <span className="pkg-muted">{rf.handoverNumber ?? 'Belum ada'}</span>
        </li>
        {rf.status === 'cancelled' && (
          <li className="form-line">
            <span>Dibatalkan</span>
            <span className="pkg-muted">{rf.cancelReason}</span>
          </li>
        )}
      </ul>
      {isOpen && rf.status !== 'cancelled' && (
        <div className="sheet-actions">
          {rf.status === 'waiting_po' && (
            <Button variant="primary" onClick={() => setMode('po')}>
              Isi PO/SPK
            </Button>
          )}
          {rf.status === 'waiting_handover' && (
            <Button variant="primary" onClick={() => setMode('bast')}>
              Isi BAST
            </Button>
          )}
          <Button variant="neutral" onClick={() => setMode('cancel')}>
            {rf.handoverId ? 'Batalkan BAST' : rf.purchaseOrderId ? `Batalkan ${rf.poKind}` : 'Batalkan RF'}
          </Button>
        </div>
      )}
    </Sheet>
  );
}

function PurchaseOrderSheet({ ctx, onClose, rf }: Props & { rf: RequisitionRow }) {
  const { pkg, config } = ctx;
  const master = config.master!;
  const action = useAction();
  const { err, desc } = useErrors(action);
  const when = useWhen(config.timezone);
  const done = useDone(ctx, onClose);
  const invited = pkg.vendors.map((v) => v.vendorId);
  const winner = pkg.vendors.find((v) => v.isWinner);
  // Vendor yang diundang selalu ada di pilihan, juga yang baru dibuat sebelum data master dimuat ulang.
  const known = new Map(master.vendors.filter((v) => v.isActive).map((v) => [v.id, v.name]));
  for (const v of pkg.vendors) known.set(v.vendorId, v.vendorName);
  const vendors = [...known]
    .map(([id, name]) => ({ id, name }))
    .sort(
      (a, b) =>
        Number(invited.includes(b.id)) - Number(invited.includes(a.id)) || a.name.localeCompare(b.name),
    );
  const [kind, setKind] = useState<'PO' | 'SPK'>('PO');
  const [number, setNumber] = useState('');
  const [vendorId, setVendorId] = useState(winner?.vendorId ?? '');
  const [issuedOn, setIssuedOn] = useState(when.today);
  const [amount, setAmount] = useState('');
  const [deliveryDue, setDeliveryDue] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  return (
    <ActionSheet
      title={`PO/SPK untuk ${rf.rfNumber}`}
      action={action}
      onClose={onClose}
      onSubmit={async () => {
        const r = await action.submit<ActionResult>(`/packages/${pkg.packageId}/purchase-orders`, {
          body: {
            requisitionId: rf.requisitionId,
            vendorId,
            kind,
            number,
            issuedOn,
            amount: amount === '' ? null : Number(amount),
            deliveryDue: deliveryDue || null,
            occurredAt: when.iso(),
          },
          files,
        });
        if (r) done(`${kind} tersimpan.`);
      }}
    >
      <SegmentedControl
        label="Jenis dokumen"
        value={kind}
        options={[
          { value: 'PO', label: 'PO' },
          { value: 'SPK', label: 'SPK' },
        ]}
        onChange={setKind}
      />
      <div className="form-group">
        <FormLine label={`Nomor ${kind}`} error={err('number')}>
          <input
            className="form-control"
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            aria-describedby={desc('number')}
            maxLength={100}
            required
          />
        </FormLine>
        <FormLine label={LABEL.vendor} error={err('vendorId')}>
          <select
            className="form-control"
            value={vendorId}
            onChange={(e) => setVendorId(e.target.value)}
            aria-describedby={desc('vendorId')}
            required
          >
            <option value="">Pilih vendor</option>
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
                {invited.includes(v.id) ? ' (diundang)' : ''}
              </option>
            ))}
          </select>
        </FormLine>
        <FormLine label="Tanggal terbit" error={err('issuedOn')}>
          <input
            type="date"
            className="form-control"
            value={issuedOn}
            onChange={(e) => setIssuedOn(e.target.value)}
            required
          />
        </FormLine>
        <FormLine label="Nilai (Rp)" error={err('amount')}>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step="0.01"
            className="form-control form-number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Opsional"
          />
        </FormLine>
        <FormLine label="Batas pengiriman" error={err('deliveryDue')}>
          <input
            type="date"
            className="form-control"
            value={deliveryDue}
            onChange={(e) => setDeliveryDue(e.target.value)}
          />
        </FormLine>
      </div>
      <div className="form-group">{when.fields(err('occurredAt'), 'Dicatat untuk waktu')}</div>
      <section className="form-section">
        <h3 className="form-heading">Lampiran (opsional)</h3>
        <FilePicker
          files={files}
          onChange={setFiles}
          maxMb={master.settings.attachmentMaxMb}
          error={action.errors.files}
        />
      </section>
    </ActionSheet>
  );
}

function HandoverSheet({ ctx, onClose, rf }: Props & { rf: RequisitionRow }) {
  const { pkg, config } = ctx;
  const master = config.master!;
  const action = useAction();
  const { err, desc } = useErrors(action);
  const when = useWhen(config.timezone);
  const done = useDone(ctx, onClose);
  const [number, setNumber] = useState('');
  const [signedOn, setSignedOn] = useState(when.today);
  const [files, setFiles] = useState<File[]>([]);
  return (
    <ActionSheet
      title={`BAST untuk ${rf.poKind} ${rf.poNumber}`}
      action={action}
      onClose={onClose}
      onSubmit={async () => {
        const r = await action.submit<ActionResult>(`/packages/${pkg.packageId}/handovers`, {
          body: { purchaseOrderId: rf.purchaseOrderId, number, signedOn, occurredAt: when.iso() },
          files,
        });
        if (r) done('BAST tersimpan.');
      }}
    >
      <div className="form-group">
        <FormLine label="Nomor BAST" error={err('number')}>
          <input
            className="form-control"
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            aria-describedby={desc('number')}
            maxLength={100}
            required
          />
        </FormLine>
        <FormLine label="Tanggal tanda tangan" error={err('signedOn')}>
          <input
            type="date"
            className="form-control"
            value={signedOn}
            onChange={(e) => setSignedOn(e.target.value)}
            required
          />
        </FormLine>
      </div>
      <div className="form-group">{when.fields(err('occurredAt'), 'Dicatat untuk waktu')}</div>
      <section className="form-section">
        <h3 className="form-heading">Lampiran (opsional)</h3>
        <FilePicker
          files={files}
          onChange={setFiles}
          maxMb={master.settings.attachmentMaxMb}
          error={action.errors.files}
        />
      </section>
    </ActionSheet>
  );
}

function CancelDocumentSheet({ ctx, onClose, rf }: Props & { rf: RequisitionRow }) {
  const { pkg, config } = ctx;
  const action = useAction();
  const { err, desc } = useErrors(action);
  const when = useWhen(config.timezone);
  const done = useDone(ctx, onClose);
  const [reason, setReason] = useState('');
  // Yang dibatalkan selalu dokumen paling akhir di rantainya: BAST, lalu PO/SPK, lalu RF.
  const target = rf.handoverId
    ? { kind: 'handover', id: rf.handoverId, label: `BAST ${rf.handoverNumber}` }
    : rf.purchaseOrderId
      ? { kind: 'purchase_order', id: rf.purchaseOrderId, label: `${rf.poKind} ${rf.poNumber}` }
      : { kind: 'requisition', id: rf.requisitionId, label: rf.rfNumber };
  return (
    <ActionSheet
      title={`Batalkan ${target.label}`}
      saveLabel="Batalkan dokumen"
      action={action}
      onClose={onClose}
      onSubmit={async () => {
        const r = await action.submit<ActionResult>(`/packages/${pkg.packageId}/document-cancellations`, {
          body: { kind: target.kind, id: target.id, reason, occurredAt: when.iso() },
        });
        if (r) done(`${target.label} dibatalkan.`);
      }}
    >
      <p className="form-note">Dokumen tidak dihapus. Setelah dibatalkan, nomor pengganti boleh diisi.</p>
      <div className="form-group">
        <FormStack label="Alasan pembatalan" error={err('reason')}>
          <textarea
            className="form-input"
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-describedby={desc('reason')}
            maxLength={1000}
            required
          />
        </FormStack>
      </div>
      <div className="form-group">{when.fields(err('occurredAt'))}</div>
    </ActionSheet>
  );
}

// ---------------------------------------------------------------- vendor paket dan janji

function InviteVendorSheet({ ctx, onClose }: Props) {
  const { pkg, config } = ctx;
  const master = config.master!;
  const action = useAction();
  const { err, desc } = useErrors(action);
  const when = useWhen(config.timezone);
  const done = useDone(ctx, onClose);
  const invited = new Set(pkg.vendors.map((v) => v.vendorId));
  const [vendorId, setVendorId] = useState('');
  const [newName, setNewName] = useState('');
  const [invitedOn, setInvitedOn] = useState(when.today);
  const isNew = vendorId === '__baru';
  return (
    <ActionSheet
      title="Undang vendor"
      action={action}
      onClose={onClose}
      onSubmit={async () => {
        const r = await action.submit<ActionResult>(`/packages/${pkg.packageId}/vendors`, {
          body: {
            vendorId: isNew ? null : vendorId || null,
            newVendorName: isNew ? newName : null,
            invitedOn,
          },
        });
        if (r) done('Vendor diundang.');
      }}
    >
      <div className="form-group">
        <FormLine label={LABEL.vendor} error={err('vendorId')}>
          <select
            className="form-control"
            value={vendorId}
            onChange={(e) => setVendorId(e.target.value)}
            aria-describedby={desc('vendorId')}
            required
          >
            <option value="">Pilih vendor</option>
            {master.vendors
              .filter((v) => v.isActive && !invited.has(v.id))
              .map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            <option value="__baru">Vendor baru…</option>
          </select>
        </FormLine>
        {isNew && (
          <FormLine label="Nama vendor baru" error={err('newVendorName')}>
            <input
              className="form-control"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              maxLength={200}
              required
            />
          </FormLine>
        )}
        <FormLine label="Tanggal undangan" error={err('invitedOn')}>
          <input
            type="date"
            className="form-control"
            value={invitedOn}
            max={when.today}
            onChange={(e) => setInvitedOn(e.target.value)}
            required
          />
        </FormLine>
      </div>
    </ActionSheet>
  );
}

function VendorSheet({ ctx, onClose, vendor }: Props & { vendor: PackageVendorRow }) {
  const action = useAction();
  const { err, desc } = useErrors(action);
  const done = useDone(ctx, onClose);
  const [respondedOn, setRespondedOn] = useState(vendor.respondedOn ?? '');
  const [amount, setAmount] = useState(vendor.quotedAmount ?? '');
  const [isWinner, setIsWinner] = useState(vendor.isWinner);
  const [note, setNote] = useState(vendor.note ?? '');
  const otherWinner = ctx.pkg.vendors.find((v) => v.isWinner && v.id !== vendor.id);
  return (
    <ActionSheet
      title={vendor.vendorName}
      action={action}
      onClose={onClose}
      onSubmit={async () => {
        const r = await action.submit<ActionResult>(`/package-vendors/${vendor.id}`, {
          method: 'PATCH',
          body: {
            respondedOn: respondedOn || null,
            quotedAmount: amount === '' ? null : Number(amount),
            isWinner,
            note: note || null,
            updatedAt: vendor.updatedAt,
          },
        });
        if (r) done('Data vendor tersimpan.');
      }}
    >
      <p className="form-note">Diundang {formatDayShort(vendor.invitedOn)}.</p>
      <div className="form-group">
        <FormLine label="Tanggal balasan" error={err('respondedOn')}>
          <input
            type="date"
            className="form-control"
            value={respondedOn}
            min={vendor.invitedOn}
            onChange={(e) => setRespondedOn(e.target.value)}
            aria-describedby={desc('respondedOn')}
          />
        </FormLine>
        <FormLine label="Harga penawaran (Rp)" error={err('quotedAmount')}>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step="0.01"
            className="form-control form-number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </FormLine>
        <Switch label="Pemenang" checked={isWinner} onChange={setIsWinner} />
        <Note value={note} onChange={setNote} />
      </div>
      {isWinner && otherWinner && (
        <p className="form-note" role="status">
          {otherWinner.vendorName} tidak lagi menjadi pemenang.
        </p>
      )}
    </ActionSheet>
  );
}

function CommitmentSheet({ ctx, onClose, commitment }: Props & { commitment: CommitmentRow }) {
  const action = useAction();
  const { err, desc } = useErrors(action);
  const when = useWhen(ctx.config.timezone);
  const done = useDone(ctx, onClose);
  const [fulfilledOn, setFulfilledOn] = useState(when.today);
  const [note, setNote] = useState('');
  return (
    <ActionSheet
      title="Tandai janji dipenuhi"
      action={action}
      onClose={onClose}
      onSubmit={async () => {
        const r = await action.submit<ActionResult>(`/commitments/${commitment.id}/result`, {
          body: { fulfilledOn, note: note || null },
        });
        if (r) done('Janji ditandai dipenuhi.');
      }}
    >
      <p className="form-note">
        {commitment.contactName}, {commitment.partyName}: {commitment.what}, dijanjikan{' '}
        {formatDayShort(commitment.promisedFor)}. Lewat dari tanggal itu tetap dihitung meleset.
      </p>
      <div className="form-group">
        <FormLine label="Dipenuhi tanggal" error={err('fulfilledOn')}>
          <input
            type="date"
            className="form-control"
            value={fulfilledOn}
            max={when.today}
            onChange={(e) => setFulfilledOn(e.target.value)}
            aria-describedby={desc('fulfilledOn')}
            required
          />
        </FormLine>
        <Note value={note} onChange={setNote} />
      </div>
    </ActionSheet>
  );
}

// ---------------------------------------------------------------- koreksi dan hapus isi bukti

function CorrectionSheet({ ctx, onClose, event }: Props & { event: PackageEvent }) {
  const { config, pkg } = ctx;
  const master = config.master!;
  const tz = config.timezone;
  const action = useAction();
  const { err, desc } = useErrors(action);
  const done = useDone(ctx, onClose);
  const original = isoToLocalParts(event.occurredAt, tz);
  const [mode, setMode] = useState<'amend' | 'void'>('amend');
  const [date, setDate] = useState(original.date);
  const [time, setTime] = useState(original.time);
  const [stageId, setStageId] = useState(event.stageId ?? '');
  const [partyId, setPartyId] = useState(event.partyId ?? '');
  const [text, setText] = useState('');
  const [explanation, setExplanation] = useState('');
  const isMove = event.eventType === 'transition';
  const stages = master.stages
    .filter((s) => s.workflowId === pkg.workflowId)
    .sort((a, b) => a.position - b.position);
  return (
    <ActionSheet
      title={`Koreksi entri #${event.seq}`}
      saveLabel={mode === 'void' ? 'Batalkan entri' : 'Simpan'}
      action={action}
      onClose={onClose}
      onSubmit={async () => {
        const changedTime = date !== original.date || time !== original.time;
        const body =
          mode === 'void'
            ? { action: 'void', explanation }
            : {
                action: 'amend',
                occurredAt: changedTime ? zonedLocalToIso(`${date}T${time}`, tz) : null,
                stageId: isMove && stageId !== event.stageId ? stageId : null,
                partyId: isMove && partyId !== event.partyId ? partyId : null,
                text: text || null,
                explanation,
              };
        const r = await action.submit<ActionResult>(`/events/${event.id}/corrections`, { body });
        if (r) done('Koreksi tersimpan. Entri asli tetap terlihat.');
      }}
    >
      <p className="form-note">
        Entri asli tidak diubah. Koreksi dicatat sebagai entri baru dan tampil bersama entri aslinya.
      </p>
      <SegmentedControl
        label="Jenis koreksi"
        value={mode}
        options={[
          { value: 'amend', label: 'Perbaiki' },
          { value: 'void', label: 'Batalkan entri' },
        ]}
        onChange={setMode}
      />
      {mode === 'amend' && (
        <div className="form-group">
          <FormLine label="Tanggal yang benar" error={err('occurredAt')}>
            <input
              type="date"
              className="form-control"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </FormLine>
          <FormLine label="Jam">
            <input
              type="time"
              step={60}
              className="form-control"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </FormLine>
          {isMove && (
            <>
              <FormLine label="Tahap yang benar" error={err('stageId')}>
                <select className="form-control" value={stageId} onChange={(e) => setStageId(e.target.value)}>
                  {stages.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </FormLine>
              <FormLine label="Pemegang yang benar" error={err('partyId')}>
                <select className="form-control" value={partyId} onChange={(e) => setPartyId(e.target.value)}>
                  {master.parties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </FormLine>
            </>
          )}
          <FormStack label="Isi yang benar (kalau ada teks yang salah)" error={err('text')}>
            <textarea
              className="form-input"
              rows={2}
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-describedby={desc('text')}
              maxLength={4000}
            />
          </FormStack>
        </div>
      )}
      <div className="form-group">
        <FormStack label="Penjelasan, wajib" error={err('explanation')}>
          <textarea
            className="form-input"
            rows={2}
            value={explanation}
            placeholder="Contoh: jam salah ketik, seharusnya 10.15"
            onChange={(e) => setExplanation(e.target.value)}
            aria-describedby={desc('explanation')}
            maxLength={2000}
            required
          />
        </FormStack>
      </div>
    </ActionSheet>
  );
}

function RedactSheet({ ctx, onClose, attachment }: Props & { attachment: EventAttachment }) {
  const action = useAction();
  const { err, desc } = useErrors(action);
  const done = useDone(ctx, onClose);
  const [reason, setReason] = useState('');
  return (
    <ActionSheet
      title="Hapus isi file"
      saveLabel="Hapus isi"
      action={action}
      onClose={onClose}
      onSubmit={async () => {
        const r = await action.submit<ActionResult>(`/attachments/${attachment.id}/redaction`, {
          body: { reason },
        });
        if (r) done('Isi file dihapus. Catatannya tetap ada.');
      }}
    >
      <p className="notice notice-warn">
        Isi {attachment.fileName} dihapus dari penyimpanan dan tidak bisa dikembalikan. Nama file, ukuran,
        sidik jari, dan alasannya tetap tercatat.
      </p>
      <div className="form-group">
        <FormStack label="Alasan, wajib" error={err('reason')}>
          <textarea
            className="form-input"
            rows={2}
            value={reason}
            placeholder="Contoh: berisi data pribadi"
            onChange={(e) => setReason(e.target.value)}
            aria-describedby={desc('reason')}
            maxLength={1000}
            required
          />
        </FormStack>
      </div>
    </ActionSheet>
  );
}

// ---------------------------------------------------------------- project dan paket

function ProjectSheet({ ctx, onClose }: Props) {
  const { pkg, config } = ctx;
  const master = config.master!;
  const action = useAction();
  const { err, desc } = useErrors(action);
  const done = useDone(ctx, onClose);
  const [name, setName] = useState(pkg.projectName);
  const [description, setDescription] = useState(pkg.projectDescription ?? '');
  const [priorityId, setPriorityId] = useState(pkg.priorityId);
  const [priorityReason, setPriorityReason] = useState(pkg.priorityReason ?? '');
  const [dueDate, setDueDate] = useState(pkg.dueDate ?? '');
  const [picId, setPicId] = useState(pkg.picId);
  const priority = master.priorities.find((p) => p.id === priorityId);
  return (
    <ActionSheet
      title="Ubah project"
      action={action}
      onClose={onClose}
      onSubmit={async () => {
        const body: Record<string, unknown> = { updatedAt: pkg.projectUpdatedAt };
        if (name !== pkg.projectName) body.name = name;
        if (description !== (pkg.projectDescription ?? '')) body.description = description || null;
        if (priorityId !== pkg.priorityId) body.priorityId = priorityId;
        if (priorityReason !== (pkg.priorityReason ?? '')) body.priorityReason = priorityReason || null;
        if (dueDate !== (pkg.dueDate ?? '')) body.dueDate = dueDate || null;
        if (picId !== pkg.picId) body.picId = picId;
        const r = await action.submit<ActionResult>(`/projects/${pkg.projectId}`, { method: 'PATCH', body });
        if (r) done('Project tersimpan.');
      }}
    >
      <div className="form-group">
        <FormStack label="Nama project" error={err('name')}>
          <input
            className="form-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-describedby={desc('name')}
            maxLength={200}
            required
          />
        </FormStack>
        <FormStack label="Apa yang dibutuhkan">
          <textarea
            className="form-input"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={4000}
          />
        </FormStack>
      </div>
      <div className="form-group">
        <FormLine label="Prioritas" error={err('priorityId')}>
          <select className="form-control" value={priorityId} onChange={(e) => setPriorityId(e.target.value)}>
            {master.priorities
              .filter((p) => p.isActive || p.id === pkg.priorityId)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code}, {p.name}
                </option>
              ))}
          </select>
        </FormLine>
        {priority?.requiresReason && (
          <FormStack label={`Alasan memilih ${priority.name}. Wajib diisi`} error={err('priorityReason')}>
            <textarea
              className="form-input"
              rows={2}
              value={priorityReason}
              onChange={(e) => setPriorityReason(e.target.value)}
              aria-describedby={desc('priorityReason')}
              maxLength={2000}
              required
            />
          </FormStack>
        )}
        <FormLine label="Due date" error={err('dueDate')}>
          <input
            type="date"
            className="form-control"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </FormLine>
        <FormLine label="PIC" error={err('picId')}>
          <select className="form-control" value={picId} onChange={(e) => setPicId(e.target.value)}>
            {!master.users.some((u) => u.id === picId) && <option value={picId}>{pkg.picName}</option>}
            {master.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </FormLine>
      </div>
      {priorityId !== pkg.priorityId && (
        <p className="form-note" role="status">
          Target SLA prioritas baru berlaku untuk setiap paket yang berjalan di project ini, tanpa mengulang
          hitungan.
        </p>
      )}
    </ActionSheet>
  );
}

function AddPackageSheet({ ctx, onClose }: Props) {
  const { pkg, config } = ctx;
  const master = config.master!;
  const navigate = useNavigate();
  const toast = useToast();
  const action = useAction();
  const { err, desc } = useErrors(action);
  const types = master.packageTypes.filter((t) => t.isActive);
  const workflows = master.workflows.filter((w) => w.isActive);
  const [packageTypeId, setPackageTypeId] = useState(types[0]?.id ?? '');
  const [name, setName] = useState('');
  const [workflowId, setWorkflowId] = useState(pkg.workflowId);
  const stages = master.stages
    .filter((s) => s.workflowId === workflowId && s.isActive)
    .sort((a, b) => a.position - b.position);
  const [stageId, setStageId] = useState(stages[0]?.id ?? '');
  const [startedAt, setStartedAt] = useState('');
  return (
    <ActionSheet
      title="Tambah paket"
      action={action}
      onClose={onClose}
      onSubmit={async () => {
        const r = await action.submit<Created>(`/projects/${pkg.projectId}/packages`, {
          body: {
            packageTypeId,
            workflowId,
            stageId,
            name: name || null,
            startedAt: startedAt ? zonedLocalToIso(startedAt, config.timezone) : null,
          },
        });
        if (r) {
          toast('Paket ditambahkan.');
          onClose();
          void navigate(`/paket/${r.packageId}`);
        }
      }}
    >
      <p className="form-note">Paket baru di project {pkg.projectName}, misalnya jasa instalasi.</p>
      <div className="form-group">
        <FormLine label="Jenis paket" error={err('packageTypeId')}>
          <select
            className="form-control"
            value={packageTypeId}
            onChange={(e) => setPackageTypeId(e.target.value)}
          >
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </FormLine>
        <FormLine label="Nama paket" error={err('name')}>
          <input
            className="form-control"
            value={name}
            placeholder="Sama dengan jenis paket"
            onChange={(e) => setName(e.target.value)}
            aria-describedby={desc('name')}
            maxLength={200}
          />
        </FormLine>
        <FormLine label="Alur kerja" error={err('workflowId')}>
          <select
            className="form-control"
            value={workflowId}
            onChange={(e) => {
              setWorkflowId(e.target.value);
              setStageId(
                master.stages
                  .filter((s) => s.workflowId === e.target.value && s.isActive)
                  .sort((a, b) => a.position - b.position)[0]?.id ?? '',
              );
            }}
          >
            {workflows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </FormLine>
        <FormLine label="Mulai dari tahap" error={err('stageId')}>
          <select
            className="form-control"
            value={stageId}
            onChange={(e) => setStageId(e.target.value)}
            aria-describedby={desc('stageId')}
          >
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </FormLine>
        <FormLine label="Mulai" error={err('startedAt')}>
          <input
            type="datetime-local"
            className="form-control"
            value={startedAt}
            onChange={(e) => setStartedAt(e.target.value)}
          />
        </FormLine>
      </div>
      <p className="form-note">Kosongkan Mulai kalau paket dimulai sekarang.</p>
    </ActionSheet>
  );
}

function DeleteProjectSheet({ ctx, onClose }: Props) {
  const { pkg } = ctx;
  const navigate = useNavigate();
  const toast = useToast();
  const action = useAction();
  return (
    <ActionSheet
      title="Hapus project"
      saveLabel="Hapus"
      action={action}
      onClose={onClose}
      canSave={pkg.canDeleteProject}
      onSubmit={async () => {
        const r = await action.submit<ActionResult>(`/projects/${pkg.projectId}`, {
          method: 'DELETE',
          body: {},
        });
        if (r) {
          toast('Project dihapus.');
          onClose();
          void navigate('/', { replace: true });
        }
      }}
    >
      <p className={pkg.canDeleteProject ? 'notice notice-warn' : 'notice'} role="status">
        {pkg.canDeleteProject
          ? `Project ${pkg.projectName} dan semua paketnya hilang dari board. Datanya tidak dihapus permanen dan bisa dipulihkan admin.`
          : 'Project ini sudah punya RF, jadi tidak bisa dihapus. Batalkan paketnya kalau pengadaan tidak dilanjutkan.'}
      </p>
    </ActionSheet>
  );
}
