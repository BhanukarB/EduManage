import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { OrganisationsController } from './organisations.controller';
import { OrganisationsService } from './organisations.service';
import { OrganisationsRepository } from './organisations.repository';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { GetBranchByIdAPI, GetClassListByBranchAPI } from '../../utils/routes/organisation.routes';
import { AssessmentService } from '../assessment/assessment.service';
import { AssessmentRepository } from '../assessment/assessment.repository';
import { QuestionBankRepository } from '../assessment/question-bank.repository';
import type { AssessmentActor } from '../assessment/assessment.constants';
import type { AiBulkResolver } from '../assessment/assessment.service';

const ORG_1 = '11111111-1111-4111-8111-111111111111';
const ORG_2 = '22222222-2222-4222-8222-222222222222';
const BRANCH_1 = '33333333-3333-4333-8333-333333333333';
const BRANCH_2 = '44444444-4444-4444-8444-444444444444';
const CLASS_1 = '55555555-5555-4555-8555-555555555555';
const SUBJECT_1 = '66666666-6666-4666-8666-666666666666';
const MAPPING_1 = '77777777-7777-4777-8777-777777777777';

describe('Role and scope regression checks', () => {
  it('Bug 03: Org admin passes orgId when updating a class and cannot edit another org class', async () => {
    const calls: Array<{ orgId: string; id: string }> = [];
    const mockService = {
      updateClass: async (orgId: string, id: string, data: { className?: string }) => {
        calls.push({ orgId, id });
        if (orgId !== ORG_1) {
          throw new NotFoundException('Class not found for this organisation');
        }
        return {
          id,
          orgId,
          className: data.className ?? 'Grade 1',
          classCode: 'G1',
          description: null,
          status: 1,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      },
    } as unknown as OrganisationsService;

    const controller = new OrganisationsController(mockService);

    const updated = await controller.updateClass(
      { user: { uid: 'u1', orgId: ORG_1, roles: ['org_admin'] } },
      CLASS_1,
      { className: 'Grade 1A' },
    );
    assert.equal(updated.className, 'Grade 1A');
    assert.deepEqual(calls, [{ orgId: ORG_1, id: CLASS_1 }]);

    await assert.rejects(
      () =>
        controller.updateClass(
          { user: { uid: 'u2', orgId: ORG_2, roles: ['org_admin'] } },
          CLASS_1,
          { className: 'Hijacked' },
        ),
      (err: unknown) => err instanceof NotFoundException,
    );
  });

  it('Bug 05: Non-super_admin cannot list all organisations; super_admin can', async () => {
    const mockService = {
      findOrganisationList: async () => [
        {
          id: ORG_1,
          name: 'Org 1',
          tagline: null,
          type: 1,
          emailId: 'a@b.c',
          phoneNumber: null,
          logo: null,
          address: null,
          status: 1,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
    } as unknown as OrganisationsService;

    const controller = new OrganisationsController(mockService);

    assert.throws(
      () => controller.findOrganisationList({ user: { uid: 'u1', orgId: ORG_1, roles: ['org_admin'] } }),
      (err: unknown) => err instanceof ForbiddenException,
    );

    const list = await controller.findOrganisationList({ user: { uid: 'sa1', roles: ['super_admin'] } });
    assert.equal(list.length, 1);
    assert.equal(list[0].id, ORG_1);
  });

  it('Bug 10: Controller forwards isBranchManager flag on updateBranchClass', async () => {
    const calls: boolean[] = [];
    const mockService = {
      updateBranchClass: async (
        orgId: string,
        _branchId: string,
        id: string,
        data: { className?: string },
        isBranchManager?: boolean,
      ) => {
        calls.push(Boolean(isBranchManager));
        if (isBranchManager) {
          throw new ForbiddenException('Shared classes can only be edited by an organisation administrator');
        }
        return {
          id,
          orgId,
          className: data.className ?? 'Shared Class',
          classCode: 'SC',
          description: null,
          status: 1,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      },
    } as unknown as OrganisationsService;

    const controller = new OrganisationsController(mockService);

    await assert.rejects(
      () =>
        controller.updateBranchClass(
          { user: { uid: 'bm1', orgId: ORG_1, branchId: BRANCH_1, roles: ['branch_manager'] } },
          BRANCH_1,
          CLASS_1,
          { className: 'Renamed' },
        ),
      (err: unknown) => err instanceof ForbiddenException,
    );

    const ok = await controller.updateBranchClass(
      { user: { uid: 'oa1', orgId: ORG_1, roles: ['org_admin'] } },
      BRANCH_1,
      CLASS_1,
      { className: 'Renamed by Admin' },
    );
    assert.equal(ok.className, 'Renamed by Admin');
    assert.deepEqual(calls, [true, false]);
  });

  it('Bug 11: getBranchSummary requires branch and branch-class read permissions', () => {
    const reflector = new Reflector();
    const guard = new PermissionsGuard(reflector);
    const handler = OrganisationsController.prototype.getBranchSummary;
    const required = reflector.get<string[]>('permissions', handler);

    assert.deepEqual(required, [
      ...GetBranchByIdAPI.permissions,
      ...GetClassListByBranchAPI.permissions,
    ]);

    const makeContext = (permissions: string[]): ExecutionContext =>
      ({
        getHandler: () => handler,
        switchToHttp: () => ({
          getRequest: () => ({ permissions }),
        }),
      }) as unknown as ExecutionContext;

    assert.throws(
      () => guard.canActivate(makeContext([])),
      (err: unknown) => err instanceof ForbiddenException,
    );
    assert.throws(
      () => guard.canActivate(makeContext([...GetBranchByIdAPI.permissions])),
      (err: unknown) => err instanceof ForbiddenException,
    );
    assert.equal(
      guard.canActivate(
        makeContext([...GetBranchByIdAPI.permissions, ...GetClassListByBranchAPI.permissions]),
      ),
      true,
    );
  });

  it('Bug 12: Branch-scoped caller cannot update a class-subject mapping in or to another branch', async () => {
    const calls: Array<string | undefined> = [];
    const mockService = {
      updateClassSubjectMapping: async (
        orgId: string,
        id: string,
        data: { branchId?: string },
        actorBranchId?: string,
      ) => {
        calls.push(actorBranchId);
        return {
          id,
          orgId,
          branchId: data.branchId ?? BRANCH_1,
          classId: CLASS_1,
          subjectId: SUBJECT_1,
          sectionId: null,
          batchId: null,
          classStartTime: '09:00',
          classEndTime: '10:00',
          isActive: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      },
    } as unknown as OrganisationsService;

    const controller = new OrganisationsController(mockService);

    assert.throws(
      () =>
        controller.updateClassSubjectMapping(
          { user: { uid: 'bm1', orgId: ORG_1, branchId: BRANCH_1, roles: ['branch_manager'] } },
          MAPPING_1,
          { branchId: BRANCH_2 },
        ),
      (err: unknown) => err instanceof ForbiddenException,
    );

    await controller.updateClassSubjectMapping(
      { user: { uid: 'bm1', orgId: ORG_1, branchId: BRANCH_1, roles: ['branch_manager'] } },
      MAPPING_1,
      { classStartTime: '10:00' },
    );
    await controller.updateClassSubjectMapping(
      { user: { uid: 'oa1', orgId: ORG_1, roles: ['org_admin'] } },
      MAPPING_1,
      { branchId: BRANCH_2 },
    );

    assert.deepEqual(calls, [BRANCH_1, undefined]);
  });

  it('Bug 07: AssessmentService forwards assessment branchId when resolving bank questions', async () => {
    let capturedBranchId: string | null | undefined;
    const actor: AssessmentActor = {
      uid: 't1',
      orgId: ORG_1,
      branchId: BRANCH_1,
      role: 'teacher',
    };
    const mockRepo = {
      validateBranchClassSubject: async () => undefined,
      resolveSessionId: async () => 'session-1',
    } as unknown as AssessmentRepository;
    const mockResolver: AiBulkResolver = {
      resolveQuestions: async () => [],
    };
    const mockBankRepo = {
      findActiveByIds: async (_orgId: string, _ids: string[], branchId?: string | null) => {
        capturedBranchId = branchId;
        return [];
      },
    } as unknown as QuestionBankRepository;

    const service = new AssessmentService(mockRepo, undefined, mockResolver, mockBankRepo);
    await assert.rejects(
      () =>
        service.createAssessment(
          actor,
          {
            assessmentName: 'Quiz',
            deliveryMode: 'practice',
            branchId: BRANCH_1,
            classId: CLASS_1,
            subjectId: SUBJECT_1,
            questions: [{ sourceType: 'bank', questionId: 'q1' }],
          },
          {},
        ),
    );
    assert.equal(capturedBranchId, BRANCH_1);
  });

  it('Repo method signatures and exports remain intact', () => {
    assert.equal(typeof OrganisationsRepository.prototype.updateClass, 'function');
    assert.equal(typeof OrganisationsRepository.prototype.findClassById, 'function');
    assert.equal(typeof OrganisationsRepository.prototype.updateBranchClass, 'function');
    assert.equal(typeof OrganisationsRepository.prototype.updateClassSubjectMapping, 'function');
  });
});
