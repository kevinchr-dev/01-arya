import { sql } from 'kysely';
import type { MasterData } from '@pelacak/shared';
import type { Tx } from '../db/database.js';

/** Data master untuk form dan board. Yang sudah dihapus tidak ikut; yang tidak aktif ikut, ditandai. */
export async function readMasterData(trx: Tx): Promise<MasterData> {
  const [
    workflows,
    stages,
    parties,
    priorities,
    packageTypes,
    users,
    slaTargets,
    channels,
    reasons,
    vendors,
    contacts,
    workDays,
    holidays,
    settings,
  ] = await Promise.all([
    trx
      .selectFrom('workflows')
      .select(['id', 'name', 'is_active as isActive'])
      .where('deleted_at', 'is', null)
      .orderBy('name')
      .execute(),
    trx
      .selectFrom('stages')
      .select([
        'id',
        'workflow_id as workflowId',
        'name',
        'position',
        'default_party_id as defaultPartyId',
        'evidence_required as evidenceRequired',
        'requires_document as requiresDocument',
        'is_active as isActive',
      ])
      .where('deleted_at', 'is', null)
      .orderBy('workflow_id')
      .orderBy('position')
      .execute(),
    trx
      .selectFrom('parties')
      .select(['id', 'name', 'is_internal as isInternal', 'color', 'position', 'is_active as isActive'])
      .where('deleted_at', 'is', null)
      .orderBy('position')
      .execute(),
    trx
      .selectFrom('priorities')
      .select([
        'id',
        'code',
        'name',
        'level',
        'guide_question as guideQuestion',
        'guide_example as guideExample',
        'guide_avoid as guideAvoid',
        'requires_reason as requiresReason',
        'is_active as isActive',
      ])
      .where('deleted_at', 'is', null)
      .orderBy('level')
      .orderBy('code')
      .execute(),
    trx
      .selectFrom('package_types')
      .select(['id', 'name', 'is_active as isActive'])
      .where('deleted_at', 'is', null)
      .orderBy('name')
      .execute(),
    trx
      .selectFrom('users')
      .select(['id', 'name'])
      .where('deleted_at', 'is', null)
      .where('is_active', '=', true)
      .orderBy('name')
      .execute(),
    trx
      .selectFrom('sla_policies')
      .select([
        'priority_id as priorityId',
        'stage_id as stageId',
        'party_id as partyId',
        'target_days as targetDays',
      ])
      .where('deleted_at', 'is', null)
      .where('is_active', '=', true)
      .execute(),
    trx
      .selectFrom('channels')
      .select(['id', 'name', 'needs_written_summary as needsWrittenSummary', 'is_active as isActive'])
      .where('deleted_at', 'is', null)
      .orderBy('position')
      .execute(),
    trx
      .selectFrom('reasons')
      .select(['id', 'kind', 'name', 'pauses_sla as pausesSla', 'is_active as isActive'])
      .where('deleted_at', 'is', null)
      .orderBy('kind')
      .orderBy('name')
      .execute(),
    trx
      .selectFrom('vendors')
      .select(['id', 'name', 'is_active as isActive'])
      .where('deleted_at', 'is', null)
      .orderBy('name')
      .execute(),
    trx
      .selectFrom('contacts')
      .select(['id', 'party_id as partyId', 'vendor_id as vendorId', 'name', 'phone'])
      .where('deleted_at', 'is', null)
      .where('is_active', '=', true)
      .orderBy('name')
      .execute(),
    trx
      .selectFrom('work_days')
      .select('iso_day')
      .where('deleted_at', 'is', null)
      .where('is_working', '=', true)
      .execute(),
    // Libur dari sebulan lalu sampai setahun ke depan: cukup untuk tanggal yang diisi di form.
    trx
      .selectFrom('holidays')
      .select(['day', 'name'])
      .where('deleted_at', 'is', null)
      .where('day', '>=', sql<string>`current_date - 31`)
      .where('day', '<=', sql<string>`current_date + 400`)
      .orderBy('day')
      .execute(),
    trx
      .selectFrom('settings')
      .select(['key', sql<string>`value #>> '{}'`.as('value')])
      .where('key', 'in', ['attachment.max_mb', 'evidence.required'])
      .where('deleted_at', 'is', null)
      .execute(),
  ]);
  const setting = (k: string) => settings.find((x) => x.key === k)?.value;
  return {
    workflows,
    parties,
    priorities,
    packageTypes,
    users,
    slaTargets,
    channels,
    stages: stages as MasterData['stages'],
    reasons: reasons as MasterData['reasons'],
    vendors,
    contacts,
    calendar: { workDays: workDays.map((w) => w.iso_day), holidays },
    settings: {
      attachmentMaxMb: Number(setting('attachment.max_mb') ?? 20),
      evidenceRequired: setting('evidence.required') !== 'false',
    },
  };
}
