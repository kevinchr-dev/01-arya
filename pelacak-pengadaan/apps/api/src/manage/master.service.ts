// Data master (gambar 14), vendor, dan kontak.
import { Injectable } from '@nestjs/common';
import { sql, type RawBuilder } from 'kysely';
import type { z } from 'zod';
import type { masterSave, MasterPage, vendorSave, VendorPage } from '@pelacak/shared';
import type { Tx } from '../db/database.js';
import {
  applyRow,
  count,
  invalid,
  referenced,
  rejectDuplicates,
  USED_MESSAGE,
  type InputRow,
  type RowOutcome,
  type RowSpec,
} from './rows.js';

type Refs = (id: string) => RawBuilder<unknown>[];
const blockIfUsed =
  (refs: Refs): RowSpec['blockDelete'] =>
  async (trx, id) =>
    (await referenced(trx, refs(id))) ? USED_MESSAGE : null;

const nextPosition = (table: string) => async (trx: Tx) => {
  const r = await sql<{ p: number }>`
    SELECT coalesce(max(position), 0) + 1 AS p FROM ${sql.table(table)} WHERE deleted_at IS NULL`.execute(
    trx,
  );
  return { position: r.rows[0]!.p };
};

const SPECS = {
  parties: {
    table: 'parties',
    columns: { name: 'name', isInternal: 'is_internal', color: 'color', isActive: 'is_active' },
    insertExtra: nextPosition('parties'),
    blockDelete: blockIfUsed((id) => [
      sql`SELECT 1 FROM project_events WHERE party_id = ${id}`,
      sql`SELECT 1 FROM followups WHERE party_id = ${id}`,
      sql`SELECT 1 FROM stages WHERE default_party_id = ${id} AND deleted_at IS NULL`,
      sql`SELECT 1 FROM sla_policies WHERE party_id = ${id} AND deleted_at IS NULL`,
      sql`SELECT 1 FROM contacts WHERE party_id = ${id} AND deleted_at IS NULL`,
    ]),
  },
  packageTypes: {
    table: 'package_types',
    columns: { name: 'name', isActive: 'is_active' },
    blockDelete: blockIfUsed((id) => [sql`SELECT 1 FROM packages WHERE package_type_id = ${id}`]),
  },
  channels: {
    table: 'channels',
    columns: { name: 'name', needsWrittenSummary: 'needs_written_summary', isActive: 'is_active' },
    insertExtra: nextPosition('channels'),
    blockDelete: blockIfUsed((id) => [sql`SELECT 1 FROM followups WHERE channel_id = ${id}`]),
  },
  reasons: {
    table: 'reasons',
    columns: { name: 'name', kind: 'kind', pausesSla: 'pauses_sla', isActive: 'is_active' },
    blockDelete: blockIfUsed((id) => [sql`SELECT 1 FROM project_events WHERE reason_id = ${id}`]),
  },
  documentTypes: {
    table: 'document_types',
    columns: { name: 'name', isActive: 'is_active' },
    blockDelete: blockIfUsed((id) => [sql`SELECT 1 FROM attachments WHERE document_type_id = ${id}`]),
  },
  workflows: {
    table: 'workflows',
    columns: { name: 'name', isActive: 'is_active' },
    blockDelete: blockIfUsed((id) => [
      sql`SELECT 1 FROM packages WHERE workflow_id = ${id}`,
      sql`SELECT 1 FROM stages WHERE workflow_id = ${id} AND deleted_at IS NULL`,
    ]),
  },
} satisfies Record<keyof MasterPage, RowSpec>;

@Injectable()
export class MasterService {
  async master(trx: Tx): Promise<MasterPage> {
    const base = (
      table: string,
      extra: RawBuilder<unknown> | null,
      use: RawBuilder<unknown>,
      order = sql`name`,
    ) => sql`
      SELECT t.id, t.updated_at::text AS version, t.deleted_at IS NOT NULL AS deleted, t.name,
             t.is_active AS "isActive", (${use})::int AS "activeUse"${extra ? sql`, ${extra}` : sql``}
      FROM ${sql.table(table)} t ORDER BY t.deleted_at IS NOT NULL, ${order}`;
    const none = sql`0`;
    const open = (where: RawBuilder<unknown>) =>
      sql`SELECT count(*) FROM v_board b JOIN packages pk ON pk.id = b.package_id WHERE b.outcome IS NULL AND ${where}`;
    const [parties, packageTypes, channels, reasons, documentTypes, workflows] = await Promise.all([
      base(
        'parties',
        sql`t.is_internal AS "isInternal", t.color`,
        open(sql`b.party_id = t.id`),
        sql`t.position`,
      ).execute(trx),
      base('package_types', null, open(sql`pk.package_type_id = t.id`)).execute(trx),
      base('channels', sql`t.needs_written_summary AS "needsWrittenSummary"`, none, sql`t.position`).execute(
        trx,
      ),
      // Alasan tunda dianggap dipakai selama ada paket yang sedang ditunda dengan alasan itu.
      base(
        'reasons',
        sql`t.kind, t.pauses_sla AS "pausesSla"`,
        open(sql`b.is_paused AND b.pause_reason = t.name AND t.kind = 'hold'`),
        sql`t.kind, t.name`,
      ).execute(trx),
      base('document_types', null, none).execute(trx),
      base('workflows', null, open(sql`pk.workflow_id = t.id`)).execute(trx),
    ]);
    return {
      parties: parties.rows as MasterPage['parties'],
      packageTypes: packageTypes.rows as MasterPage['packageTypes'],
      channels: channels.rows as MasterPage['channels'],
      reasons: reasons.rows as MasterPage['reasons'],
      documentTypes: documentTypes.rows as MasterPage['documentTypes'],
      workflows: workflows.rows as MasterPage['workflows'],
    };
  }

