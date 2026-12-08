import { APP_INTERCEPTOR } from '@nestjs/core';
import { UsageInterceptor, DailyAccounting } from './providers/accounting';
import { Module } from '@nestjs/common';
import { Database } from './common/database';
import { ModelRouter } from './providers/model-router';
import { AccessGuard } from './common/context';
import { HealthController } from './common/health.controller';
import { Models } from './providers/models';
import { Storage } from './documents/storage';
import { DocumentsRepository } from './documents/documents.repository';
import { DocumentsService } from './documents/documents.service';
import { DocumentsController } from './documents/documents.controller';
import { TopicsRepository } from './topics/topics.repository';
import { TopicsService } from './topics/topics.service';
import { TopicsController } from './topics/topics.controller';
import { Duplicates } from './questions/duplicates';
import { QuestionsRepository } from './questions/questions.repository';
import { QuestionsService } from './questions/questions.service';
import { QuestionsController } from './questions/questions.controller';
import { QuestionsInternalController } from './questions/questions-internal.controller';
import { JobsRepository } from './jobs/jobs.repository';
import { JobsService } from './jobs/jobs.service';
import { JobsController } from './jobs/jobs.controller';
import { QueuePublisher } from './jobs/queue';
import { ProcessingRepository } from './processing/processing.repository';
import { ProcessingService } from './processing/processing.service';
import { Worker } from './jobs/worker';
import { RagRepository } from './rag/rag.repository';
import { ChatService } from './rag/chat.service';
import { ChatController } from './rag/rag.controller';
import { InternalGuard } from './internal/internal.guard';
import { InternalService } from './internal/internal.service';
import { InternalController } from './internal/internal.controller';

@Module({
  controllers: [
    HealthController,
    DocumentsController,
    TopicsController,
    QuestionsController,
    QuestionsInternalController,
    JobsController,
    ChatController,
    InternalController,
  ],
  providers: [
    Database,
    AccessGuard,
    Storage,
    DailyAccounting,
    { provide: APP_INTERCEPTOR, useClass: UsageInterceptor },
    {
      provide: Models,
      inject: [DailyAccounting],
      useFactory: (accounting: DailyAccounting) =>
        new ModelRouter(undefined, accounting),
    },
    QueuePublisher,
    DocumentsRepository,
    DocumentsService,
    TopicsRepository,
    TopicsService,
    Duplicates,
    QuestionsRepository,
    QuestionsService,
    JobsRepository,
    JobsService,
    ProcessingRepository,
    ProcessingService,
    Worker,
    RagRepository,
    ChatService,
    InternalGuard,
    InternalService,
  ],
})
export class AiModule {}
