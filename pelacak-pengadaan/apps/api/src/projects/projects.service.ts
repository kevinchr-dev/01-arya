import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { addPackageInput, createProjectInput, Created } from '@pelacak/shared';
import { DATABASE } from '../common/context.js';
import { AppError } from '../common/errors.js';
import type { Database, Tx, TxContext } from '../db/database.js';
import { insertEvent } from '../db/events.js';

type CreateProject = z.output<typeof createProjectInput>;
type AddPackage = z.output<typeof addPackageInput>;

const invalid = (field: string, message: string) =>
  new AppError(HttpStatus.UNPROCESSABLE_ENTITY, message, { fields: { [field]: message } });

/** Jam server boleh sedikit berbeda dari jam browser. */
const CLOCK_SKEW_MS = 5 * 60_000;

@Injectable()
export class ProjectsService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /**
   * Satu transaksi: project, paket pertama, kejadian created, dan transition pertama ke tahap awal alur kerja
   * dengan pemegang bawaan tahap itu. Target SLA disalin trigger database saat transition dicatat.
   */
  async create(ctx: TxContext, input: CreateProject): Promise<Created> {
    const at = startTime(input.startedAt);
    return this.db.withTx(ctx, async (trx) => {
      const priority = await trx
        .selectFrom('priorities')
        .select(['requires_reason'])
        .where('id', '=', input.priorityId)
        .where('is_active', '=', true)
        .where('deleted_at', 'is', null)
        .executeTakeFirst();
      if (!priority) throw invalid('priorityId', 'Prioritas ini tidak tersedia. Pilih yang lain.');
      if (priority.requires_reason && !input.priorityReason)
        throw invalid('priorityReason', 'Prioritas ini wajib disertai alasan. Isi alasannya.');

      const pic = await trx
        .selectFrom('users')
        .select('id')
        .where('id', '=', input.picId)
        .where('is_active', '=', true)
        .where('deleted_at', 'is', null)
        .executeTakeFirst();
      if (!pic) throw invalid('picId', 'PIC ini tidak aktif. Pilih yang lain.');

      const type = await activePackageType(trx, input.packageTypeId);
      const stage = await firstStage(trx, input.workflowId);

      const project = await trx
        .insertInto('projects')
        .values({
          name: input.name,
          description: input.description,
          priority_id: input.priorityId,
          priority_reason: input.priorityReason,
          due_date: input.dueDate,
          pic_id: input.picId,
          estimated_value: input.estimatedValue === null ? null : input.estimatedValue.toFixed(2),
        })
        .returning('id')
        .executeTakeFirstOrThrow();

      const packageId = await startPackage(trx, {
        projectId: project.id,
        typeId: type.id,
        workflowId: input.workflowId,
        name: type.name,
        stage,
        at,
        summary: `Project dibuat: ${input.name}`,
      });
      return { projectId: project.id, packageId };
    });
  }

  /** Paket baru di project yang sama, mulai dari tahap yang dipilih dengan pemegang bawaan tahap itu. */
  async addPackage(ctx: TxContext, projectId: string, input: AddPackage): Promise<Created> {
    const at = startTime(input.startedAt);
    return this.db.withTx(ctx, async (trx) => {
      const project = await trx
        .selectFrom('projects')
        .select('id')
        .where('id', '=', projectId)
        .where('deleted_at', 'is', null)
        .executeTakeFirst();
      if (!project) throw new AppError(HttpStatus.NOT_FOUND, 'Project tidak ditemukan. Muat ulang halaman.');

      const type = await activePackageType(trx, input.packageTypeId);
      const stage = await activeStage(trx, input.workflowId, input.stageId);
      const packageId = await startPackage(trx, {
        projectId,
        typeId: type.id,
        workflowId: input.workflowId,
        name: input.name ?? type.name,
        stage,
        at,
        summary: `Paket ditambahkan: ${input.name ?? type.name}`,
      });
      return { projectId, packageId };
    });
  }
}

