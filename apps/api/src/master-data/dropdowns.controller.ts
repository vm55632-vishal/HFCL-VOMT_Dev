import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { DROPDOWN_LIST_KEYS, PERMISSIONS } from '@vop/shared';
import { CurrentUser, type AuthUser } from '../auth/auth-user';
import { RequirePermissions } from '../authz/permissions.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { DropdownsService } from './dropdowns.service';

const createSchema = z
  .object({
    listKey: z.enum(DROPDOWN_LIST_KEYS as [string, ...string[]]),
    value: z.string().trim().min(1).max(60),
    sortOrder: z.number().int().min(0).max(100_000).optional(),
  })
  .strict();
type CreateBody = z.infer<typeof createSchema>;

const updateSchema = z
  .object({
    sortOrder: z.number().int().min(0).max(100_000).optional(),
    active: z.boolean().optional(),
  })
  .strict();
type UpdateBody = z.infer<typeof updateSchema>;

@ApiTags('dropdowns')
@Controller('dropdowns')
export class DropdownsController {
  constructor(private readonly dropdowns: DropdownsService) {}

  @Get()
  @ApiOperation({ summary: 'Active dropdown options, grouped by list (for the intake form)' })
  grouped() {
    return this.dropdowns.grouped();
  }

  @Get('all')
  @RequirePermissions(PERMISSIONS.SettingsRead)
  @ApiOperation({ summary: 'Every dropdown option, active or not (admin)' })
  all(@Query('list') list?: string) {
    return this.dropdowns
      .list(true)
      .then((rows) => (list ? rows.filter((r) => r.listKey === list) : rows));
  }

  @Post()
  @RequirePermissions(PERMISSIONS.SettingsManage)
  @ApiOperation({ summary: 'Add a dropdown option (admin)' })
  create(
    @CurrentUser() actor: AuthUser,
    @Body(new ZodValidationPipe(createSchema)) body: CreateBody,
  ) {
    return this.dropdowns.create(body as Parameters<DropdownsService['create']>[0], actor.id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.SettingsManage)
  @ApiOperation({ summary: 'Reorder or (de)activate a dropdown option (admin)' })
  update(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateSchema)) body: UpdateBody,
  ) {
    return this.dropdowns.update(id, body, actor.id);
  }
}
