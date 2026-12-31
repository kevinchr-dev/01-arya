import {
  Controller,
  Get,
  HttpStatus,
  Inject,
  Logger,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { PERMISSIONS, redactionInput, type ActionResult } from '@pelacak/shared';
import { Permission, SkipLog } from '../auth/access.decorator.js';
import { DATABASE, txContext } from '../common/context.js';
import { AppError } from '../common/errors.js';
import type { Database } from '../db/database.js';
import { writeRequestLog } from '../log/system-log.js';
import { ActionRunner } from '../packages/action-runner.js';
import { RecordActions } from '../packages/records.service.js';
import { INLINE_TYPES } from './file-kind.js';
import { STORAGE, type Storage } from './storage.js';

const uuid = () => new ParseUUIDPipe({ errorHttpStatusCode: 404 });

@Controller('attachments')
export class AttachmentsController {
  private readonly log = new Logger('attachments');

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(ActionRunner) private readonly run: ActionRunner,
    @Inject(RecordActions) private readonly records: RecordActions,
  ) {}

  /** Unduhan dicatat sebagai write (download). Hanya gambar dan PDF yang boleh tampil langsung di browser. */
  @Get(':id')
  @SkipLog()
  @Permission(PERMISSIONS.projectRead)
  async download(@Req() req: Request, @Res() res: Response, @Param('id', uuid()) id: string): Promise<void> {
    const a = await this.db.withTx(txContext(req), async (trx) => {
      const row = await trx
        .selectFrom('attachments as a')
        .innerJoin('project_events as e', 'e.id', 'a.event_id')
        .innerJoin('projects as j', 'j.id', 'e.project_id')
        .leftJoin('attachment_redactions as r', 'r.attachment_id', 'a.id')
        .select([
          'a.id',
          'a.file_name',
          'a.mime_type',
          'a.size_bytes',
          'a.storage_key',
          'a.sha256',
          'r.reason',
          'j.deleted_at',
        ])
        .where('a.id', '=', id)
        .executeTakeFirst();
      if (!row || row.deleted_at) throw new AppError(HttpStatus.NOT_FOUND, 'File tidak ditemukan.');
      if (row.reason !== null)
        throw new AppError(HttpStatus.GONE, `Isi file ini sudah dihapus. Alasan: ${row.reason}`);
      await writeRequestLog(trx, req, {
        logClass: 'write',
        action: 'download',
        status: 200,
        resourceType: 'attachments',
        resourceId: row.id,
      });
      return row;
    });
    const stream = await this.storage.open(a.storage_key);
    if (!stream) {
      this.log.error(`isi file hilang dari penyimpanan: ${a.id} (${a.storage_key})`);
      throw new AppError(HttpStatus.NOT_FOUND, 'Isi file tidak ditemukan di penyimpanan. Hubungi admin.');
    }
    const inline = INLINE_TYPES.has(a.mime_type);
    res.status(200);
    res.setHeader('Content-Type', a.mime_type);
    res.setHeader('Content-Length', String(a.size_bytes));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Digest', `sha-256=${Buffer.from(a.sha256, 'hex').toString('base64')}`);
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${a.file_name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(a.file_name)}`,
    );
    stream.pipe(res);
  }

  /** Catatan dan sidik jari tetap ada. File dihapus SETELAH transaksi berhasil. */
  @Post(':id/redaction')
  @Permission(PERMISSIONS.attachmentRedact)
  async redact(@Req() req: Request, @Param('id', uuid()) id: string): Promise<ActionResult> {
    const r = await this.run.run(req, redactionInput, (trx, input) =>
      this.records.redact(trx, id, input.reason),
    );
    try {
      await this.storage.remove(r.storageKey);
    } catch (err) {
      // Catatan penghapusan sudah tersimpan; file yang tertinggal tidak bisa diunduh lagi (410).
      this.log.error(`gagal menghapus isi file ${id}: ${String(err)}`);
    }
    return { eventId: null, id };
  }
}
