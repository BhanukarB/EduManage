import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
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
import { requireIdempotencyKeyHeader } from '../common/id';
import { CreateInvoiceDto, ListInvoicesQueryDto } from './dtos/invoice.dto';
import {
  type CreateInvoiceResponse,
  type InvoiceDetailResponse,
  InvoicesService,
  type PaginatedInvoicesResponse,
  type VoidInvoiceResponse,
} from './invoices.service';
import {
  type QueueReminderResponse,
  RemindersService,
} from './reminders.service';

@Controller('invoices')
@UseGuards(PaymentAuthGuard)
export class InvoicesController {
  constructor(
    private readonly invoicesService: InvoicesService,
    private readonly remindersService: RemindersService,
  ) {}

  @Post()
  @RequireRoles('super_admin', 'org_admin', 'branch_manager')
  async create(
    @CurrentActor() actor: Actor,
    @Body() dto: CreateInvoiceDto,
  ): Promise<CreateInvoiceResponse> {
    return this.invoicesService.create(actor, dto);
  }

  @Get()
  @RequireRoles(
    'super_admin',
    'org_admin',
    'branch_manager',
    'student',
    'guardian',
  )
  async list(
    @CurrentActor() actor: Actor,
    @Query() query: ListInvoicesQueryDto,
  ): Promise<PaginatedInvoicesResponse> {
    return this.invoicesService.list(actor, query);
  }

  @Get(':id')
  @RequireRoles(
    'super_admin',
    'org_admin',
    'branch_manager',
    'student',
    'guardian',
  )
  async findOne(
    @CurrentActor() actor: Actor,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<InvoiceDetailResponse> {
    return this.invoicesService.getById(actor, id);
  }

  @Post(':id/void')
  @HttpCode(200)
  @RequireRoles('super_admin', 'org_admin', 'branch_manager')
  async voidInvoice(
    @CurrentActor() actor: Actor,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<VoidInvoiceResponse> {
    return this.invoicesService.voidInvoice(actor, id);
  }

  @Post(':id/reminders')
  @HttpCode(202)
  @RequireRoles('super_admin', 'org_admin', 'branch_manager')
  async sendReminder(
    @CurrentActor() actor: Actor,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
  ): Promise<QueueReminderResponse> {
    const idempotencyKey = requireIdempotencyKeyHeader(idempotencyKeyHeader);
    return this.remindersService.queueReminder(actor, id, idempotencyKey);
  }
}
