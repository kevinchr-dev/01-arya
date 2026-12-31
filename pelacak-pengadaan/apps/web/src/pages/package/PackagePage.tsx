import { useState, type ReactNode } from 'react';
import { Link, Outlet, useOutletContext, useParams } from 'react-router';
import {
  formatDateLong,
  formatDateTime,
  formatDayShort,
  formatDuration,
  packageDocument,
  PERMISSIONS,
  type Me,
  type PackageDetail,
  type PublicConfig,
} from '@pelacak/shared';
import { usePackage } from '../../lib/packages.ts';
import { slaHeadline } from '../../lib/sla.ts';
import { Button, EmptyState, PartyDot, Popover } from '../../ui/index.ts';
import { ChevronLeftIcon } from '../../ui/icons.tsx';
import { History } from './History.tsx';
import { ActionSheets, type OpenAction } from './ActionSheets.tsx';
import { money, textOn } from './format.ts';
import './PackagePage.css';
import { LABEL } from './labels.ts';

export interface PackageContext {
  me: Me;
  config: PublicConfig;
  pkg: PackageDetail;
  open: (a: OpenAction) => void;
  can: {
    write: boolean;
    follow: boolean;
    correctOwn: boolean;
    correctAny: boolean;
    redact: boolean;
    remove: boolean;
  };
}

export function PackagePage() {
  const { packageId = '' } = useParams();
  const { me, config } = useOutletContext<{ me: Me; config: PublicConfig }>();
  const pkg = usePackage(packageId);
  const [action, setAction] = useState<OpenAction | null>(null);

  if (pkg.isPending)
    return (
      <p className="board-muted" role="status">
        Memuat paket…
      </p>
    );
  if (pkg.isError)
    return (
      <EmptyState
        title={pkg.error.message}
        text="Kembali ke board, atau coba muat lagi."
        action={
          <>
            <Button variant="primary" onClick={() => void pkg.refetch()}>
              Coba lagi
            </Button>
            <Link to="/" className="btn btn-neutral">
              Ke board
            </Link>
          </>
        }
      />
    );

  const has = (p: string) => me.permissions.includes(p);
  const ctx: PackageContext = {
    me,
    config,
    pkg: pkg.data,
    open: setAction,
    can: {
      write: has(PERMISSIONS.projectWrite),
      follow: has(PERMISSIONS.followupWrite),
      correctOwn: has(PERMISSIONS.eventCorrectOwn),
      correctAny: has(PERMISSIONS.eventCorrectAny),
      redact: has(PERMISSIONS.attachmentRedact),
      remove: has(PERMISSIONS.projectDelete),
    },
  };
  return (
    <div className="pkg-page">
      <Header ctx={ctx} />
      <Summary ctx={ctx} />
      <div className="pkg-columns">
        <History ctx={ctx} />
        <Side ctx={ctx} />
      </div>
      {action && <ActionSheets ctx={ctx} action={action} onClose={() => setAction(null)} />}
      <Outlet context={{ me, config }} />
    </div>
  );
}

