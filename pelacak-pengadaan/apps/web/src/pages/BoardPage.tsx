import { useMemo, useState } from 'react';
import { Link, Outlet, useNavigate, useOutletContext } from 'react-router';
import {
  packageDocument,
  PERMISSIONS,
  type BoardItem,
  type BoardStatus,
  type MasterData,
  type Me,
  type PublicConfig,
} from '@pelacak/shared';
import { slaText, useBoard, usedText } from '../lib/board.ts';
import {
  Button,
  EmptyState,
  GroupedList,
  PartyDot,
  Popover,
  PriorityBadge,
  SegmentedControl,
  SlaBar,
  slaTone,
} from '../ui/index.ts';
import { InfoIcon } from '../ui/icons.tsx';
import './BoardPage.css';

type GroupBy = 'party' | 'stage';

const STATUS_OPTIONS: { value: BoardStatus; label: string }[] = [
  { value: 'open', label: 'Berjalan' },
  { value: 'completed', label: 'Selesai' },
  { value: 'cancelled', label: 'Batal' },
];

interface Column {
  key: string;
  name: string;
  dot: string;
  items: BoardItem[];
}

export function BoardPage() {
  const { me, config } = useOutletContext<{ me: Me; config: PublicConfig }>();
  const master = config.master!;
  const [status, setStatus] = useState<BoardStatus>('open');
  const [groupBy, setGroupBy] = useState<GroupBy>('party');
  const board = useBoard(status);
  const canWrite = me.permissions.includes(PERMISSIONS.projectWrite);
  const today = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: config.timezone,
  }).format(new Date());

  return (
    <div className="board-page">
      <div className="board-head">
        <div>
          <h1 className="page-title">Pengadaan</h1>
          <p className="page-subtitle">{today}</p>
        </div>
        {canWrite && (
          <Link to="/project-baru" className="btn btn-neutral">
            Project baru
          </Link>
        )}
      </div>

      {board.isPending ? (
        <p className="board-muted" role="status">
          Memuat paket…
        </p>
      ) : board.isError ? (
        <EmptyState
          title="Board tidak bisa dimuat"
          text={board.error.message}
          action={
            <Button variant="primary" onClick={() => void board.refetch()}>
              Coba lagi
            </Button>
          }
        />
      ) : (
        <>
          {status === 'open' && <TodaySection items={board.data.items} master={master} />}
          <section className="board-section" aria-labelledby="board-title">
            <div className="board-toolbar">
              <div>
                <h2 id="board-title" className="section-title">
                  {status !== 'open'
                    ? status === 'completed'
                      ? 'Paket selesai'
                      : 'Paket batal'
                    : groupBy === 'party'
                      ? 'Bola sedang di siapa'
                      : 'Sudah sampai tahap mana'}
                </h2>
                <PriorityGuide master={master} />
              </div>
              <div className="board-controls">
                <label className="board-filter">
                  <span className="visually-hidden">Saringan status</span>
                  <select
                    className="select"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as BoardStatus)}
                  >
                    {STATUS_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                {status === 'open' && (
                  <SegmentedControl
                    label="Kelompokkan paket"
                    value={groupBy}
                    onChange={setGroupBy}
                    options={[
                      { value: 'party', label: 'Pemegang' },
                      { value: 'stage', label: 'Tahap' },
                    ]}
                  />
                )}
              </div>
            </div>
            {status !== 'open' ? (
              <ClosedList items={board.data.items} master={master} />
            ) : board.data.items.length === 0 ? (
              <EmptyState
                title="Belum ada paket yang berjalan"
                text={canWrite ? 'Buat project baru untuk mulai melacak.' : undefined}
                action={
                  canWrite ? (
                    <Link to="/project-baru" className="btn btn-neutral">
                      Project baru
                    </Link>
                  ) : undefined
                }
              />
            ) : (
              <Columns items={board.data.items} master={master} groupBy={groupBy} />
            )}
          </section>
        </>
      )}
      <Outlet context={{ me, config }} />
    </div>
  );
}

