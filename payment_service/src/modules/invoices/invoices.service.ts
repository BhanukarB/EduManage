import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type Actor,
  assertBranchAccess,
  isStaffActor,
  resolveAllowedStudentIds,
} from '../common/auth.guard';
import { config } from '../common/config';
import { newUuidV7, todayInTimezone } from '../common/id';
import { RbacRepository } from '../common/rbac.repository';
import { CreateInvoiceDto, ListInvoicesQueryDto } from './dtos/invoice.dto';
import {
  computeInvoiceMetrics,
  type DerivedInvoiceStatus,
  formatDateOnly,
} from './invoice-calculations';
import { InvoicesRepository } from './invoices.repository';

export interface InvoiceListSummary {
  invoice_count: number;
  paid_count: number;
  unpaid_count: number;
  overdue_count: number;
  billed_amount: number;
  net_paid: number;
  outstanding_amount: number;
}

export interface InvoiceListItem {
  id: string;
  student_id: string;
  student_name: string;
  fee_rule_id: string | null;
  billing_month: string | null;
  description: string;
  amount: number;
  net_paid: number;
  outstanding_amount: number;
  due_date: string;
  status: DerivedInvoiceStatus;
  is_overdue: boolean;
}

export interface PaginatedInvoicesResponse {
  billing_month: string | null;
  summary: InvoiceListSummary;
  items: InvoiceListItem[];
  page: number;
  limit: number;
  total: number;
}

export interface CreateInvoiceResponse {
  id: string;
  student_id: string;
  description: string;
  amount: number;
  net_paid: number;
  outstanding_amount: number;
  due_date: string;
  status: DerivedInvoiceStatus;
  is_overdue: boolean;
}

export interface InvoiceDetailPayment {
  id: string;
  amount: number;
  method: number;
  status: 'PENDING' | 'AUTHORIZED' | 'SUCCESS' | 'FAILED' | 'CANCELLED';
  paid_at: string | null;
  refunded_amount: number;
  recorded_by?: string | null;
  gateway_payment_id?: string | null;
}

export interface InvoiceDetailResponse {
  id: string;
  student_id: string;
  description: string;
  billing_month: string | null;
  amount: number;
  net_paid: number;
  outstanding_amount: number;
  due_date: string;
  status: DerivedInvoiceStatus;
  is_overdue: boolean;
  voided_at: string | null;
  payments: InvoiceDetailPayment[];
}

export interface VoidInvoiceResponse {
  id: string;
  status: 'VOID';
  voided_at: string;
}

const PAYMENT_STATUS_LABELS: Record<number, InvoiceDetailPayment['status']> = {
  1: 'PENDING',
  2: 'AUTHORIZED',
  3: 'SUCCESS',
  4: 'FAILED',
  5: 'CANCELLED',
};

@Injectable()
export class InvoicesService {
  constructor(
    private readonly invoicesRepo: InvoicesRepository,
    private readonly rbac: RbacRepository,
  ) {}

  async create(
    actor: Actor,
    dto: CreateInvoiceDto,
  ): Promise<CreateInvoiceResponse> {
    assertBranchAccess(actor, dto.branch_id);

    const [branchOk, sessionOk, studentOk] = await Promise.all([
      this.rbac.branchBelongsToOrg(dto.branch_id, actor.organisationId),
      this.rbac.sessionBelongsToOrg(
        dto.academic_session_id,
        actor.organisationId,
      ),
      this.rbac.isStudentInScope(
        dto.student_id,
        actor.organisationId,
        dto.branch_id,
        dto.academic_session_id,
      ),
    ]);

    if (!branchOk) {
      throw new BadRequestException('Invalid branch_id for organisation');
    }
    if (!sessionOk) {
      throw new BadRequestException(
        'Invalid academic_session_id for organisation',
      );
    }
    if (!studentOk) {
      throw new BadRequestException(
        'Student is not actively enrolled in the specified branch and session',
      );
    }

    const row = await this.invoicesRepo.create({
      id: newUuidV7(),
      organisationId: actor.organisationId,
      branchId: dto.branch_id,
      academicSessionId: dto.academic_session_id,
      studentId: dto.student_id,
      description: dto.description,
      amount: dto.amount,
      dueDate: dto.due_date,
    });

    const today = todayInTimezone(config.PAYMENT_TIMEZONE);
    const metrics = computeInvoiceMetrics({
      amount: row.amount,
      capturedAmount: 0,
      refundedAmount: 0,
      dueDate: row.due_date,
      voidedAt: row.voided_at,
      todayDate: today,
    });

    return {
      id: row.id,
      student_id: row.student_id,
      description: row.description,
      amount: metrics.amount,
      net_paid: metrics.net_paid,
      outstanding_amount: metrics.outstanding_amount,
      due_date: formatDateOnly(row.due_date),
      status: metrics.status,
      is_overdue: metrics.is_overdue,
    };
  }