function Header({ ctx }: { ctx: PackageContext }) {
  const { pkg, can, open, config } = ctx;
  const master = config.master!;
  const reason = master.reasons.find((r) => r.id === pkg.reasonId);
  const held = reason?.kind === 'hold';
  const isOpen = !pkg.outcome;
  return (
    <header className="pkg-head">
      <Link to="/" className="pkg-back">
        <ChevronLeftIcon />
        Board
      </Link>
      <div className="pkg-head-row">
        <div className="pkg-head-text">
          <h1 className="page-title">{pkg.projectName}</h1>
          <p className="page-subtitle">
            Paket {pkg.packageName}, {packageDocument(pkg.rfNumbers, pkg.poNumbers)}
          </p>
        </div>
        {isOpen && (can.write || can.follow) && (
          <div className="pkg-actions">
            {can.write && (
              <Button variant="neutral" onClick={() => open({ kind: held ? 'resume' : 'hold' })}>
                {held ? 'Lanjutkan' : 'Tunda'}
              </Button>
            )}
            {can.write && (
              <Button variant="neutral" onClick={() => open({ kind: 'move' })}>
                Pindah tahap
              </Button>
            )}
            {can.follow && (
              <Link to="follow-up" state={{ inApp: true }} className="btn btn-primary">
                Follow up
              </Link>
            )}
            {can.write && (
              <Popover
                title="Tindakan lain"
                trigger={LABEL.more}
                triggerClassName="btn btn-neutral"
                closeOnSelect
              >
                <ul className="menu-list">
                  <li>
                    <button type="button" className="menu-item" onClick={() => open({ kind: 'complete' })}>
                      Tandai selesai
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="menu-item is-danger"
                      onClick={() => open({ kind: 'cancel' })}
                    >
                      Batalkan paket
                    </button>
                  </li>
                  <li>
                    <button type="button" className="menu-item" onClick={() => open({ kind: 'project' })}>
                      Ubah project atau prioritas
                    </button>
                  </li>
                  {can.remove && (
                    <li>
                      <button
                        type="button"
                        className="menu-item is-danger"
                        onClick={() => open({ kind: 'deleteProject' })}
                      >
                        Hapus project
                      </button>
                    </li>
                  )}
                </ul>
              </Popover>
            )}
          </div>
        )}
      </div>
      {!isOpen && (
        <p className="notice" role="status">
          {pkg.outcome === 'completed' ? 'Paket ini sudah selesai.' : 'Paket ini sudah dibatalkan.'}{' '}
          Riwayatnya tetap bisa dibaca dan dikoreksi.
        </p>
      )}
    </header>
  );
}

function Summary({ ctx }: { ctx: PackageContext }) {
  const { pkg, config } = ctx;
  const master = config.master!;
  const tz = config.timezone;
  const color = (partyId: string) => master.parties.find((p) => p.id === partyId)?.color;
  const total = pkg.segments.reduce((n, s) => n + s.workSeconds, 0);
  const paused = pkg.partyTotals.reduce((n, t) => n + t.pausedSeconds, 0);
  const tone = pkg.slaStatus === 'late' ? 'late' : pkg.slaStatus === 'near' ? 'near' : 'neutral';
  const first = pkg.segments[0];
  const lastSeg = pkg.segments.at(-1);
  return (
    <section className="pkg-summary" aria-label="Ringkasan">
      <div className="pkg-summary-top">
        <div>
          <p className="pkg-kicker">{pkg.outcome ? 'Terakhir dipegang' : 'Bola sedang di'}</p>
          <p className="pkg-holder">{pkg.partyName}</p>
        </div>
        <div className="pkg-sla">
          <p className={`pkg-sla-head tone-${tone}`}>{slaHeadline(pkg)}</p>
          {!pkg.outcome && pkg.targetDays !== null && pkg.usedSeconds !== null && (
            <p className="pkg-muted">
              {formatDuration(pkg.usedSeconds, 'full')} dari target {pkg.targetDays} hari.
              {pkg.dueAt ? ` Batasnya ${formatDateTime(pkg.dueAt, tz, { year: false })}` : ''}
            </p>
          )}
          {pkg.isPaused && (
            <p className="pkg-muted">{pkg.pauseReason}. Hitungan berhenti sampai dilanjutkan.</p>
          )}
        </div>
      </div>

      {pkg.segments.length > 0 && (
        <>
          <div
            className="band"
            role="img"
            aria-label={`Pita waktu: ${pkg.segments
              .map(
                (s) =>
                  `${s.partyName} ${s.stageName} ${formatDuration(s.workSeconds, 'full')}${s.isPaused ? ' (ditunda)' : ''}`,
              )
              .join(', ')}`}
          >
            {pkg.segments.map((s) => {
              const c = s.isPaused ? undefined : color(s.partyId);
              const label =
                s.workSeconds >= 86_400
                  ? String(Math.floor(s.workSeconds / 86_400))
                  : s.workSeconds >= 3_600
                    ? `${Math.floor(s.workSeconds / 3_600)}j`
                    : '';
              return (
                <span
                  key={s.eventId}
                  className={s.isPaused ? 'band-seg is-paused' : 'band-seg'}
                  style={{
                    flexGrow: Math.max(s.workSeconds, 1),
                    background: c,
                    color: c ? textOn(c) : undefined,
                  }}
                  title={`${s.partyName}, ${s.stageName}: ${formatDuration(s.workSeconds, 'full')}`}
                >
                  {label}
                </span>
              );
            })}
          </div>
          <div className="band-foot">
            <span>Mulai {first ? formatDateLong(isoDay(first.startedAt, tz), { year: false }) : ''}</span>
            <span>
              {pkg.outcome && lastSeg?.endedAt
                ? `Ditutup ${formatDayShort(isoDay(lastSeg.endedAt, tz))}`
                : 'Hari ini'}
              , total {formatDuration(total, 'full')}
            </span>
          </div>
        </>
      )}

      <ul className="party-totals">
        {pkg.partyTotals
          .filter((t) => t.activeSeconds > 0 || t.followupCount > 0)
          // Seperti gambar 05: pemegang sekarang dulu, lalu yang paling lama memegang.
          .sort(
            (a, b) =>
              Number(b.partyId === pkg.partyId) - Number(a.partyId === pkg.partyId) ||
              b.activeSeconds - a.activeSeconds,
          )
          .map((t) => (
            <li key={t.partyId}>
              <span className="party-name">
                <PartyDot color={color(t.partyId)} />
                {t.partyName}
              </span>
              <span className="party-time">{formatDuration(t.activeSeconds, 'full')}</span>
              <span className="pkg-muted">{partyNote(t)}</span>
            </li>
          ))}
        {paused > 0 && (
          <li>
            <span className="party-name">
              <PartyDot color="var(--dot-waiting)" />
              Ditunda
            </span>
            <span className="party-time">{formatDuration(paused, 'full')}</span>
            <span className="pkg-muted">Tidak dihitung ke pihak mana pun</span>
          </li>
        )}
      </ul>
    </section>
  );
}