function PriorityGuide({ master }: { master: MasterData }) {
  const active = master.priorities.filter((p) => p.isActive);
  return (
    <Popover
      title="Arti prioritas"
      trigger={
        <>
          <InfoIcon />
          Panduan prioritas
        </>
      }
    >
      <ul className="guide-list">
        {active.map((p) => (
          <li key={p.id}>
            <PriorityBadge code={p.code} level={p.level} priorities={master.priorities} />
            <div>
              <strong>{p.name}</strong>
              {p.guideQuestion && <div className="board-muted">{p.guideQuestion}</div>}
            </div>
          </li>
        ))}
      </ul>
    </Popover>
  );
}

function docLine(i: BoardItem) {
  return `${i.packageName}, ${packageDocument(i.rfNumbers, i.poNumbers)}`;
}

/** Membuka lembar follow up untuk paket kartu ini. ID paket ada di alamat, bukan pilihan di form. */
function useFollowUp(): ((packageId: string) => void) | null {
  const navigate = useNavigate();
  const { me } = useOutletContext<{ me: Me }>();
  if (!me.permissions.includes(PERMISSIONS.followupWrite)) return null;
  return (packageId: string) => void navigate(`/follow-up/${packageId}`, { state: { inApp: true } });
}

function followLabel(i: BoardItem) {
  return `Follow up ${i.projectName}, ${docLine(i)}`;
}