  async list(
    actor: Actor,
    query: ListInvoicesQueryDto,
  ): Promise<PaginatedInvoicesResponse> {
    if (query.latest && !query.fee_rule_id) {
      throw new BadRequestException('latest=true requires fee_rule_id');
    }
    if (query.latest && query.billing_month) {
      throw new BadRequestException(
        'latest=true cannot be combined with billing_month',
      );
    }
    if (query.branch_id) {
      assertBranchAccess(actor, query.branch_id);
    }

    const allowedStudentIds = await resolveAllowedStudentIds(
      actor,
      this.rbac,
      query.student_id,
    );

    const page = query.page ?? 1;
    const limit = query.limit ?? 25;
    const effectiveBranchId = query.branch_id ?? actor.branchId ?? undefined;
    const today = todayInTimezone(config.PAYMENT_TIMEZONE);

    let resolvedBillingMonth: string | null = query.billing_month ?? null;
    if (query.latest && query.fee_rule_id) {
      const latestRaw = await this.invoicesRepo.findLatestBillingMonth({
        organisationId: actor.organisationId,
        branchId: effectiveBranchId,
        academicSessionId: query.academic_session_id,
        feeRuleId: query.fee_rule_id,
      });
      if (!latestRaw) {
        return {
          billing_month: null,
          summary: {
            invoice_count: 0,
            paid_count: 0,
            unpaid_count: 0,
            overdue_count: 0,
            billed_amount: 0,
            net_paid: 0,
            outstanding_amount: 0,
          },
          items: [],
          page,
          limit,
          total: 0,
        };
      }
      resolvedBillingMonth = formatDateOnly(latestRaw);
    }

    const {
      items: rows,
      total,
      summary,
    } = await this.invoicesRepo.listPagedWithSummary({
      organisationId: actor.organisationId,
      branchId: effectiveBranchId,
      academicSessionId: query.academic_session_id,
      classId: query.class_id,
      batchId: query.batch_id,
      feeRuleId: query.fee_rule_id,
      studentId: query.student_id,
      allowedStudentIds,
      billingMonth: resolvedBillingMonth ?? undefined,
      status: query.status,
      todayDate: today,
      page,
      limit,
    });

    const studentNames = await this.rbac.getStudentNames(
      Array.from(new Set(rows.map((entry) => entry.student_id))),
    );

    const items: InvoiceListItem[] = rows.map((row) => {
      const metrics = computeInvoiceMetrics({
        amount: row.amount,
        capturedAmount: row.captured_amount,
        refundedAmount: row.refunded_amount,
        dueDate: row.due_date,
        voidedAt: row.voided_at,
        todayDate: today,
      });

      return {
        id: row.id,
        student_id: row.student_id,
        student_name: studentNames.get(row.student_id) ?? 'Student',
        fee_rule_id: row.fee_rule_id,
        billing_month: row.billing_month
          ? formatDateOnly(row.billing_month)
          : null,
        description: row.description,
        amount: metrics.amount,
        net_paid: metrics.net_paid,
        outstanding_amount: metrics.outstanding_amount,
        due_date: formatDateOnly(row.due_date),
        status: metrics.status,
        is_overdue: metrics.is_overdue,
      };
    });

    return {
      billing_month: resolvedBillingMonth,
      summary: {
        invoice_count: Number(summary.invoice_count),
        paid_count: Number(summary.paid_count),
        unpaid_count: Number(summary.unpaid_count),
        overdue_count: Number(summary.overdue_count),
        billed_amount: Number(summary.billed_amount),
        net_paid: Number(summary.net_paid),
        outstanding_amount: Number(summary.outstanding_amount),
      },
      items,
      page,
      limit,
      total,
    };
  }

  async getById(actor: Actor, id: string): Promise<InvoiceDetailResponse> {
    const invoice = await this.invoicesRepo.findByIdWithTotals(
      id,
      actor.organisationId,
    );
    if (!invoice) {
      throw new NotFoundException(`Invoice ${id} not found`);
    }

    const isStaff = isStaffActor(actor);
    if (isStaff) {
      assertBranchAccess(actor, invoice.branch_id);
    } else {
      const allowed = await resolveAllowedStudentIds(actor, this.rbac);
      if (!allowed || !allowed.includes(invoice.student_id)) {
        throw new ForbiddenException('You cannot access this invoice');
      }
    }

    const today = todayInTimezone(config.PAYMENT_TIMEZONE);
    const metrics = computeInvoiceMetrics({
      amount: invoice.amount,
      capturedAmount: invoice.captured_amount,
      refundedAmount: invoice.refunded_amount,
      dueDate: invoice.due_date,
      voidedAt: invoice.voided_at,
      todayDate: today,
    });

    const paymentRows = await this.invoicesRepo.findInvoicePayments(invoice.id);
    const payments: InvoiceDetailPayment[] = paymentRows.map((p) => {
      const base: InvoiceDetailPayment = {
        id: p.id,
        amount: Number(p.amount),
        method: p.method,
        status: PAYMENT_STATUS_LABELS[p.status] ?? 'PENDING',
        paid_at: p.paid_at ? p.paid_at.toISOString() : null,
        refunded_amount: Number(p.refunded_amount),
      };
      if (isStaff) {
        base.recorded_by = p.recorded_by;
        base.gateway_payment_id = p.gateway_payment_id;
      }
      return base;
    });

    return {
      id: invoice.id,
      student_id: invoice.student_id,
      description: invoice.description,
      billing_month: invoice.billing_month
        ? formatDateOnly(invoice.billing_month)
        : null,
      amount: metrics.amount,
      net_paid: metrics.net_paid,
      outstanding_amount: metrics.outstanding_amount,
      due_date: formatDateOnly(invoice.due_date),
      status: metrics.status,
      is_overdue: metrics.is_overdue,
      voided_at: invoice.voided_at ? invoice.voided_at.toISOString() : null,
      payments,
    };
  }

  async voidInvoice(actor: Actor, id: string): Promise<VoidInvoiceResponse> {
    const result = await this.invoicesRepo.voidInvoice(
      id,
      actor.organisationId,
      actor.branchId,
    );
    if (result.outcome === 'not_found') {
      throw new NotFoundException(`Invoice ${id} not found`);
    }
    if (result.outcome === 'forbidden') {
      throw new ForbiddenException('Branch is outside your active scope');
    }
    if (result.outcome === 'conflict') {
      throw new ConflictException(result.reason);
    }

    return {
      id,
      status: 'VOID',
      voided_at: result.voidedAt.toISOString(),
    };
  }
}
