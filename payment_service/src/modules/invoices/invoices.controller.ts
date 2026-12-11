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
import { type Actor, AuthGuard, CurrentActor } from '../common/auth.guard';
import { requireIdempotencyKeyHeader } from '../common/id';
import { PermissionGuard } from '../common/permission.guard';
import { Permission, RequirePermissions } from '../common/permissions';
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
@UseGuards(AuthGuard, PermissionGuard)
export class InvoicesController {
  constructor(
    private readonly invoicesService: InvoicesService,
    private readonly remindersService: RemindersService,
  ) {}

  @Post()
  @RequirePermissions(Permission.PAYMENT_INVOICE_CREATE)
  async create(
    @CurrentActor() actor: Actor,
    @Body() dto: CreateInvoiceDto,
  ): Promise<CreateInvoiceResponse> {
    return this.invoicesService.create(actor, dto);
  }

  @Get()
  @RequirePermissions(Permission.PAYMENT_INVOICE_READ)
  async list(
    @CurrentActor() actor: Actor,
    @Query() query: ListInvoicesQueryDto,
  ): Promise<PaginatedInvoicesResponse> {
    return this.invoicesService.list(actor, query);
  }

  @Get(':id')
  @RequirePermissions(Permission.PAYMENT_INVOICE_READ)
  async findOne(
    @CurrentActor() actor: Actor,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<InvoiceDetailResponse> {
    return this.invoicesService.getById(actor, id);
  }

  @Post(':id/void')
  @HttpCode(200)
  @RequirePermissions(Permission.PAYMENT_INVOICE_VOID)
  async voidInvoice(
    @CurrentActor() actor: Actor,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<VoidInvoiceResponse> {
    return this.invoicesService.voidInvoice(actor, id);
  }

  @Post(':id/reminders')
  @HttpCode(202)
  @RequirePermissions(Permission.PAYMENT_REMINDER_SEND)
  async sendReminder(
    @CurrentActor() actor: Actor,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
  ): Promise<QueueReminderResponse> {
    const idempotencyKey = requireIdempotencyKeyHeader(idempotencyKeyHeader);
    return this.remindersService.queueReminder(actor, id, idempotencyKey);
  }
}
