import { Body, Controller, Inject, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { addPackageInput, createProjectInput, PERMISSIONS, type Created } from '@pelacak/shared';
import { Permission } from '../auth/access.decorator.js';
import { txContext } from '../common/context.js';
import { parseInput } from '../common/parse.js';
import { ProjectsService } from './projects.service.js';

@Controller('projects')
export class ProjectsController {
  constructor(@Inject(ProjectsService) private readonly projects: ProjectsService) {}

  @Post()
  @Permission(PERMISSIONS.projectWrite)
  create(@Req() req: Request, @Body() body: unknown): Promise<Created> {
    return this.projects.create(txContext(req), parseInput(createProjectInput, body));
  }

  @Post(':id/packages')
  @Permission(PERMISSIONS.projectWrite)
  addPackage(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body() body: unknown,
  ): Promise<Created> {
    return this.projects.addPackage(txContext(req), id, parseInput(addPackageInput, body));
  }
}
