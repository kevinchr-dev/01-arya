import { useState } from 'react';
import {
  formatBytes,
  formatDateTime,
  formatDayShort,
  formatDuration,
  type EventFilter,
  type PackageEvent,
} from '@pelacak/shared';
import { usePackageEvents } from '../../lib/packages.ts';
import { Button, SegmentedControl } from '../../ui/index.ts';
import type { PackageContext } from './PackagePage.tsx';
import { LABEL } from './labels.ts';

const PAGE = 8;
const FILTERS: { value: EventFilter; label: string }[] = [
  { value: 'all', label: 'Semua' },
  { value: 'followup', label: 'Follow up' },
  { value: 'transition', label: 'Perpindahan' },
];

export function History({ ctx }: { ctx: PackageContext }) {
  const [filter, setFilter] = useState<EventFilter>('all');
  const [limit, setLimit] = useState(PAGE);
  const q = usePackageEvents(ctx.pkg.packageId, filter, limit);
  const rest = q.data ? q.data.total - q.data.items.length : 0;
  return (
    <section className="pkg-history" aria-labelledby="riwayat">
      <div className="history-head">
        <h2 id="riwayat" className="section-title">
          Riwayat
        </h2>
        <SegmentedControl
          label="Saring riwayat"
          value={filter}
          options={FILTERS}
          onChange={(f) => {
            setFilter(f);
            setLimit(PAGE);
          }}
        />
      </div>
      {q.isPending ? (
        <p className="pkg-muted" role="status">
          Memuat riwayat…
        </p>
      ) : q.isError ? (
        <div className="notice notice-error" role="alert">
          {q.error.message}{' '}
          <button type="button" className="link-btn" onClick={() => void q.refetch()}>
            Coba lagi
          </button>
        </div>
      ) : q.data.items.length === 0 ? (
        <p className="history-empty">Belum ada kejadian untuk saringan ini.</p>
      ) : (
        <ol className="history-list">
          {q.data.items.map((e) => (
            <Entry key={e.id} e={e} ctx={ctx} />
          ))}
        </ol>
      )}
      {rest > 0 && (
        <button type="button" className="link-btn history-more" onClick={() => setLimit((n) => n + 20)}>
          Lihat {Math.min(rest, 20)} kejadian sebelumnya
        </button>
      )}
    </section>
  );
}

const RESPONSE_LABEL = {
  answered: 'Dijawab',
  promised: 'Dijanjikan',
  no_response: 'Belum direspons',
} as const;

function title(e: PackageEvent): string {
  switch (e.eventType) {
    case 'followup':
      return `${e.followup!.channelName} ke ${e.followup!.contactName}`;
    case 'transition': {
      if (!e.fromPartyName) return `Mulai di ${e.stageName}`;
      const samePlace = e.fromPartyName === e.partyName && e.fromStageName === e.stageName;
      if (samePlace) return e.isPaused || e.reasonName ? LABEL.held : 'Dilanjutkan';
      if (e.fromPartyName !== e.partyName) return `${e.fromPartyName} ke ${e.partyName}`;
      return `${e.fromStageName} ke ${e.stageName}`;
    }
    case 'closed':
      return e.outcome === 'completed' ? 'Paket selesai' : 'Paket dibatalkan';
    case 'document':
      return e.rfNumber ? `Dokumen ${e.rfNumber}` : 'Dokumen';
    case 'created':
      return 'Paket dibuat';
    case 'correction':
      return e.correction!.action === 'void'
        ? `Membatalkan entri #${e.correction!.targetSeq}`
        : `Koreksi entri #${e.correction!.targetSeq}`;
    default:
      return e.summary;
  }
}

function body(e: PackageEvent, tz: string): string {
  if (e.eventType === 'followup') return e.followup!.answer ?? e.followup!.question;
  if (e.eventType === 'transition' || e.eventType === 'closed') {
    const moved = e.fromPartyName && e.fromPartyName !== e.partyName;
    const held =
      moved && e.heldSeconds !== null
        ? ` Tertahan ${formatDuration(e.heldSeconds, 'full')} di ${e.fromPartyName}.`
        : '';
    const reason = e.reasonName && !e.summary.includes(e.reasonName) ? ` Alasan: ${e.reasonName}.` : '';
    return `${e.summary}${/[.!?]$/.test(e.summary) ? '' : '.'}${reason}${held}`;
  }
  if (e.eventType === 'correction') {
    const c = e.correction!;
    const parts = [e.summary];
    if (c.newOccurredAt) parts.push(`Waktu yang benar: ${formatDateTime(c.newOccurredAt, tz)}.`);
    if (c.newText) parts.push(`Isi yang benar: ${c.newText}`);
    return parts.join(' ');
  }
  return e.summary;
}

function status(e: PackageEvent): { text: string; late?: boolean } | null {
  if (e.eventType !== 'followup') return null;
  const f = e.followup!;
  if (f.commitment) {
    const c = f.commitment;
    if (c.status === 'missed') return { text: `Janji ${formatDayShort(c.promisedFor)} meleset`, late: true };
    if (c.status === 'kept') return { text: `Janji ${formatDayShort(c.promisedFor)} ditepati` };
    return { text: `Dijanjikan ${formatDayShort(c.promisedFor)}` };
  }
  return { text: RESPONSE_LABEL[f.response] };
}

