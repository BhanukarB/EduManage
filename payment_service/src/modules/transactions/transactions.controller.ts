import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  type Actor,
  CurrentActor,
  PaymentAuthGuard,
  RequireRoles,
} from '../common/auth.guard';
import { requireIdempotencyKeyHeader } from '../common/id';
import {
  ListTransactionsQueryDto,
  RecordManualPaymentDto,
} from './dtos/transaction.dto';
import {
  type ManualPaymentResponse,
  type PaginatedTransactionsResponse,
  type TransactionDetailResponse,
  TransactionsService,
} from './transactions.service';

@Controller('transactions')
@UseGuards(PaymentAuthGuard)
export class TransactionsController {
  constructor(private readonly transactionsService: TransactionsService) {}

  @Post('manual')
  @RequireRoles('super_admin', 'org_admin', 'branch_manager')
  async recordManual(
    @CurrentActor() actor: Actor,
    @Body() dto: RecordManualPaymentDto,
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
  ): Promise<ManualPaymentResponse> {
    const idempotencyKey = requireIdempotencyKeyHeader(idempotencyKeyHeader);
    return this.transactionsService.recordManualPayment(
      actor,
      dto,
      idempotencyKey,
    );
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
    @Query() query: ListTransactionsQueryDto,
  ): Promise<PaginatedTransactionsResponse> {
    return this.transactionsService.list(actor, query);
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
  ): Promise<TransactionDetailResponse> {
    return this.transactionsService.getById(actor, id);
  }

  @Get(':id/receipt')
  @RequireRoles(
    'super_admin',
    'org_admin',
    'branch_manager',
    'student',
    'guardian',
  )
  async getReceipt(
    @CurrentActor() actor: Actor,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Res() res: Response,
  ): Promise<void> {
    const pdf = await this.transactionsService.getReceiptPdf(actor, id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="receipt-${id}.pdf"`,
    );
    res.send(pdf);
  }
}
