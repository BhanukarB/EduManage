import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { AssessmentService, type AiBulkResolver } from './assessment.service';
import type { AssessmentRepository } from './assessment.repository';
import type { QuestionBankRepository } from './question-bank.repository';
import { gradeDeterministicAnswer } from './assessment-attempt.repository';
import type { NotificationsService } from '../notifications/notifications.service';
import {
  AssessmentQuestionTypeCode,
  type AssessmentActor,
  type ResolvedAiQuestion,
} from './assessment.constants';
import type {
  StudentAssessmentDetailDto,
  TeacherAssessmentDetailDto,
} from './dtos/assessment.dto';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const BRANCH_ID = '22222222-2222-4222-8222-222222222222';
const CLASS_ID = '33333333-3333-4333-8333-333333333333';
const SUBJECT_ID = '44444444-4444-4444-8444-444444444444';
const SESSION_ID = '55555555-5555-4555-8555-555555555555';
const SECTION_ID = '66666666-6666-4666-8666-666666666666';
const Q1_ID = '77777777-7777-4777-8777-777777777771';
const Q2_ID = '77777777-7777-4777-8777-777777777772';
const TEACHER_ACTOR: AssessmentActor = {
  uid: '88888888-8888-4888-8888-888888888888',
  orgId: ORG_ID,
  branchId: BRANCH_ID,
  role: 'teacher',
};
const STUDENT_ACTOR: AssessmentActor = {
  uid: '99999999-9999-4999-8999-999999999999',
  orgId: ORG_ID,
  branchId: BRANCH_ID,
  role: 'student',
};

function makeResolvedQuestions(): ResolvedAiQuestion[] {
  return [
    {
      id: Q1_ID,
      question: 'What is sin(90 deg)?',
      questionType: 'mcq',
      options: ['0', '1', '-1', '0.5'],
      answer: '1',
      correctOptions: ['1'],
      explanation: 'sin(90 deg) equals 1.',
      updatedAt: '2026-12-08T10:00:00.000Z',
      verificationStatus: 1,
    },
    {
      id: Q2_ID,
      question: 'Is cos(0 deg) equal to 1?',
      questionType: 'true-false',
      options: null,
      answer: 'true',
      correctOptions: [],
      explanation: 'cos(0 deg) = 1.',
      updatedAt: '2026-12-08T10:00:00.000Z',
      verificationStatus: 1,
    },
  ];
}

