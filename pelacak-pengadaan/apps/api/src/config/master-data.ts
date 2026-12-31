import type { MasterData } from '@pelacak/shared';
import type { Tx } from '../db/database.js';

/** Data master untuk form dan board. Yang sudah dihapus tidak ikut; yang tidak aktif ikut, ditandai. */
export async function readMasterData(trx: Tx): Promise<MasterData> {
  const [workflows, stages, parties, priorities, packageTypes, users, slaTargets] = await Promise.all([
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
  ]);
  return { workflows, stages, parties, priorities, packageTypes, users, slaTargets };
}