function partyNote(t: PackageDetail['partyTotals'][number]): string {
  const bits = [
    t.followupCount ? `${t.followupCount} follow up` : '',
    t.missedCommitments ? `${t.missedCommitments} janji meleset` : '',
  ].filter(Boolean);
  if (bits.length) return bits.join(', ');
  return t.stageNames.join(', ');
}

function isoDay(iso: string, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso));
}

const RF_STATUS: Record<PackageDetail['requisitions'][number]['status'], string> = {
  waiting_po: 'Menunggu PO',
  waiting_handover: 'Menunggu BAST',
  done: 'Selesai',
  cancelled: 'Dibatalkan',
};
const COMMITMENT_STATUS = { waiting: 'Menunggu', missed: 'Meleset', kept: 'Ditepati' } as const;

function Side({ ctx }: { ctx: PackageContext }) {
  const { pkg, config, can, open } = ctx;
  const master = config.master!;
  const isOpen = !pkg.outcome;
  const priority = master.priorities.find((p) => p.id === pkg.priorityId);
  const winner = pkg.vendors.find((v) => v.isWinner);
  return (
    <aside className="pkg-side" aria-label="Keterangan paket">
      {pkg.commitments.length > 0 && (
        <SideGroup title="Janji">
          {pkg.commitments.map((c) => (
            <li key={c.id} className="side-row">
              <span className="side-main">
                <span>
                  {c.what} {formatDayShort(c.promisedFor)}
                </span>
                <span className="side-sub">
                  {c.contactName}, {c.partyName}
                  {c.fulfilledOn ? `. Dipenuhi ${formatDayShort(c.fulfilledOn)}` : ''}
                </span>
              </span>
              <span className="side-end">
                <span className={c.status === 'missed' ? 'tone-late' : 'pkg-muted'}>
                  {COMMITMENT_STATUS[c.status]}
                </span>
                {can.follow && !c.fulfilledOn && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => open({ kind: 'commitment', commitment: c })}
                  >
                    Tandai dipenuhi
                  </button>
                )}
              </span>
            </li>
          ))}
        </SideGroup>
      )}

      <SideGroup
        title="RF dan PO/SPK"
        empty="Belum ada RF."
        after={
          can.write &&
          isOpen && (
            <button
              type="button"
              className="link-btn side-link"
              onClick={() => open({ kind: 'requisition' })}
            >
              Tambah RF
            </button>
          )
        }
      >
        {pkg.requisitions.map((r) => (
          <li key={r.requisitionId}>
            <button
              type="button"
              className="side-row side-button"
              onClick={() => open({ kind: 'document', requisitionId: r.requisitionId })}
              aria-label={`${r.rfNumber}, ${RF_STATUS[r.status]}. Buka dokumen`}
            >
              <span className="side-main">
                <span className={r.status === 'cancelled' ? 'is-struck' : undefined}>{r.rfNumber}</span>
                <span className="side-sub">
                  {r.poNumber
                    ? `${r.poKind} ${r.poNumber}${r.handoverNumber ? `, BAST ${r.handoverNumber}` : ''}`
                    : r.rfAmount
                      ? money(r.rfAmount)
                      : `Diajukan ${formatDayShort(r.submittedOn)}`}
                </span>
              </span>
              <span className={r.status === 'done' ? 'side-end' : 'side-end pkg-muted'}>
                {RF_STATUS[r.status]}
              </span>
            </button>
          </li>
        ))}
      </SideGroup>

      <SideGroup
        title="Informasi"
        after={
          can.write &&
          isOpen && (
            <button type="button" className="link-btn side-link" onClick={() => open({ kind: 'project' })}>
              Ubah informasi
            </button>
          )
        }
      >
        <InfoRow label="Tahap" value={pkg.stageName ?? '-'} />
        <InfoRow label="Due date" value={pkg.dueDate ? formatDateLong(pkg.dueDate) : '-'} />
        <InfoRow label="Prioritas" value={`${pkg.priorityCode}${priority ? `, ${priority.name}` : ''}`} />
        <InfoRow label="PIC" value={pkg.picName} />
        <InfoRow label={LABEL.vendor} value={winner?.vendorName ?? '-'} />
        {pkg.estimatedValue && <InfoRow label="Estimasi nilai" value={money(pkg.estimatedValue)} />}
      </SideGroup>

      <SideGroup
        title="Vendor diundang"
        empty="Belum ada vendor yang diundang."
        after={
          can.write &&
          isOpen && (
            <button
              type="button"
              className="link-btn side-link"
              onClick={() => open({ kind: 'inviteVendor' })}
            >
              Undang vendor
            </button>
          )
        }
      >
        {pkg.vendors.map((v) => (
          <li key={v.id}>
            <button
              type="button"
              className="side-row side-button"
              disabled={!can.write || !isOpen}
              onClick={() => open({ kind: 'vendor', vendor: v })}
            >
              <span className="side-main">
                <span>{v.vendorName}</span>
                <span className="side-sub">
                  {[
                    `Diundang ${formatDayShort(v.invitedOn)}`,
                    v.respondedOn ? `membalas ${formatDayShort(v.respondedOn)}` : 'belum membalas',
                    v.quotedAmount ? money(v.quotedAmount) : '',
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </span>
              </span>
              {v.isWinner && <span className="side-end">Pemenang</span>}
            </button>
          </li>
        ))}
      </SideGroup>

      <SideGroup
        title="Paket lain di project ini"
        empty="Belum ada paket lain."
        after={
          can.write && (
            <button type="button" className="link-btn side-link" onClick={() => open({ kind: 'addPackage' })}>
              Tambah paket
            </button>
          )
        }
      >
        {pkg.siblings.map((s) => (
          <li key={s.packageId}>
            <Link to={`/paket/${s.packageId}`} className="side-row side-button">
              <span className="side-main">
                <span>{s.packageName}</span>
                <span className="side-sub">
                  {packageDocument(s.document.rfNumbers, s.document.poNumbers)}
                </span>
              </span>
              <span className="side-end pkg-muted">
                {s.outcome
                  ? s.outcome === 'completed'
                    ? 'Selesai'
                    : 'Dibatalkan'
                  : s.isPaused
                    ? (s.pauseReason ?? LABEL.held)
                    : s.stageName}
              </span>
            </Link>
          </li>
        ))}
      </SideGroup>
    </aside>
  );
}

function SideGroup({
  title,
  children,
  empty,
  after,
}: {
  title: string;
  children: ReactNode;
  empty?: string;
  after?: ReactNode;
}) {
  const items = Array.isArray(children) ? children.filter(Boolean) : children ? [children] : [];
  return (
    <section className="side-group">
      <h2 className="side-title">{title}</h2>
      {items.length > 0 || !empty ? (
        <ul className="side-list">{children}</ul>
      ) : (
        <p className="side-empty">{empty}</p>
      )}
      {after}
    </section>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <li className="side-row">
      <span>{label}</span>
      <span className="side-end pkg-muted">{value}</span>
    </li>
  );
}
