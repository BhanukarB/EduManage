import { Duplicates } from './questions/duplicates';
import { Module } from '@nestjs/common';
import { HealthController } from './common/health.controller';
import { Database } from './common/database';
import { AccessGuard } from './common/context';
import { Models, BedrockModels } from './providers/models';
import { Storage } from './documents/storage';
import { DocumentsService } from './documents/documents.service';
import { DocumentsController } from './documents/documents.controller';
import { TopicsController } from './topics/topics.controller';
import { TopicsService } from './topics/topics.service';
import { QuestionsRepository } from './questions/questions.repository';
import { QuestionsService } from './questions/questions.service';
import { QuestionsController } from './questions/questions.controller';
import { JobsService } from './jobs/jobs.service';
import { JobsController } from './jobs/jobs.controller';
import { QueuePublisher } from './jobs/queue';
import { ProcessingService } from './processing/processing.service';
import { Worker } from './jobs/worker';
import { ChatController } from './rag/rag.controller';
import { ChatService } from './rag/chat.service';
@Module({
  controllers: [
    HealthController,
    DocumentsController,
    TopicsController,
    QuestionsController,
    JobsController,
    ChatController,
  ],
  providers: [
    Duplicates,
    Database,
    AccessGuard,
    Storage,
    { provide: Models, useClass: BedrockModels },
    QueuePublisher,
    DocumentsService,
    TopicsService,
    QuestionsRepository,
    QuestionsService,
    JobsService,
    ProcessingService,
    Worker,
    ChatService,
  ],
})
export class AiModule {}