  async saveMaster(trx: Tx, input: z.output<typeof masterSave>): Promise<number> {
    const out: { outcome: RowOutcome }[] = [];
    for (const group of Object.keys(SPECS) as (keyof typeof SPECS)[]) {
      const rows = input[group] as InputRow[];
      if (group === 'reasons') {
        // Nama alasan unik per jenis.
        rejectDuplicates(
          rows,
          (r) => `${String(r.kind)}|${String(r.name)}`,
          (i) => `reasons.${i}.name`,
          'Nama alasan ini dipakai dua kali untuk jenis yang sama.',
        );
      } else {
        rejectDuplicates(
          rows,
          (r) => String(r.name),
          (i) => `${group}.${i}.name`,
          'Nama ini dipakai dua kali.',
        );
      }
      for (const [i, row] of rows.entries()) {
        if (group === 'reasons') await this.checkReason(trx, row, i);
        out.push(await applyRow(trx, SPECS[group], row, `${group}.${i}`));
      }
    }
    return count(out);
  }

  private async checkReason(trx: Tx, row: InputRow, i: number) {
    if (row.pausesSla && row.kind !== 'hold')
      throw invalid(`reasons.${i}.pausesSla`, 'Hanya alasan tunda yang bisa menghentikan SLA.');
    if (!row.id) return;
    const cur = await trx.selectFrom('reasons').select('kind').where('id', '=', row.id).executeTakeFirst();
    // Mengganti jenis akan mengubah arti kejadian lama yang memakai alasan ini.
    if (cur && cur.kind !== row.kind)
      throw invalid(
        `reasons.${i}.kind`,
        'Jenis alasan tidak bisa diubah. Buat alasan baru dengan jenis lain.',
      );
  }

  // ---------------------------------------------------------------- vendor dan kontak

  async vendors(trx: Tx): Promise<VendorPage> {
    const [vendors, contacts, parties] = await Promise.all([
      sql<VendorPage['vendors'][number]>`
        SELECT v.id, v.updated_at::text AS version, v.deleted_at IS NOT NULL AS deleted, v.name, v.phone, v.email,
               v.address, v.note, v.is_active AS "isActive",
               (SELECT count(*)::int FROM package_vendors pv JOIN v_board b ON b.package_id = pv.package_id
                 WHERE pv.vendor_id = v.id AND pv.deleted_at IS NULL AND b.outcome IS NULL) AS "activeUse"
        FROM vendors v ORDER BY v.deleted_at IS NOT NULL, v.name`.execute(trx),
      sql<VendorPage['contacts'][number]>`
        SELECT c.id, c.updated_at::text AS version, c.deleted_at IS NOT NULL AS deleted, c.name,
               c.party_id AS "partyId", c.vendor_id AS "vendorId", c.phone, c.email, c.is_active AS "isActive"
        FROM contacts c JOIN parties p ON p.id = c.party_id
        ORDER BY c.deleted_at IS NOT NULL, p.position, c.name`.execute(trx),
      trx
        .selectFrom('parties')
        .select(['id', 'name', 'is_internal as isInternal', 'is_active as isActive'])
        .where('deleted_at', 'is', null)
        .orderBy('position')
        .execute(),
    ]);
    return { vendors: vendors.rows, contacts: contacts.rows, parties };
  }

  async saveVendors(trx: Tx, input: z.output<typeof vendorSave>): Promise<number> {
    rejectDuplicates(
      input.vendors,
      (r) => r.name,
      (i) => `vendors.${i}.name`,
      'Nama vendor ini dipakai dua kali.',
    );
    const out: { outcome: RowOutcome }[] = [];
    for (const [i, row] of input.vendors.entries()) {
      out.push(
        await applyRow(
          trx,
          {
            table: 'vendors',
            columns: {
              name: 'name',
              phone: 'phone',
              email: 'email',
              address: 'address',
              note: 'note',
              isActive: 'is_active',
            },
            blockDelete: blockIfUsed((id) => [
              sql`SELECT 1 FROM package_vendors WHERE vendor_id = ${id}`,
              sql`SELECT 1 FROM purchase_orders WHERE vendor_id = ${id}`,
              sql`SELECT 1 FROM contacts WHERE vendor_id = ${id} AND deleted_at IS NULL`,
            ]),
          },
          row,
          `vendors.${i}`,
        ),
      );
    }
    for (const [i, row] of input.contacts.entries()) {
      if (!row.deleted) {
        const party = await trx
          .selectFrom('parties')
          .select('id')
          .where('id', '=', row.partyId)
          .where('deleted_at', 'is', null)
          .executeTakeFirst();
        if (!party) throw invalid(`contacts.${i}.partyId`, 'Pihak ini tidak ada. Pilih yang lain.');
        if (row.vendorId) {
          const vendor = await trx
            .selectFrom('vendors')
            .select('id')
            .where('id', '=', row.vendorId)
            .where('deleted_at', 'is', null)
            .executeTakeFirst();
          if (!vendor) throw invalid(`contacts.${i}.vendorId`, 'Vendor ini tidak ada. Pilih yang lain.');
        }
      }
      out.push(
        await applyRow(
          trx,
          {
            table: 'contacts',
            columns: {
              name: 'name',
              partyId: 'party_id',
              vendorId: 'vendor_id',
              phone: 'phone',
              email: 'email',
              isActive: 'is_active',
            },
            blockDelete: blockIfUsed((id) => [sql`SELECT 1 FROM followups WHERE contact_id = ${id}`]),
          },
          row,
          `contacts.${i}`,
        ),
      );
    }
    return count(out);
  }
}
