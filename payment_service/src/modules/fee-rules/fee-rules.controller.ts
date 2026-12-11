import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { type Actor, AuthGuard, CurrentActor } from '../common/auth.guard';
import { PermissionGuard } from '../common/permission.guard';
import { Permission, RequirePermissions } from '../common/permissions';
import {
  CreateFeeRuleDto,
  ListFeeRulesQueryDto,
  UpdateFeeRuleDto,
} from './dtos/fee-rule.dto';
import {
  type FeeRulePatchResponse,
  type FeeRuleResponse,
  FeeRulesService,
  type PaginatedFeeRulesResponse,
} from './fee-rules.service';

@Controller('fee-rules')
@UseGuards(AuthGuard, PermissionGuard)
export class FeeRulesController {
  constructor(private readonly feeRulesService: FeeRulesService) {}

  @Post()
  @RequirePermissions(Permission.PAYMENT_FEE_RULE_MANAGE)
  async create(
    @CurrentActor() actor: Actor,
    @Body() dto: CreateFeeRuleDto,
  ): Promise<FeeRuleResponse> {
    return this.feeRulesService.create(actor, dto);
  }

  @Get()
  @RequirePermissions(Permission.PAYMENT_FEE_RULE_READ)
  async list(
    @CurrentActor() actor: Actor,
    @Query() query: ListFeeRulesQueryDto,
  ): Promise<PaginatedFeeRulesResponse> {
    return this.feeRulesService.list(actor, query);
  }

  @Patch(':id')
  @RequirePermissions(Permission.PAYMENT_FEE_RULE_MANAGE)
  async update(
    @CurrentActor() actor: Actor,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateFeeRuleDto,
  ): Promise<FeeRulePatchResponse> {
    return this.feeRulesService.update(actor, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions(Permission.PAYMENT_FEE_RULE_MANAGE)
  async remove(
    @CurrentActor() actor: Actor,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<void> {
    await this.feeRulesService.deactivate(actor, id);
  }
}
