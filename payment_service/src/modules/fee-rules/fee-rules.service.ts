import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { type Actor, assertBranchAccess } from '../common/auth.guard';
import { newUuidV7 } from '../common/id';
import { RbacRepository } from '../common/rbac.repository';
import {
  CreateFeeRuleDto,
  ListFeeRulesQueryDto,
  UpdateFeeRuleDto,
} from './dtos/fee-rule.dto';
import { type FeeRuleRow, FeeRulesRepository } from './fee-rules.repository';

export interface FeeRuleResponse {
  id: string;
  branch_id: string;
  academic_session_id: string;
  class_id: string;
  batch_id: null;
  name: string;
  amount: number;
  due_day: number;
  is_active: boolean;
}

export interface FeeRulePatchResponse {
  id: string;
  name: string;
  amount: number;
  due_day: number;
  is_active: boolean;
}

export interface PaginatedFeeRulesResponse {
  items: FeeRuleResponse[];
  page: number;
  limit: number;
  total: number;
}

@Injectable()
export class FeeRulesService {
  constructor(
    private readonly feeRulesRepo: FeeRulesRepository,
    private readonly rbac: RbacRepository,
  ) {}

  private toResponse(row: FeeRuleRow): FeeRuleResponse {
    return {
      id: row.id,
      branch_id: row.branch_id,
      academic_session_id: row.academic_session_id,
      class_id: row.class_id,
      batch_id: null,
      name: row.name,
      amount: Number(row.amount),
      due_day: row.due_day,
      is_active: row.is_active,
    };
  }

  async create(actor: Actor, dto: CreateFeeRuleDto): Promise<FeeRuleResponse> {
    if (dto.batch_id) {
      throw new BadRequestException(
        'Batch-specific fee rules are not supported yet; omit batch_id',
      );
    }
    assertBranchAccess(actor, dto.branch_id);

    const [branchOk, sessionOk, classOk] = await Promise.all([
      this.rbac.branchBelongsToOrg(dto.branch_id, actor.organisationId),
      this.rbac.sessionBelongsToOrg(
        dto.academic_session_id,
        actor.organisationId,
      ),
      this.rbac.classBelongsToOrg(dto.class_id, actor.organisationId),
    ]);

    if (!branchOk) {
      throw new BadRequestException('Invalid branch_id for organisation');
    }
    if (!sessionOk) {
      throw new BadRequestException(
        'Invalid academic_session_id for organisation',
      );
    }
    if (!classOk) {
      throw new BadRequestException('Invalid class_id for organisation');
    }

    const duplicate = await this.feeRulesRepo.findActiveDuplicate(
      actor.organisationId,
      dto.branch_id,
      dto.academic_session_id,
      dto.class_id,
      dto.name,
    );
    if (duplicate) {
      throw new ConflictException(
        'An active fee rule with this name already exists for this scope',
      );
    }

    const created = await this.feeRulesRepo.create({
      id: newUuidV7(),
      organisationId: actor.organisationId,
      branchId: dto.branch_id,
      academicSessionId: dto.academic_session_id,
      classId: dto.class_id,
      name: dto.name,
      amount: dto.amount,
      dueDay: dto.due_day,
    });

    return this.toResponse(created);
  }

  async list(
    actor: Actor,
    query: ListFeeRulesQueryDto,
  ): Promise<PaginatedFeeRulesResponse> {
    if (query.batch_id) {
      throw new BadRequestException(
        'Batch-specific fee rules are not supported yet',
      );
    }
    if (query.branch_id) {
      assertBranchAccess(actor, query.branch_id);
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 25;
    const effectiveBranchId = query.branch_id ?? actor.branchId ?? undefined;

    const { items, total } = await this.feeRulesRepo.list({
      organisationId: actor.organisationId,
      branchId: effectiveBranchId,
      academicSessionId: query.academic_session_id,
      classId: query.class_id,
      isActive: query.is_active ?? true,
      page,
      limit,
    });

    return {
      items: items.map((row) => this.toResponse(row)),
      page,
      limit,
      total,
    };
  }

  async update(
    actor: Actor,
    id: string,
    dto: UpdateFeeRuleDto,
  ): Promise<FeeRulePatchResponse> {
    if (
      dto.name === undefined &&
      dto.amount === undefined &&
      dto.due_day === undefined &&
      dto.is_active === undefined
    ) {
      throw new BadRequestException('At least one field must be provided');
    }

    const existing = await this.feeRulesRepo.findById(id, actor.organisationId);
    if (!existing) {
      throw new NotFoundException(`Fee rule ${id} not found`);
    }
    assertBranchAccess(actor, existing.branch_id);

    const nextActive = dto.is_active ?? existing.is_active;
    const nextName = dto.name ?? existing.name;
    if (nextActive) {
      const duplicate = await this.feeRulesRepo.findActiveDuplicate(
        actor.organisationId,
        existing.branch_id,
        existing.academic_session_id,
        existing.class_id,
        nextName,
        existing.id,
      );
      if (duplicate) {
        throw new ConflictException(
          'An active fee rule with this name already exists for this scope',
        );
      }
    }

    const updated = await this.feeRulesRepo.update(id, actor.organisationId, {
      name: dto.name,
      amount: dto.amount,
      dueDay: dto.due_day,
      isActive: dto.is_active,
    });
    if (!updated) {
      throw new NotFoundException(`Fee rule ${id} not found`);
    }

    return {
      id: updated.id,
      name: updated.name,
      amount: Number(updated.amount),
      due_day: updated.due_day,
      is_active: updated.is_active,
    };
  }

  async deactivate(actor: Actor, id: string): Promise<void> {
    const existing = await this.feeRulesRepo.findById(id, actor.organisationId);
    if (!existing) {
      throw new NotFoundException(`Fee rule ${id} not found`);
    }
    assertBranchAccess(actor, existing.branch_id);
    await this.feeRulesRepo.deactivate(id, actor.organisationId);
  }
}
