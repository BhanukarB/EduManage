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
import {
  type Actor,
  CurrentActor,
  PaymentAuthGuard,
  RequireRoles,
} from '../common/auth.guard';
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
@UseGuards(PaymentAuthGuard)
@RequireRoles('super_admin', 'org_admin', 'branch_manager')
export class FeeRulesController {
  constructor(private readonly feeRulesService: FeeRulesService) {}

  @Post()
  async create(
    @CurrentActor() actor: Actor,
    @Body() dto: CreateFeeRuleDto,
  ): Promise<FeeRuleResponse> {
    return this.feeRulesService.create(actor, dto);
  }

  @Get()
  async list(
    @CurrentActor() actor: Actor,
    @Query() query: ListFeeRulesQueryDto,
  ): Promise<PaginatedFeeRulesResponse> {
    return this.feeRulesService.list(actor, query);
  }

  @Patch(':id')
  async update(
    @CurrentActor() actor: Actor,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateFeeRuleDto,
  ): Promise<FeeRulePatchResponse> {
    return this.feeRulesService.update(actor, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentActor() actor: Actor,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<void> {
    await this.feeRulesService.deactivate(actor, id);
  }
}
