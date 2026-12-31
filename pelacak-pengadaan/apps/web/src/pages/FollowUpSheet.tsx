import { useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useBlocker, useLocation, useNavigate, useOutletContext, useParams } from 'react-router';
import {
  formatDateTime,
  formatDayShort,
  formatDuration,
  isoToLocalParts,
  offDay,
  packageDocument,
  zonedLocalToIso,
  type ActionResult,
  type FollowupInput,
  type FollowupResponse,
  type Me,
  type PackageDetail,
  type PublicConfig,
} from '@pelacak/shared';
import { slaPhrase } from '../lib/sla.ts';
import { useAction, usePackage } from '../lib/packages.ts';
import {
  Button,
  DiscardPrompt,
  EmptyState,
  FilePicker,
  FormLine,
  FormStack,
  PartyDot,
  PriorityBadge,
  SegmentedControl,
  Sheet,
  SheetBar,
  Switch,
  useToast,
} from '../ui/index.ts';

const RESPONSE_OPTIONS: { value: FollowupResponse; label: string }[] = [
  { value: 'answered', label: 'Dijawab' },
  { value: 'promised', label: 'Dijanjikan' },
  { value: 'no_response', label: 'Belum direspons' },
];
const NEW_CONTACT = '__baru';

/**
 * Follow up untuk SATU paket: ID-nya dari URL, tidak ada pilihan paket di form ini.
 * Dibuka di atas halaman asal; tombol kembali browser menutupnya.
 */
