import { Injectable } from '@nestjs/common';
import { writeFile } from 'node:fs/promises';
import { Storage } from '../documents/storage';
import { Models } from '../providers/models';
import { TopicsService } from '../topics/topics.service';
import type { Job } from '../common/contracts';
import { ProcessingRepository } from './processing.repository';
import {
  runDocumentIngestion,
  sampleRepresentativeText,
  splitPage,
} from './ingestion-pipeline';

export { sampleRepresentativeText, splitPage };

@Injectable()
export class ProcessingService {
  constructor(
    private readonly repo: ProcessingRepository,
    private readonly storage: Storage,
    private readonly models: Models,
    private readonly topics: TopicsService,
  ) {}

  async process(job: Job, lease: string): Promise<Record<string, unknown>> {
    const id = job.document_id;
    if (!id) throw new Error('Missing document');
    const doc = await this.repo.findDocumentById(id);
    if (!doc) throw new Error('Missing document');

    const outcome = await runDocumentIngestion({
      job,
      doc,
      storage: {
        downloadToFile: async (key: string, destPath: string) => {
          if (typeof this.storage.downloadToFile === 'function') {
            await this.storage.downloadToFile(key, destPath);
          } else {
            await writeFile(destPath, await this.storage.bytes(key));
          }
        },
        putImmutable: (key: string, data: Buffer, type: string) =>
          this.storage.putImmutable(key, data, type),
      },
      models: this.models,
      sink: {
        savePageChunksAndCheckpoint: (page, nextChunkIndex, rows, totalPages) =>
          this.repo.savePageChunksAndCheckpoint(
            job,
            lease,
            rows as unknown as Array<Record<string, unknown>>,
            page,
            nextChunkIndex,
            totalPages,
          ),
        reportProgress:
          typeof this.repo.updateProgress === 'function'
            ? (progress) => this.repo.updateProgress(job, lease, progress)
            : undefined,
        identifyTopics: (sampleText) =>
          sampleText
            ? this.topics.identify(job.organisation_id, sampleText)
            : Promise.resolve([]),
      },
    });

    if (outcome.status === 'checkpointed') {
      throw new Error('Ingestion interrupted before completion');
    }
    return outcome.result;
  }
}