function TodaySection({ items, master }: { items: BoardItem[]; master: MasterData }) {
  const due = items.filter((i) => i.followupDue);
  const followUp = useFollowUp();
  const partyName = (id: string | null) => master.parties.find((p) => p.id === id)?.name;
  return (
    <section className="board-section" aria-labelledby="today-title">
      <h2 id="today-title" className="section-title">
        Perlu di-follow up hari ini
      </h2>
      {due.length === 0 ? (
        <p className="today-empty">Tidak ada yang perlu di-follow up hari ini.</p>
      ) : (
        <ul className="today-list">
          {due.map((i) => {
            const scheduled = i.followupDue!.isScheduled && i.nextAction;
            const party = partyName(i.partyId) ?? i.partyName;
            return (
              <li key={i.packageId} className="today-row">
                <div className="today-main">
                  <Link to={`/paket/${i.packageId}`} className="today-title card-link">
                    {i.projectName}
                  </Link>
                  <span className="board-muted">
                    {docLine(i)}.{' '}
                    {scheduled
                      ? `${i.nextAction}${party ? `, ${party}` : ''}`
                      : 'Perlu dikonfirmasi: belum ada kabar baru.'}
                  </span>
                </div>
                <span className={`today-sla tone-${slaTone(i.slaStatus)}`}>{slaText(i)}</span>
                {followUp && (
                  <Button variant="neutral" aria-label={followLabel(i)} onClick={() => followUp(i.packageId)}>
                    Follow up
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Kolom dibuat dari data: pihak atau tahap yang aktif, ditambah yang tidak aktif tetapi masih memegang paket. */
function buildColumns(
  items: BoardItem[],
  master: MasterData,
  groupBy: GroupBy,
  workflowId: string,
): Column[] {
  if (groupBy === 'party') {
    const running = items.filter((i) => !i.isPaused);
    const cols: Column[] = master.parties
      .filter((p) => p.isActive || running.some((i) => i.partyId === p.id))
      .map((p) => ({
        key: p.id,
        name: p.name,
        dot: p.color,
        items: running.filter((i) => i.partyId === p.id),
      }));
    cols.push({
      key: 'waiting',
      name: 'Menunggu',
      dot: 'var(--dot-waiting)',
      items: items.filter((i) => i.isPaused),
    });
    return cols;
  }
  const inFlow = items.filter((i) => i.workflowId === workflowId);
  return master.stages
    .filter((s) => s.workflowId === workflowId && (s.isActive || inFlow.some((i) => i.stageId === s.id)))
    .map((s) => ({
      key: s.id,
      name: s.name,
      dot: 'var(--dot-neutral)',
      items: inFlow.filter((i) => i.stageId === s.id),
    }));
}

function Columns({ items, master, groupBy }: { items: BoardItem[]; master: MasterData; groupBy: GroupBy }) {
  const workflows = master.workflows.filter((w) => w.isActive || items.some((i) => i.workflowId === w.id));
  const [workflowId, setWorkflowId] = useState(workflows[0]?.id ?? '');
  const columns = useMemo(
    () => buildColumns(items, master, groupBy, workflowId),
    [items, master, groupBy, workflowId],
  );
  return (
    <>
      {groupBy === 'stage' && workflows.length > 1 && (
        <label className="workflow-pick">
          Alur kerja
          <select className="select" value={workflowId} onChange={(e) => setWorkflowId(e.target.value)}>
            {workflows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="columns-scroll">
        <div className={`columns columns-${groupBy}`}>
          {columns.map((c) => (
            <section key={c.key} className="column" aria-label={`${c.name}, ${c.items.length} paket`}>
              <h3 className="column-head">
                <PartyDot color={c.dot} size={10} />
                <span className="column-name">{c.name}</span>
                <span className="column-count">{c.items.length}</span>
              </h3>
              {c.items.length === 0 ? (
                <p className="column-empty">Tidak ada paket</p>
              ) : (
                c.items.map((i) => <Card key={i.packageId} item={i} master={master} groupBy={groupBy} />)
              )}
            </section>
          ))}
        </div>
      </div>
    </>
  );
}

function Card({ item: i, master, groupBy }: { item: BoardItem; master: MasterData; groupBy: GroupBy }) {
  const followUp = useFollowUp();
  const priority = master.priorities.find((p) => p.code === i.priorityCode);
  const party = master.parties.find((p) => p.id === i.partyId);
  const used = usedText(i);
  const running = !i.isPaused && used !== null;
  return (
    <article className="card">
      <div className="card-top">
        <div className="card-title-wrap">
          <h4 className="card-title">
            <Link to={`/paket/${i.packageId}`} className="card-link">
              {i.projectName}
            </Link>
          </h4>
          <div className="board-muted">{docLine(i)}</div>
        </div>
        <PriorityBadge
          code={i.priorityCode}
          name={priority?.name}
          level={i.priorityLevel}
          priorities={master.priorities}
        />
      </div>
      <div className="card-tag">
        {groupBy === 'stage' && <PartyDot color={party?.color} />}
        <span>{groupBy === 'party' ? i.stageName : i.partyName}</span>
      </div>
      {running ? (
        <div className="card-sla">
          <SlaBar usedSeconds={i.usedSeconds!} targetDays={i.targetDays!} status={i.slaStatus} />
          <div className="card-sla-text">
            <span className="board-muted">{used}</span>
            <span className={`card-sla-status tone-${slaTone(i.slaStatus)}`}>{slaText(i)}</span>
          </div>
        </div>
      ) : (
        <div className="card-note">{i.isPaused ? (i.pauseReason ?? 'Dijeda') : slaText(i)}</div>
      )}
      {followUp && (
        <button
          type="button"
          className="card-follow"
          aria-label={followLabel(i)}
          onClick={() => followUp(i.packageId)}
        >
          Follow up
        </button>
      )}
    </article>
  );
}

function ClosedList({ items, master }: { items: BoardItem[]; master: MasterData }) {
  if (items.length === 0) return <EmptyState title="Tidak ada paket dengan status ini" />;
  return (
    <GroupedList>
      {items.map((i) => (
        <li key={i.packageId} className="row closed-row">
          <div className="today-main">
            <Link to={`/paket/${i.packageId}`} className="today-title card-link">
              {i.projectName}
            </Link>
            <span className="board-muted">{docLine(i)}</span>
          </div>
          <PriorityBadge code={i.priorityCode} level={i.priorityLevel} priorities={master.priorities} />
        </li>
      ))}
    </GroupedList>
  );
}
