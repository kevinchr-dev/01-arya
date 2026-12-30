import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { changePasswordInput, loginInput, type Me } from '@pelacak/shared';
import { CONFIG, DATABASE } from '../common/context.js';
import { parseInput } from '../common/parse.js';
import type { Config } from '../config.js';
import type { Database } from '../db/database.js';
import { LoginOnly, LogResource, Public } from './access.decorator.js';
import { AuthService, toMe } from './auth.service.js';
import { clearSessionCookie, resolveSession, setSessionCookie } from './sessions.js';

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CONFIG) private readonly cfg: Config,
  ) {}

  private get secureCookie(): boolean {
    return !this.cfg.isDevelopment;
  }

  @Post('login')
  @Public()
  @HttpCode(200)
  async login(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ): Promise<Me> {
    const { token, expiresAt } = await this.auth.login(req, parseInput(loginInput, body));
    setSessionCookie(res, token, expiresAt, this.secureCookie);
    const session = await resolveSession(this.db, req.ctx.requestId, token);
    return toMe(session!);
  }

  @Post('logout')
  @LoginOnly()
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(req);
    clearSessionCookie(res, this.secureCookie);
  }

  @Get('me')
  @LoginOnly()
  @LogResource('users')
  me(@Req() req: Request): Me {
    return toMe(req.ctx.session!);
  }

  @Post('password')
  @LoginOnly()
  @HttpCode(200)
  async changePassword(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ): Promise<Me> {
    const { token, expiresAt } = await this.auth.changePassword(req, parseInput(changePasswordInput, body));
    setSessionCookie(res, token, expiresAt, this.secureCookie);
    const session = await resolveSession(this.db, req.ctx.requestId, token);
    return toMe(session!);
  }
}
