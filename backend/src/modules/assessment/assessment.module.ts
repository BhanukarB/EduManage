import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RbacModule } from '../rbac/rbac.module';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { AssessmentAttemptRepository } from './assessment-attempt.repository';
import { AssessmentController } from './assessment.controller';
import { AssessmentRepository } from './assessment.repository';
import { AssessmentService } from './assessment.service';
import { QuestionBankController } from './question-bank.controller';
import { QuestionBankRepository } from './question-bank.repository';
import { StudentAssessmentController } from './student-assessment.controller';
import { StudentAttemptController } from './student-attempt.controller';

@Module({
  imports: [AuthModule, RbacModule],
  controllers: [
    AssessmentController,
    QuestionBankController,
    StudentAssessmentController,
    StudentAttemptController,
  ],
  providers: [
    AssessmentRepository,
    QuestionBankRepository,
    AssessmentAttemptRepository,
    AssessmentService,
    PermissionsGuard,
  ],
  exports: [AssessmentService],
})
export class AssessmentModule {}
