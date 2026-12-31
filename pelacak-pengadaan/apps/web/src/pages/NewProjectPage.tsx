import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  zonedLocalToIso,
  type Created,
  type CreateProjectInput,
  type Me,
  type PublicConfig,
} from '@pelacak/shared';
import { api, ApiFailure } from '../lib/api.ts';
import { Button, PriorityBadge, useToast } from '../ui/index.ts';

type Errors = Record<string, string>;

export function NewProjectPage() {
  const { me, config } = useOutletContext<{ me: Me; config: PublicConfig }>();
  const master = config.master!;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const id = useId();

  const priorities = master.priorities.filter((p) => p.isActive);
  const workflows = master.workflows.filter((w) => w.isActive);
  const types = master.packageTypes.filter((t) => t.isActive);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [priorityId, setPriorityId] = useState('');
  const [reason, setReason] = useState('');
  const [showExamples, setShowExamples] = useState(true);
  const [dueDate, setDueDate] = useState('');
  const [picId, setPicId] = useState(master.users.some((u) => u.id === me.id) ? me.id : '');
  const [packageTypeId, setPackageTypeId] = useState(types[0]?.id ?? '');
  const [workflowId, setWorkflowId] = useState(workflows[0]?.id ?? '');
  const [startedAt, setStartedAt] = useState('');
  const [estimatedValue, setEstimatedValue] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const priority = priorities.find((p) => p.id === priorityId);
  const needsReason = Boolean(priority?.requiresReason);
  const blocked = !name.trim() || !priority || (needsReason && !reason.trim()) || !picId || saving;

  // Target SLA tiap tahap alur kerja untuk prioritas terpilih, dengan pemegang bawaan tahapnya.
  const targets = priority
    ? master.stages
        .filter((s) => s.workflowId === workflowId && s.isActive)
        .sort((a, b) => a.position - b.position)
        .map((s) => ({
          stage: s.name,
          days: master.slaTargets.find(
            (t) => t.priorityId === priority.id && t.stageId === s.id && t.partyId === s.defaultPartyId,
          )?.targetDays,
        }))
        .filter((t) => t.days !== undefined)
    : [];

  const err = (field: string) =>
    errors[field] ? (
      <span id={`${id}-${field}-error`} className="field-error">
        {errors[field]}
      </span>
    ) : null;
  const described = (field: string) => (errors[field] ? `${id}-${field}-error` : undefined);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (blocked) return;
    setSaving(true);
    setErrors({});
    setMessage(null);
    const body: CreateProjectInput = {
      name,
      description: description || null,
      priorityId,
      priorityReason: needsReason ? reason : null,
      dueDate: dueDate || null,
      picId,
      packageTypeId,
      workflowId,
      estimatedValue: estimatedValue === '' ? null : Number(estimatedValue),
      startedAt: startedAt ? zonedLocalToIso(startedAt, config.timezone) : null,
    };
    try {
      await api<Created>('/projects', { method: 'POST', body });
      await qc.invalidateQueries({ queryKey: ['board'] });
      toast('Project tersimpan.');
      await navigate('/', { replace: true });
    } catch (error) {
      if (error instanceof ApiFailure) {
        setErrors(error.body.fields ?? {});
        setMessage(error.body.message);
      } else {
        setMessage('Project belum tersimpan. Coba lagi.');
      }
      setSaving(false);
    }
  }

  return (
    <form className="form-page" onSubmit={submit} noValidate>
      <div className="form-bar">
        <Link to="/" className="form-cancel">
          Batal
        </Link>
        <h1 className="form-title">Project baru</h1>
        <Button type="submit" variant="primary" disabled={blocked} aria-disabled={blocked}>
          {saving ? 'Menyimpan…' : 'Simpan'}
        </Button>
      </div>

      {message && (
        <p className="notice notice-error" role="alert">
          {message}
        </p>
      )}

      <section className="form-section">
        <h2 className="form-heading">Kebutuhan</h2>
        <div className="form-group">
          <label className="form-stack">
            <span className="form-label">Nama project</span>
            <input
              className="form-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: UPS ruang server"
              maxLength={200}
              required
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={described('name')}
            />
            {err('name')}
          </label>
          <label className="form-stack">
            <span className="form-label">Apa yang dibutuhkan</span>
            <textarea
              className="form-input"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Barang atau jasa, jumlah, dan alasannya"
              maxLength={4000}
              aria-describedby={described('description')}
            />
            {err('description')}
          </label>
        </div>
      </section>

      <section className="form-section">
        <div className="form-heading-row">
          <h2 className="form-heading" id={`${id}-priority`}>
            Prioritas
          </h2>
          <button
            type="button"
            className="link-btn"
            aria-expanded={showExamples}
            onClick={() => setShowExamples((v) => !v)}
          >
            {showExamples ? 'Sembunyikan contoh' : 'Lihat contoh'}
          </button>
        </div>
        <p className="form-help">Baca dari atas, lalu berhenti di jawaban &quot;ya&quot; yang pertama.</p>
        <div
          className="form-group"
          role="radiogroup"
          aria-labelledby={`${id}-priority`}
          aria-describedby={described('priorityId')}
        >
          {priorities.map((p) => (
            <label key={p.id} className={p.id === priorityId ? 'form-choice is-selected' : 'form-choice'}>
              <input
                type="radio"
                name="priority"
                className="visually-hidden"
                value={p.id}
                checked={p.id === priorityId}
                onChange={() => setPriorityId(p.id)}
              />
              <PriorityBadge code={p.code} level={p.level} priorities={master.priorities} size="md" />
              <span className="form-choice-text">
                <span className="form-choice-name">{p.name}</span>
                {p.guideQuestion && <span className="form-choice-ask">{p.guideQuestion}</span>}
              </span>
              {p.id === priorityId && <span className="form-check" aria-hidden="true" />}
            </label>
          ))}
        </div>
        {err('priorityId')}
        {needsReason && (
          <div className="form-group">
            <label className="form-stack">
              <span className="form-label">Alasan memilih {priority!.name}. Wajib diisi</span>
              <textarea
                className="form-input"
                rows={1}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={priority!.guideQuestion ?? undefined}
                maxLength={2000}
                aria-invalid={errors.priorityReason ? true : undefined}
                aria-describedby={described('priorityReason')}
              />
              {err('priorityReason')}
            </label>
          </div>
        )}
        <p className="form-note" aria-live="polite">
          {!priority
            ? 'Belum dipilih. Prioritas menentukan target SLA dan urutan di board.'
            : targets.length === 0
              ? `Belum ada target SLA untuk ${priority.code} di alur kerja ini.`
              : `Target SLA ${priority.code}: ${targets.map((t) => `${t.stage} ${t.days} hari`).join(', ')} kerja.`}
        </p>
        {showExamples && (
          <div className="form-group form-table-wrap">
            <table className="form-table">
              <thead>
                <tr>
                  <th scope="col">Kode</th>
                  <th scope="col">Contoh pengadaan</th>
                  <th scope="col">Jangan pilih kalau</th>
                </tr>
              </thead>
              <tbody>
                {priorities.map((p) => (
                  <tr key={p.id}>
                    <th scope="row">{p.code}</th>
                    <td>{p.guideExample}</td>
                    <td>{p.guideAvoid}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="form-section">
        <h2 className="form-heading">Pelaksanaan</h2>
        <div className="form-group">
          <Line label="Due date" error={err('dueDate')}>
            <input
              type="date"
              className="form-control"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              aria-describedby={described('dueDate')}
            />
          </Line>
          <Line label="PIC" error={err('picId')}>
            <select
              className="form-control"
              value={picId}
              onChange={(e) => setPicId(e.target.value)}
              required
            >
              {!picId && <option value="">Pilih</option>}
              {master.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </Line>
          <Line label="Paket pertama" error={err('packageTypeId')}>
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
          </Line>
          <Line label="Alur kerja" error={err('workflowId') ?? err('stageId')}>
            <select
              className="form-control"
              value={workflowId}
              onChange={(e) => setWorkflowId(e.target.value)}
            >
              {workflows.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </Line>
          <Line label="Mulai" error={err('startedAt')}>
            <input
              type="datetime-local"
              className="form-control"
              value={startedAt}
              onChange={(e) => setStartedAt(e.target.value)}
              aria-describedby={`${id}-start-hint`}
            />
          </Line>
          <Line label="Estimasi nilai (Rp)" error={err('estimatedValue')}>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              className="form-control form-number"
              value={estimatedValue}
              onChange={(e) => setEstimatedValue(e.target.value)}
              placeholder="Opsional"
            />
          </Line>
        </div>
        <p className="form-note" id={`${id}-start-hint`}>
          Kosongkan Mulai kalau project dimulai sekarang. Paket lain, misalnya jasa instalasi, bisa
          ditambahkan nanti.
        </p>
      </section>
    </form>
  );
}

function Line({ label, error, children }: { label: string; error: ReactNode; children: ReactNode }) {
  return (
    <div className="form-line-wrap">
      <label className="form-line">
        <span>{label}</span>
        {children}
      </label>
      {error}
    </div>
  );
}
