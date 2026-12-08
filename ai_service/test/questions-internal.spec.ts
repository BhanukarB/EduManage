import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { QuestionsInternalController } from '../src/modules/questions/questions-internal.controller';
import type { QuestionsRepository } from '../src/modules/questions/questions.repository';
import type { Actor } from '../src/modules/common/context';

describe('QuestionsInternalController', () => {
  const questionId = '11111111-1111-4111-8111-111111111111';
  const orgId = '22222222-2222-4222-8222-222222222222';

  it('rejects non-internal network requests when x-internal-token is absent', async () => {
    const repo = {
      bulkResolveForAssessment: jest.fn(),
    } as unknown as QuestionsRepository;
    const controller = new QuestionsInternalController(repo);
    const actor: Actor = {
      userId: '33333333-3333-4333-8333-333333333333',
      organisationId: orgId,
      branchId: null,
      role: 'teacher',
      permissions: ['ai_read', 'create_assessment'],
    };
    const req = {
      headers: {},
      socket: { remoteAddress: '203.0.113.5' },
    } as unknown as Request;

    await expect(
      controller.bulkResolve(actor, req, { questionIds: [questionId] }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects actors without assessment creation or review permissions (P1-22)', async () => {
    const repo = {
      bulkResolveForAssessment: jest.fn(),
    } as unknown as QuestionsRepository;
    const controller = new QuestionsInternalController(repo);
    const studentLikeActor: Actor = {
      userId: '33333333-3333-4333-8333-333333333333',
      organisationId: orgId,
      branchId: null,
      role: 'student',
      permissions: ['ai_read'],
    };
    const req = {
      headers: {},
      socket: { remoteAddress: '127.0.0.1' },
    } as unknown as Request;

    await expect(
      controller.bulkResolve(studentLikeActor, req, {
        questionIds: [questionId],
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('resolves verified questions for authorized teacher on loopback', async () => {
    const expected = [
      {
        id: questionId,
        question: 'What is 2+2?',
        questionType: 'mcq',
        options: ['3', '4'],
        answer: '4',
        correctOptions: ['4'],
        explanation: '2+2=4',
        updatedAt: '2026-12-08T10:00:00.000Z',
        verificationStatus: 1,
      },
    ];
    const repo = {
      bulkResolveForAssessment: jest.fn().mockResolvedValue(expected),
    } as unknown as QuestionsRepository;
    const controller = new QuestionsInternalController(repo);
    const actor: Actor = {
      userId: '33333333-3333-4333-8333-333333333333',
      organisationId: orgId,
      branchId: null,
      role: 'teacher',
      permissions: ['ai_read', 'create_assessment'],
    };
    const req = {
      headers: {},
      socket: { remoteAddress: '127.0.0.1' },
    } as unknown as Request;

    const result = await controller.bulkResolve(actor, req, {
      questionIds: [questionId],
    });
    expect(result).toEqual({ questions: expected });
  });
});
