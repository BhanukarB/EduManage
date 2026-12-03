import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { NotificationChannel } from './enums/notification.enum';
import {
  NOTIFICATION_STRATEGIES,
  NotificationStrategy,
} from './interfaces/notification.interface';

@Injectable()
export class NotificationFactory {
  private readonly strategies = new Map<NotificationChannel, NotificationStrategy>();

  constructor(
    @Inject(NOTIFICATION_STRATEGIES) strategies: NotificationStrategy[],
  ) {
    for (const strategy of strategies) {
      this.strategies.set(strategy.channel, strategy);
    }
  }

  getStrategy(channel: NotificationChannel): NotificationStrategy {
    const strategy = this.strategies.get(channel);
    if (!strategy) {
      const label = NotificationChannel[channel] ?? String(channel);
      throw new BadRequestException(`Notification channel ${label} is not supported`);
    }
    return strategy;
  }

  hasStrategy(channel: NotificationChannel): boolean {
    return this.strategies.has(channel);
  }

  getSupportedChannels(): NotificationChannel[] {
    return Array.from(this.strategies.keys());
  }
}