interface StageStart {
  id: string;
  name: string;
  partyId: string;
  partyName: string;
}

function startTime(startedAt: string | null): Date | null {
  if (!startedAt) return null;
  const at = new Date(startedAt);
  if (at.getTime() > Date.now() + CLOCK_SKEW_MS)
    throw invalid('startedAt', 'Tanggal mulai tidak boleh di masa depan.');
  return at;
}

async function activePackageType(trx: Tx, id: string) {
  const type = await trx
    .selectFrom('package_types')
    .select(['id', 'name'])
    .where('id', '=', id)
    .where('is_active', '=', true)
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
  if (!type) throw invalid('packageTypeId', 'Jenis paket ini tidak tersedia. Pilih yang lain.');
  return type;
}

function stagesOf(trx: Tx, workflowId: string) {
  return trx
    .selectFrom('stages as s')
    .innerJoin('workflows as w', 'w.id', 's.workflow_id')
    .leftJoin('parties as pa', (j) =>
      j.onRef('pa.id', '=', 's.default_party_id').on('pa.deleted_at', 'is', null),
    )
    .select(['s.id', 's.name', 'pa.id as partyId', 'pa.name as partyName'])
    .where('s.workflow_id', '=', workflowId)
    .where('w.is_active', '=', true)
    .where('w.deleted_at', 'is', null)
    .where('s.is_active', '=', true)
    .where('s.deleted_at', 'is', null);
}

function withParty(stage: { id: string; name: string; partyId: string | null; partyName: string | null }) {
  if (!stage.partyId || !stage.partyName)
    throw invalid(
      'stageId',
      `Tahap ${stage.name} belum punya pemegang bawaan. Minta admin mengaturnya di alur kerja.`,
    );
  return { id: stage.id, name: stage.name, partyId: stage.partyId, partyName: stage.partyName };
}

async function firstStage(trx: Tx, workflowId: string): Promise<StageStart> {
  const stage = await stagesOf(trx, workflowId).orderBy('s.position').limit(1).executeTakeFirst();
  if (!stage)
    throw invalid('workflowId', 'Alur kerja ini tidak tersedia atau belum punya tahap. Pilih yang lain.');
  return withParty(stage);
}

async function activeStage(trx: Tx, workflowId: string, stageId: string): Promise<StageStart> {
  const stage = await stagesOf(trx, workflowId).where('s.id', '=', stageId).executeTakeFirst();
  if (!stage)
    throw invalid('stageId', 'Tahap ini bukan bagian dari alur kerja yang dipilih. Pilih tahap lain.');
  return withParty(stage);
}

/** Paket, kejadian created, dan transition pertama. */
async function startPackage(
  trx: Tx,
  p: {
    projectId: string;
    typeId: string;
    workflowId: string;
    name: string;
    stage: StageStart;
    at: Date | null;
    summary: string;
  },
): Promise<string> {
  const pkg = await trx
    .insertInto('packages')
    .values({ project_id: p.projectId, package_type_id: p.typeId, workflow_id: p.workflowId, name: p.name })
    .returning('id')
    .executeTakeFirstOrThrow();
  // Waktu kosong = waktu transaksi di database, supaya tidak bergantung pada jam server aplikasi.
  const occurredAt = p.at ?? (await sql<{ now: Date }>`SELECT now() AS now`.execute(trx)).rows[0]!.now;
  await insertEvent(trx, {
    project_id: p.projectId,
    package_id: pkg.id,
    event_type: 'created',
    occurred_at: occurredAt,
    summary: p.summary,
  });
  await insertEvent(trx, {
    project_id: p.projectId,
    package_id: pkg.id,
    event_type: 'transition',
    occurred_at: occurredAt,
    summary: `Mulai di ${p.stage.name}, ${p.stage.partyName}`,
    stage_id: p.stage.id,
    party_id: p.stage.partyId,
  });
  return pkg.id;
}