export function FollowUpRoute({ parent }: { parent: (packageId: string) => string }) {
  const { packageId = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const close = () => {
    // Dibuka dari dalam aplikasi: kembali satu langkah. Dibuka langsung dari alamat: ke halaman induknya.
    if ((location.state as { inApp?: boolean } | null)?.inApp) void navigate(-1);
    else void navigate(parent(packageId), { replace: true });
  };
  return <FollowUpSheet packageId={packageId} onDone={close} />;
}

function FollowUpSheet({ packageId, onDone }: { packageId: string; onDone: () => void }) {
  const pkg = usePackage(packageId);
  // Ref: dibaca saat navigasi terjadi, jadi menutup lembar setelah tersimpan tidak tertahan render yang belum jalan.
  const dirtyRef = useRef(false);
  const [dirty, setDirtyState] = useState(false);
  const setDirty = (v: boolean) => {
    dirtyRef.current = v;
    setDirtyState(v);
  };
  const [asking, setAsking] = useState(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirtyRef.current && currentLocation.pathname !== nextLocation.pathname,
  );
  const cancel = () => (dirty ? setAsking(true) : onDone());
  const prompt =
    asking || blocker.state === 'blocked' ? (
      <DiscardPrompt
        onStay={() => {
          setAsking(false);
          if (blocker.state === 'blocked') blocker.reset();
        }}
        onLeave={() => {
          setDirty(false);
          setAsking(false);
          if (blocker.state === 'blocked') blocker.proceed();
          else queueMicrotask(onDone);
        }}
      />
    ) : null;

  return (
    <Sheet label="Follow up" onClose={cancel}>
      {pkg.isPending ? (
        <>
          <SheetBar title="Follow up" onCancel={onDone} />
          <p role="status" className="form-note">
            Memuat paket…
          </p>
        </>
      ) : pkg.isError ? (
        <>
          <SheetBar title="Follow up" onCancel={onDone} />
          <EmptyState
            title="Paket tidak bisa dibuka"
            text={pkg.error.message}
            action={
              <Button variant="primary" onClick={() => void pkg.refetch()}>
                Coba lagi
              </Button>
            }
          />
        </>
      ) : pkg.data.outcome ? (
        <>
          <SheetBar title="Follow up" onCancel={onDone} />
          <EmptyState
            title={
              pkg.data.outcome === 'completed' ? 'Paket ini sudah selesai' : 'Paket ini sudah dibatalkan'
            }
            text="Follow up hanya bisa dicatat untuk paket yang masih berjalan."
          />
        </>
      ) : (
        <FollowUpForm
          pkg={pkg.data}
          prompt={prompt}
          onDirty={setDirty}
          onCancel={cancel}
          onSaved={() => {
            setDirty(false);
            queueMicrotask(onDone);
          }}
        />
      )}
    </Sheet>
  );
}

function FollowUpForm({
  pkg,
  prompt,
  onDirty,
  onCancel,
  onSaved,
}: {
  pkg: PackageDetail;
  prompt: ReactNode;
  onDirty: (v: boolean) => void;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const { me, config } = useOutletContext<{ me: Me; config: PublicConfig }>();
  const master = config.master!;
  const tz = config.timezone;
  const id = useId();
  const toast = useToast();
  const action = useAction();
  const start = useMemo(() => isoToLocalParts(new Date().toISOString(), tz), [tz]);

  const activeRfs = pkg.requisitions.filter((r) => r.status !== 'cancelled');
  const party = master.parties.find((p) => p.id === pkg.partyId);
  const contacts = useMemo(
    () =>
      [...master.contacts].sort(
        (a, b) =>
          Number(b.partyId === pkg.partyId) - Number(a.partyId === pkg.partyId) ||
          a.name.localeCompare(b.name),
      ),
    [master.contacts, pkg.partyId],
  );
  const channels = master.channels.filter((c) => c.isActive);
  const currentStage = master.stages.find((s) => s.id === pkg.stageId);
  const laterStages = master.stages
    .filter(
      (s) => s.workflowId === pkg.workflowId && s.isActive && s.position >= (currentStage?.position ?? 0),
    )
    .sort((a, b) => a.position - b.position);

  const [v, setV] = useState({
    requisitionId: '',
    date: start.date,
    time: start.time,
    contactId: contacts[0]?.partyId === pkg.partyId ? contacts[0].id : '',
    newName: '',
    newPhone: '',
    channelId: channels[0]?.id ?? '',
    question: '',
    response: 'answered' as FollowupResponse,
    answer: '',
    promiseWhat: '',
    promisedFor: '',
    noEvidence: false,
    noEvidenceReason: '',
    witness: '',
    nextAction: '',
    nextActionBy: master.users.some((u) => u.id === me.id) ? me.id : '',
    nextFollowupOn: '',
    move: false,
    movePartyId: '',
    moveStageId: pkg.stageId ?? '',
  });
  const [files, setFiles] = useState<File[]>([]);
  const set = <K extends keyof typeof v>(k: K, value: (typeof v)[K]) => {
    setV((old) => ({ ...old, [k]: value }));
    onDirty(true);
  };

  const channel = channels.find((c) => c.id === v.channelId);
  const promiseOff = v.promisedFor ? offDay(v.promisedFor, master.calendar) : null;
  const nextOff = v.nextFollowupOn ? offDay(v.nextFollowupOn, master.calendar) : null;
  const moveParty = master.parties.find((p) => p.id === v.movePartyId);
  const e = action.errors;
  const err = (field: string) =>
    e[field] ? (
      <span id={`${id}-${field}`} className="field-error form-error-line">
        {e[field]}
      </span>
    ) : null;
  const desc = (field: string) => (e[field] ? `${id}-${field}` : undefined);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const body: FollowupInput = {
      requisitionId: activeRfs.length > 1 ? v.requisitionId || null : null,
      occurredAt: zonedLocalToIso(`${v.date}T${v.time}`, tz),
      contactId: v.contactId && v.contactId !== NEW_CONTACT ? v.contactId : null,
      newContact: v.contactId === NEW_CONTACT ? { name: v.newName, phone: v.newPhone || null } : null,
      channelId: v.channelId,
      question: v.question,
      response: v.response,
      answer: v.response === 'no_response' ? null : v.answer,
      promise: v.response === 'promised' ? { what: v.promiseWhat, promisedFor: v.promisedFor } : null,
      noEvidence: v.noEvidence ? { reason: v.noEvidenceReason, witness: v.witness || null } : null,
      nextAction: v.nextAction,
      nextActionBy: v.nextActionBy,
      nextFollowupOn: v.nextFollowupOn || null,
      move: v.move ? { partyId: v.movePartyId, stageId: v.moveStageId } : null,
    };
    const r = await action.submit<ActionResult>(`/packages/${pkg.packageId}/followups`, {
      body,
      files: v.noEvidence ? [] : files,
    });
    if (r) {
      toast('Follow up tersimpan.');
      onSaved();
    }
  }

  const doc = packageDocument(pkg.rfNumbers, pkg.poNumbers);
  const last = pkg.lastFollowup;
  const usedNow = pkg.usedSeconds !== null ? formatDuration(pkg.usedSeconds, 'card') : null;

  return (
    <form className="followup" onSubmit={submit} noValidate>
      <SheetBar
        title="Follow up"
        onCancel={onCancel}
        action={
          <Button type="submit" variant="primary" disabled={action.saving} aria-disabled={action.saving}>
            {action.saving ? 'Menyimpan…' : 'Simpan'}
          </Button>
        }
      />
      {prompt}
      {action.message && (
        <p className="notice notice-error" role="alert">
          {action.message}
        </p>
      )}

      <section className="form-group fu-head" aria-label="Paket yang di-follow up">
        <div className="fu-head-top">
          <div>
            <p className="fu-kicker">Follow up untuk project</p>
            <h3 className="fu-project">{pkg.projectName}</h3>
            <p className="fu-doc">
              Paket {pkg.packageName}, {doc}
            </p>
          </div>
          <PriorityBadge
            code={pkg.priorityCode}
            level={pkg.priorityLevel}
            priorities={master.priorities}
            size="md"
          />
        </div>
        <div className="fu-head-state">
          <span className="fu-ball">
            <PartyDot color={party?.color} />
            Bola di {pkg.partyName}, {pkg.stageName}
          </span>
          <span
            className={`fu-sla tone-${pkg.slaStatus === 'late' ? 'late' : pkg.slaStatus === 'near' ? 'near' : 'neutral'}`}
          >
            {slaPhrase(pkg)}
          </span>
        </div>
        {last && (
          <p className="fu-last">
            Terakhir: {formatDateTime(last.occurredAt, tz, { year: false }).split(',')[0]} lewat{' '}
            {last.channelName.toLowerCase()}
            {last.promisedFor
              ? `, ${last.promiseWhat ?? 'janji'} dijanjikan ${formatDayShort(last.promisedFor)}`
              : ''}
          </p>
        )}
      </section>

      {activeRfs.length > 1 && (
        <section className="form-section">
          <div className="form-group">
            <label className="form-line">
              <span>RF yang dibahas</span>
              <select
                className="form-control"
                value={v.requisitionId}
                onChange={(x) => set('requisitionId', x.target.value)}
                aria-invalid={e.requisitionId ? true : undefined}
                aria-describedby={desc('requisitionId') ?? `${id}-rf-hint`}
                required
              >
                <option value="">Pilih RF</option>
                {activeRfs.map((r) => (
                  <option key={r.requisitionId} value={r.requisitionId}>
                    {r.rfNumber}
                  </option>
                ))}
                <option value="all">Semua RF</option>
              </select>
            </label>
            {err('requisitionId')}
          </div>
          <p className="form-note" id={`${id}-rf-hint`}>
            Muncul karena paket ini punya lebih dari satu RF.
          </p>
        </section>
      )}

      <section className="form-section">
        <h3 className="form-heading">Kapan dan ke siapa</h3>
        <div className="form-group">
          <FormLine label="Tanggal" error={err('occurredAt')}>
            <input
              type="date"
              className="form-control"
              value={v.date}
              max={start.date}
              onChange={(x) => set('date', x.target.value)}
              aria-describedby={desc('occurredAt')}
              required
            />
          </FormLine>
          <FormLine label="Jam">
            <input
              type="time"
              step={60}
              className="form-control"
              value={v.time}
              onChange={(x) => set('time', x.target.value)}
              required
            />
          </FormLine>
          <FormLine label="Kontak" error={err('contactId') ?? err('newContact.name')}>
            <select
              className="form-control"
              value={v.contactId}
              onChange={(x) => set('contactId', x.target.value)}
              aria-invalid={e.contactId ? true : undefined}
              aria-describedby={desc('contactId')}
              required
            >
              <option value="">Pilih kontak</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}, {master.parties.find((p) => p.id === c.partyId)?.name}
                </option>
              ))}
              <option value={NEW_CONTACT}>Kontak baru…</option>
            </select>
          </FormLine>
          {v.contactId === NEW_CONTACT && (
            <>
              <FormLine label={`Nama kontak, ${pkg.partyName}`} error={null}>
                <input
                  className="form-control"
                  value={v.newName}
                  onChange={(x) => set('newName', x.target.value)}
                  maxLength={200}
                  autoComplete="off"
                  required
                />
              </FormLine>
              <FormLine label="Telepon (opsional)">
                <input
                  className="form-control"
                  type="tel"
                  value={v.newPhone}
                  onChange={(x) => set('newPhone', x.target.value)}
                  maxLength={50}
                />
              </FormLine>
            </>
          )}
          <FormLine label="Kanal" error={err('channelId')}>
            <select
              className="form-control"
              value={v.channelId}
              onChange={(x) => set('channelId', x.target.value)}
              required
            >
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </FormLine>
        </div>
      </section>

      <section className="form-section">
        <h3 className="form-heading">Isi follow up</h3>
        <div className="form-group">
          <FormStack label="Yang ditanyakan" error={err('question')}>
            <textarea
              className="form-input"
              rows={2}
              value={v.question}
              placeholder="Contoh: kapan PO terbit?"
              onChange={(x) => set('question', x.target.value)}
              aria-invalid={e.question ? true : undefined}
              aria-describedby={desc('question')}
              maxLength={4000}
              required
            />
          </FormStack>
        </div>
        <SegmentedControl
          label="Respons"
          value={v.response}
          options={RESPONSE_OPTIONS}
          onChange={(r) => set('response', r)}
        />
        {v.response !== 'no_response' && (
          <div className="form-group">
            <FormStack label="Jawaban mereka" error={err('answer')}>
              <textarea
                className="form-input"
                rows={2}
                value={v.answer}
                placeholder="Tulis seperti yang disampaikan"
                onChange={(x) => set('answer', x.target.value)}
                aria-invalid={e.answer ? true : undefined}
                aria-describedby={desc('answer')}
                maxLength={4000}
                required
              />
            </FormStack>
            {v.response === 'promised' && (
              <>
                <FormStack label="Yang dijanjikan" error={err('promise.what')}>
                  <input
                    className="form-input"
                    value={v.promiseWhat}
                    placeholder="Contoh: PO terbit"
                    onChange={(x) => set('promiseWhat', x.target.value)}
                    aria-describedby={desc('promise.what')}
                    maxLength={1000}
                    required
                  />
                </FormStack>
                <FormLine label="Dijanjikan tanggal" error={err('promise.promisedFor')}>
                  <input
                    type="date"
                    className="form-control"
                    value={v.promisedFor}
                    onChange={(x) => set('promisedFor', x.target.value)}
                    aria-describedby={promiseOff ? `${id}-promise-off` : desc('promise.promisedFor')}
                    required
                  />
                </FormLine>
                {promiseOff && (
                  <p id={`${id}-promise-off`} className="form-note form-error-line tone-near" role="status">
                    {formatDayShort(v.promisedFor)}{' '}
                    {promiseOff.reason === 'bukan hari kerja'
                      ? 'bukan hari kerja'
                      : `libur ${promiseOff.reason}`}
                    . Tetap boleh disimpan.
                  </p>
                )}
              </>
            )}
          </div>
        )}
      </section>

      <section className="form-section">
        <h3 className="form-heading">Bukti</h3>
        {!v.noEvidence && (
          <FilePicker
            files={files}
            onChange={(f) => {
              setFiles(f);
              onDirty(true);
            }}
            maxMb={master.settings.attachmentMaxMb}
            error={e.files}
            hint={
              channel?.needsWrittenSummary
                ? 'Kirim ringkasan pembicaraan secara tertulis ke kontak, lalu lampirkan screenshot-nya.'
                : undefined
            }
          />
        )}
        <div className="form-group">
          <Switch label="Tidak ada bukti" checked={v.noEvidence} onChange={(c) => set('noEvidence', c)} />
          {v.noEvidence && (
            <>
              <FormStack label="Alasan tidak ada bukti" error={err('noEvidence.reason')}>
                <textarea
                  className="form-input"
                  rows={2}
                  value={v.noEvidenceReason}
                  placeholder="Contoh: dibicarakan langsung di ruang finance"
                  onChange={(x) => set('noEvidenceReason', x.target.value)}
                  aria-describedby={desc('noEvidence.reason')}
                  maxLength={1000}
                  required
                />
              </FormStack>
              <FormLine label="Saksi (opsional)">
                <input
                  className="form-control"
                  value={v.witness}
                  onChange={(x) => set('witness', x.target.value)}
                  maxLength={200}
                />
              </FormLine>
            </>
          )}
        </div>
      </section>

      <section className="form-section">
        <h3 className="form-heading">Tindak lanjut</h3>
        <div className="form-group">
          <FormStack label="Langkah berikutnya" error={err('nextAction')}>
            <textarea
              className="form-input"
              rows={2}
              value={v.nextAction}
              placeholder="Contoh: telepon lagi kalau belum ada jawaban"
              onChange={(x) => set('nextAction', x.target.value)}
              aria-invalid={e.nextAction ? true : undefined}
              aria-describedby={desc('nextAction')}
              maxLength={1000}
              required
            />
          </FormStack>
          <FormLine label="Oleh" error={err('nextActionBy')}>
            <select
              className="form-control"
              value={v.nextActionBy}
              onChange={(x) => set('nextActionBy', x.target.value)}
              required
            >
              {!v.nextActionBy && <option value="">Pilih</option>}
              {master.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </FormLine>
          <FormLine label="Follow up lagi" error={err('nextFollowupOn')}>
            <input
              type="date"
              className="form-control"
              value={v.nextFollowupOn}
              min={start.date}
              onChange={(x) => set('nextFollowupOn', x.target.value)}
              aria-describedby={nextOff ? `${id}-next-off` : undefined}
            />
          </FormLine>
          {nextOff && (
            <p id={`${id}-next-off`} className="form-note form-error-line" role="status">
              {formatDayShort(v.nextFollowupOn)}{' '}
              {nextOff.reason === 'bukan hari kerja' ? 'bukan hari kerja' : `libur ${nextOff.reason}`}.{' '}
              <button type="button" className="link-btn" onClick={() => set('nextFollowupOn', nextOff.next)}>
                Pakai {formatDayShort(nextOff.next)}
              </button>
            </p>
          )}
        </div>
      </section>

      <section className="form-section">
        <div className="form-group">
          <Switch
            label="Bola berpindah"
            checked={v.move}
            onChange={(c) => set('move', c)}
            describedBy={`${id}-move-hint`}
          />
          {v.move && (
            <>
              <FormLine label="Pindah ke" error={err('move.partyId')}>
                <select
                  className="form-control"
                  value={v.movePartyId}
                  onChange={(x) => set('movePartyId', x.target.value)}
                  aria-describedby={desc('move.partyId')}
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
              <FormLine label="Tahap baru" error={err('move.stageId')}>
                <select
                  className="form-control"
                  value={v.moveStageId}
                  onChange={(x) => set('moveStageId', x.target.value)}
                  aria-describedby={desc('move.stageId')}
                  required
                >
                  {laterStages.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </FormLine>
            </>
          )}
        </div>
        <p className="form-note" id={`${id}-move-hint`}>
          {v.move && moveParty
            ? `Hitungan ${pkg.partyName}${usedNow ? ` berhenti di ${usedNow}` : ' berhenti'}. Hitungan ${moveParty.name} dimulai pada waktu follow up ini.`
            : 'Nyalakan kalau pekerjaan sekarang dipegang pihak lain.'}
        </p>
      </section>
    </form>
  );
}