function Entry({ e, ctx }: { e: PackageEvent; ctx: PackageContext }) {
  const [open, setOpen] = useState(false);
  const tz = ctx.config.timezone;
  const st = status(e);
  const flags = [
    e.recordedLate ? 'Diinput terlambat' : '',
    e.corrections.length ? (e.isVoided ? 'Dibatalkan lewat koreksi' : 'Dikoreksi') : '',
  ].filter(Boolean);
  const canCorrect =
    e.eventType !== 'correction' &&
    !e.isVoided &&
    (ctx.can.correctAny || (ctx.can.correctOwn && e.recordedById === ctx.me.id));
  const detailId = `entri-${e.id}`;
  return (
    <li className={e.isVoided ? 'entry is-voided' : 'entry'}>
      <div className="entry-top">
        <h3 className="entry-title">{title(e)}</h3>
        <time className="entry-time" dateTime={e.occurredAt}>
          {formatDateTime(e.occurredAt, tz, { year: false })}
        </time>
      </div>
      <p className="entry-body">{body(e, tz)}</p>
      <div className="entry-foot">
        <span className="entry-status">
          {st && <span className={st.late ? 'tone-late' : undefined}>{st.text}</span>}
          {flags.map((f) => (
            <span key={f}>{f}</span>
          ))}
        </span>
        <button
          type="button"
          className="link-btn entry-toggle"
          aria-expanded={open}
          aria-controls={detailId}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? 'Tutup' : 'Detail'}
        </button>
      </div>
      {open && (
        <div className="entry-detail" id={detailId}>
          {e.followup && (
            <>
              <Detail label="Yang ditanyakan">{e.followup.question}</Detail>
              <Detail label="Tindak lanjut">
                {e.followup.nextAction}
                {e.followup.nextFollowupOn ? ` pada ${formatDayShort(e.followup.nextFollowupOn)}` : ''}, oleh{' '}
                {e.followup.nextActionByName}
              </Detail>
              {e.followup.commitment && (
                <Detail label="Janji">
                  {e.followup.commitment.what}, {formatDayShort(e.followup.commitment.promisedFor)}
                  {e.followup.commitment.fulfilledOn
                    ? `. Dipenuhi ${formatDayShort(e.followup.commitment.fulfilledOn)}`
                    : ''}
                </Detail>
              )}
            </>
          )}
          {(e.attachments.length > 0 || e.followup?.noEvidenceReason) && (
            <Detail label="Bukti">
              {e.followup?.noEvidenceReason && (
                <span className="entry-line">
                  Tidak ada bukti: {e.followup.noEvidenceReason}
                  {e.followup.witness ? `. Saksi: ${e.followup.witness}` : ''}
                </span>
              )}
              {e.attachments.map((a) => (
                <span key={a.id} className="entry-line entry-file">
                  {a.redacted ? (
                    <span className="pkg-muted">{a.fileName} (isi file sudah dihapus)</span>
                  ) : (
                    <a href={`/api/attachments/${a.id}`} target="_blank" rel="noopener">
                      {a.fileName}
                    </a>
                  )}
                  <span className="pkg-muted">{formatBytes(a.sizeBytes)}</span>
                  {ctx.can.redact && !a.redacted && (
                    <button
                      type="button"
                      className="link-btn is-danger"
                      onClick={() => ctx.open({ kind: 'redact', attachment: a })}
                    >
                      Hapus isi
                    </button>
                  )}
                </span>
              ))}
            </Detail>
          )}
          {e.corrections.length > 0 && (
            <Detail label="Koreksi">
              {e.corrections.map((c) => (
                <span key={c.seq} className="entry-line">
                  #{c.seq} {c.action === 'void' ? 'membatalkan entri ini' : 'memperbaiki entri ini'}:{' '}
                  {c.explanation}
                  {c.newText ? `. Isi yang benar: ${c.newText}` : ''} ({c.recordedByName},{' '}
                  {formatDateTime(c.recordedAt, tz, { year: false })})
                </span>
              ))}
            </Detail>
          )}
          <p className="entry-meta">
            Entri #{e.seq}
            {e.prevSeq ? `, lanjutan dari #${e.prevSeq}` : ''}
            {e.sourceEventSeq ? `, akibat follow up #${e.sourceEventSeq}` : ''}. Dicatat {e.recordedByName},{' '}
            {formatDateTime(e.recordedAt, tz, { year: false })}.
            {e.originalOccurredAt !== e.occurredAt
              ? ` Waktu awalnya ${formatDateTime(e.originalOccurredAt, tz, { year: false })}.`
              : ''}
          </p>
          {canCorrect && (
            <Button variant="neutral" onClick={() => ctx.open({ kind: 'correct', event: e })}>
              Koreksi entri ini
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="entry-field">
      <span className="entry-label">{label}</span>
      <span>{children}</span>
    </div>
  );
}
