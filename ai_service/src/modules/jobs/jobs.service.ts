import { HttpException, Injectable, Optional } from '@nestjs/common';
import { config } from '../common/config';
import type { Actor } from '../common/context';
import type { Job } from '../common/contracts';
import type { JobUsageOutcome } from '../providers/usage';
import { JobsRepository } from './jobs.repository';
import { QueuePublisher } from './queue';

@Injectable()
export class JobsService {
  constructor(
    private readonly repo: JobsRepository,
    @Optional() private readonly queue?: QueuePublisher,
  ) {}

  list(
    a: Actor,
    limit: number,
    offset: number,
    id?: string,
  ): Promise<Partial<Job>[]> {
    return this.repo.list(a, limit, offset, id);
  }

  async checkOrgDailyBudget(organisationId: string): Promise<void> {
    const used = await this.repo.getDailyTokenUsage(organisationId);
    if (used >= config.AI_ORG_DAILY_TOKEN_LIMIT) {
      throw new HttpException(
        'Organisation daily AI token budget exceeded',
        429,
      );
    }
  }

  markDispatched(id: string): Promise<void> {
    return this.repo.markDispatched(id);
  }

  async retry(a: Actor, id: string): Promise<{ jobId: string }> {
    const jobType = await this.repo.resetForRetry(a, id);
    if (await this.queue?.publish(id, jobType)) {
      await this.repo.markDispatched(id);
    }
    return { jobId: id };
  }

  dispatchable(): Promise<Array<{ id: string; job_type: Job['job_type'] }>> {
    return this.repo.dispatchable();
  }

  claim(
    id: string,
  ): Promise<{ job: Job; lease: string } | 'finished' | 'busy' | 'failed'> {
    return this.repo.claim(id);
  }

  heartbeat(id: string, lease: string): Promise<number> {
    return this.repo.heartbeat(id, lease);
  }

  findActiveWithLease(id: string, lease: string): Promise<Job> {
    return this.repo.findActiveWithLease(id, lease);
  }

  releaseLease(id: string, lease: string): Promise<void> {
    return this.repo.releaseLease(id, lease);
  }

  finish(
    job: Job,
    lease: string,
    outcome: JobUsageOutcome,
    errorMessage?: string,
  ): Promise<void> {
    return this.repo.finish(job, lease, outcome, errorMessage);
  }
}