describe('AssessmentService (Phase 1)', () => {
  it('normalizes AI questions into immutable snapshots with stable option IDs and sends post-commit notifications', async () => {
    let capturedSnapshots: unknown[] = [];
    let notifiedPayload: Record<string, unknown> | null = null;

    const mockRepo = {
      validateBranchClassSubject: async () => undefined,
      resolveSessionId: async () => SESSION_ID,
      validateTargetsForActor: async () => undefined,
      findAllowedAiDocumentIds: async () => ['doc-1'],
      createAssessment: async (params: { snapshots: unknown[] }): Promise<TeacherAssessmentDetailDto> => {
        capturedSnapshots = params.snapshots;
        return {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          internalId: 'PRC-20261208-AAAAAA',
          assessmentName: 'Trigonometry Practice',
          description: null,
          deliveryMode: 'practice',
          status: 'published',
          answerReleaseMode: 'hidden',
          answersReleased: false,
          branchId: BRANCH_ID,
          classId: CLASS_ID,
          subjectId: SUBJECT_ID,
          academicSessionId: SESSION_ID,
          questionCount: 2,
          totalMarks: null,
          passingMarks: null,
          durationMinutes: null,
          startTime: null,
          endTime: null,
          maxAttempts: 1,
          targets: [
            {
              id: 't-1',
              groupType: 'sections',
              groupId: SECTION_ID,
              groupName: 'A',
              status: 'active',
              assignedAt: '2026-12-08T10:05:00.000Z',
            },
          ],
          createdBy: TEACHER_ACTOR.uid,
          createdByName: 'Ada Lovelace',
          publishedAt: '2026-12-08T10:05:00.000Z',
          resultsReleasedAt: null,
          createdAt: '2026-12-08T10:05:00.000Z',
          updatedAt: '2026-12-08T10:05:00.000Z',
          questions: [],
        };
      },
      findEligibleStudentUserIds: async () => [STUDENT_ACTOR.uid],
    } as unknown as AssessmentRepository;

    const mockResolver: AiBulkResolver = {
      resolveQuestions: async () => makeResolvedQuestions(),
    };

    const mockNotifications = {
      triggerInAppEvent: async (input: Record<string, unknown>) => {
        notifiedPayload = input;
        return [];
      },
    } as unknown as NotificationsService;

    const service = new AssessmentService(mockRepo, mockNotifications, mockResolver);
    const result = await service.createAssessment(
      TEACHER_ACTOR,
      {
        assessmentName: 'Trigonometry Practice',
        branchId: BRANCH_ID,
        classId: CLASS_ID,
        subjectId: SUBJECT_ID,
        answerReleaseMode: 'hidden',
        questions: [
          { sourceType: 'ai', questionId: Q1_ID, sourceUpdatedAt: '2026-12-08T10:00:00.000Z' },
          { sourceType: 'ai', questionId: Q2_ID, sourceUpdatedAt: '2026-12-08T10:00:00.000Z' },
        ],
        targets: [{ sectionId: SECTION_ID }],
        publish: true,
      },
      { authorization: 'Bearer tok' },
    );

    assert.equal(result.status, 'published');
    assert.equal(capturedSnapshots.length, 2);
    const first = capturedSnapshots[0] as {
      optionsSnapshot: Array<{ id: string; text: string }>;
      correctAnswerSnapshot: { correctOptionIds: string[]; answerText: string };
      sequenceNumber: number;
    };
    assert.equal(first.sequenceNumber, 1);
    assert.deepEqual(first.optionsSnapshot, [
      { id: 'opt_1', text: '0' },
      { id: 'opt_2', text: '1' },
      { id: 'opt_3', text: '-1' },
      { id: 'opt_4', text: '0.5' },
    ]);
    assert.deepEqual(first.correctAnswerSnapshot.correctOptionIds, ['opt_2']);
    assert.ok(notifiedPayload);
    assert.deepEqual((notifiedPayload as { recipientUserIds: string[] }).recipientUserIds, [
      STUDENT_ACTOR.uid,
    ]);
    assert.equal(
      (notifiedPayload as { idempotencyKey: string }).idempotencyKey,
      'assessment-publish:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    );
  });

  it('rejects stale AI questions when sourceUpdatedAt changed after selection (P1-08/P1-12)', async () => {
    const mockRepo = {
      validateBranchClassSubject: async () => undefined,
      resolveSessionId: async () => SESSION_ID,
      validateTargetsForActor: async () => undefined,
      findAllowedAiDocumentIds: async () => ['doc-1'],
    } as unknown as AssessmentRepository;

    const mockResolver: AiBulkResolver = {
      resolveQuestions: async () => [makeResolvedQuestions()[0]],
    };

    const service = new AssessmentService(mockRepo, undefined, mockResolver);
    await assert.rejects(
      () =>
        service.createAssessment(
          TEACHER_ACTOR,
          {
            assessmentName: 'Stale Check',
            branchId: BRANCH_ID,
            classId: CLASS_ID,
            subjectId: SUBJECT_ID,
            questions: [
              { sourceType: 'ai', questionId: Q1_ID, sourceUpdatedAt: '2026-12-07T10:00:00.000Z' },
            ],
          },
          {},
        ),
      (err: unknown) => err instanceof ConflictException,
    );
  });

  it('rejects unverified AI questions and duplicate selections (P1-08)', async () => {
    const mockRepo = {
      validateBranchClassSubject: async () => undefined,
      resolveSessionId: async () => SESSION_ID,
      findAllowedAiDocumentIds: async () => ['doc-1'],
    } as unknown as AssessmentRepository;

    const mockResolver: AiBulkResolver = {
      resolveQuestions: async () => [
        { ...makeResolvedQuestions()[0], verificationStatus: 0 },
      ],
    };

    const service = new AssessmentService(mockRepo, undefined, mockResolver);
    await assert.rejects(
      () =>
        service.createAssessment(
          TEACHER_ACTOR,
          {
            assessmentName: 'Unverified Check',
            branchId: BRANCH_ID,
            classId: CLASS_ID,
            subjectId: SUBJECT_ID,
            questions: [{ sourceType: 'ai', questionId: Q1_ID }],
          },
          {},
        ),
      (err: unknown) => err instanceof BadRequestException,
    );

    await assert.rejects(
      () =>
        service.createAssessment(
          TEACHER_ACTOR,
          {
            assessmentName: 'Duplicate Check',
            branchId: BRANCH_ID,
            classId: CLASS_ID,
            subjectId: SUBJECT_ID,
            questions: [
              { sourceType: 'ai', questionId: Q1_ID },
              { sourceType: 'ai', questionId: Q1_ID },
            ],
          },
          {},
        ),
      (err: unknown) => err instanceof BadRequestException,
    );
  });

  it('keeps publication committed even if notification delivery fails (P1-14)', async () => {
    const mockRepo = {
      validateBranchClassSubject: async () => undefined,
      resolveSessionId: async () => SESSION_ID,
      validateTargetsForActor: async () => undefined,
      findAllowedAiDocumentIds: async () => [],
      createAssessment: async (): Promise<TeacherAssessmentDetailDto> => ({
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        internalId: 'PRC-20261208-BBBBBB',
        assessmentName: 'Resilient Publish',
        description: null,
        deliveryMode: 'practice',
        status: 'published',
        answerReleaseMode: 'hidden',
        answersReleased: false,
        branchId: BRANCH_ID,
        classId: CLASS_ID,
        subjectId: SUBJECT_ID,
        academicSessionId: SESSION_ID,
        questionCount: 1,
        totalMarks: null,
        passingMarks: null,
        durationMinutes: null,
        startTime: null,
        endTime: null,
        maxAttempts: 1,
        targets: [],
        createdBy: TEACHER_ACTOR.uid,
        createdByName: 'Ada Lovelace',
        publishedAt: '2026-12-08T10:05:00.000Z',
        resultsReleasedAt: null,
        createdAt: '2026-12-08T10:05:00.000Z',
        updatedAt: '2026-12-08T10:05:00.000Z',
        questions: [],
      }),
      findEligibleStudentUserIds: async () => [STUDENT_ACTOR.uid],
    } as unknown as AssessmentRepository;

    const mockResolver: AiBulkResolver = {
      resolveQuestions: async () => [makeResolvedQuestions()[0]],
    };

    const failingNotifications = {
      triggerInAppEvent: async () => {
        throw new Error('FCM down');
      },
    } as unknown as NotificationsService;

    const service = new AssessmentService(mockRepo, failingNotifications, mockResolver);
    const result = await service.createAssessment(
      TEACHER_ACTOR,
      {
        assessmentName: 'Resilient Publish',
        branchId: BRANCH_ID,
        classId: CLASS_ID,
        subjectId: SUBJECT_ID,
        questions: [{ sourceType: 'ai', questionId: Q1_ID }],
        targets: [{ sectionId: SECTION_ID }],
        publish: true,
      },
      {},
    );
    assert.equal(result.status, 'published');
  });

  it('rejects edits to published assessments and blocks unauthorized student access (P1-07/P1-10)', async () => {
    const mockRepo = {
      findDraftHeaderForUpdate: async () => ({
        id: 'assm-1',
        branchId: BRANCH_ID,
        classId: CLASS_ID,
        subjectId: SUBJECT_ID,
        academicSessionId: SESSION_ID,
        status: 'published',
        answerReleaseMode: 'hidden',
        questionIds: [Q1_ID],
      }),
      findStudentAssessmentById: async (): Promise<StudentAssessmentDetailDto> => {
        throw new NotFoundException('Practice set not found');
      },
      validateTargetsForActor: async () => {
        throw new ForbiddenException('Not assigned');
      },
    } as unknown as AssessmentRepository;

    const service = new AssessmentService(mockRepo);
    await assert.rejects(
      () => service.updateDraft(TEACHER_ACTOR, 'assm-1', { assessmentName: 'Edited' }, {}),
      (err: unknown) => err instanceof ConflictException,
    );
    await assert.rejects(
      () => service.getStudentAssessment(STUDENT_ACTOR, 'assm-1'),
      (err: unknown) => err instanceof NotFoundException,
    );
  });
});

describe('AssessmentService & Deterministic Grading (Phase 2-3)', () => {
  it('computes server-side totalMarks for mixed AI + bank test and rejects immediate release or missing duration', async () => {
    let savedTotalMarks: number | null = null;
    const mockRepo = {
      validateBranchClassSubject: async () => undefined,
      resolveSessionId: async () => SESSION_ID,
      findAllowedAiDocumentIds: async () => [],
      createAssessment: async (params: { totalMarks: number | null }): Promise<TeacherAssessmentDetailDto> => {
        savedTotalMarks = params.totalMarks;
        return {
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          internalId: 'TST-20261208-CCCCCC',
          assessmentName: 'Unit Test 1',
          description: null,
          deliveryMode: 'test',
          status: 'draft',
          answerReleaseMode: 'hidden',
          answersReleased: false,
          branchId: BRANCH_ID,
          classId: CLASS_ID,
          subjectId: SUBJECT_ID,
          academicSessionId: SESSION_ID,
          questionCount: 2,
          totalMarks: params.totalMarks,
          passingMarks: 3,
          durationMinutes: 30,
          startTime: null,
          endTime: null,
          maxAttempts: 1,
          targets: [],
          createdBy: TEACHER_ACTOR.uid,
          createdByName: 'Ada Lovelace',
          publishedAt: null,
          resultsReleasedAt: null,
          createdAt: '2026-12-08T10:05:00.000Z',
          updatedAt: '2026-12-08T10:05:00.000Z',
          questions: [],
        };
      },
    } as unknown as AssessmentRepository;

    const mockResolver: AiBulkResolver = {
      resolveQuestions: async () => [makeResolvedQuestions()[0]],
    };

    const BANK_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const mockBankRepo = {
      findActiveByIds: async () => [
        {
          id: BANK_ID,
          orgId: ORG_ID,
          branchId: BRANCH_ID,
          classId: CLASS_ID,
          subjectId: SUBJECT_ID,
          questionText: 'Solve 2x = 10',
          questionType: 'numerical',
          difficultyLevel: 1,
          defaultMarks: 3,
          options: null,
          correctOptions: [],
          correctAnswer: '5',
          explanation: 'x = 5',
          createdBy: TEACHER_ACTOR.uid,
          createdAt: '2026-12-08T09:00:00.000Z',
          updatedAt: '2026-12-08T09:00:00.000Z',
        },
      ],
    } as unknown as QuestionBankRepository;

    const service = new AssessmentService(mockRepo, undefined, mockResolver, mockBankRepo);

    // Rejects timed test without durationMinutes
    await assert.rejects(
      () =>
        service.createAssessment(
          TEACHER_ACTOR,
          {
            assessmentName: 'Bad Test',
            deliveryMode: 'test',
            branchId: BRANCH_ID,
            classId: CLASS_ID,
            subjectId: SUBJECT_ID,
            questions: [{ sourceType: 'ai', questionId: Q1_ID, marks: 2 }],
          },
          {},
        ),
      (err: unknown) => err instanceof BadRequestException,
    );

    // Rejects immediate answer release on timed test
    await assert.rejects(
      () =>
        service.createAssessment(
          TEACHER_ACTOR,
          {
            assessmentName: 'Immediate Test',
            deliveryMode: 'test',
            durationMinutes: 30,
            answerReleaseMode: 'immediate',
            branchId: BRANCH_ID,
            classId: CLASS_ID,
            subjectId: SUBJECT_ID,
            questions: [{ sourceType: 'ai', questionId: Q1_ID, marks: 2 }],
          },
          {},
        ),
      (err: unknown) => err instanceof BadRequestException,
    );

    const created = await service.createAssessment(
      TEACHER_ACTOR,
      {
        assessmentName: 'Unit Test 1',
        deliveryMode: 'test',
        durationMinutes: 30,
        passingMarks: 3,
        branchId: BRANCH_ID,
        classId: CLASS_ID,
        subjectId: SUBJECT_ID,
        questions: [
          { sourceType: 'ai', questionId: Q1_ID, marks: 2 },
          { sourceType: 'bank', questionId: BANK_ID, marks: 3 },
        ],
      },
      {},
    );
    assert.equal(savedTotalMarks, 5);
    assert.equal(created.totalMarks, 5);
  });

  it('grades MCQ, multiple-select, true-false, numerical, unanswered, and manual questions deterministically', () => {
    assert.deepEqual(
      gradeDeterministicAnswer({
        questionType: AssessmentQuestionTypeCode.MCQ,
        correctAnswerSnapshot: { correctOptionIds: ['opt_2'], answerText: '1' },
        marks: 2,
        selectedOptions: ['opt_2'],
        answerText: null,
      }),
      { isCorrect: true, marksAwarded: 2 },
    );

    assert.deepEqual(
      gradeDeterministicAnswer({
        questionType: AssessmentQuestionTypeCode.MULTIPLE_SELECT,
        correctAnswerSnapshot: { correctOptionIds: ['opt_1', 'opt_3'], answerText: 'A, C' },
        marks: 4,
        selectedOptions: ['opt_3', 'opt_1'],
        answerText: null,
      }),
      { isCorrect: true, marksAwarded: 4 },
    );

    assert.deepEqual(
      gradeDeterministicAnswer({
        questionType: AssessmentQuestionTypeCode.TRUE_FALSE,
        correctAnswerSnapshot: { answerText: 'true' },
        marks: 1,
        selectedOptions: null,
        answerText: 'TRUE',
      }),
      { isCorrect: true, marksAwarded: 1 },
    );

    assert.deepEqual(
      gradeDeterministicAnswer({
        questionType: AssessmentQuestionTypeCode.NUMERICAL,
        correctAnswerSnapshot: { answerText: '3.14' },
        marks: 3,
        selectedOptions: null,
        answerText: '3.1400',
      }),
      { isCorrect: true, marksAwarded: 3 },
    );

    // Unanswered receives 0
    assert.deepEqual(
      gradeDeterministicAnswer({
        questionType: AssessmentQuestionTypeCode.SHORT_ANSWER,
        correctAnswerSnapshot: { answerText: 'Sample' },
        marks: 5,
        selectedOptions: null,
        answerText: '   ',
      }),
      { isCorrect: false, marksAwarded: 0 },
    );

    // Answered subjective routes to manual grading
    assert.deepEqual(
      gradeDeterministicAnswer({
        questionType: AssessmentQuestionTypeCode.SHORT_ANSWER,
        correctAnswerSnapshot: { answerText: 'Sample' },
        marks: 5,
        selectedOptions: null,
        answerText: 'Student explanation',
      }),
      { isCorrect: null, marksAwarded: null },
    );
  });
});
