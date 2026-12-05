import {
  Controller,
  UseGuards,
  Post,
  Body,
  Headers,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  CurrentActor,
  AccessGuard,
  RequirePermissions,
  validated,
  type Actor,
} from '../common/context';
import { ChatService, chat } from './chat.service';
@UseGuards(AccessGuard)
@Controller('ai/chat')
export class ChatController {
  constructor(private readonly service: ChatService) {}
  @Post('')
  @RequirePermissions('ai_chat')
  async answer(
    @CurrentActor() a: Actor,
    @Body() data: unknown,
    @Headers('accept') accept: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<unknown> {
    const input = validated(chat, data);
    const wantsStream =
      input.stream === true || (accept?.includes('text/event-stream') ?? false);
    if (!wantsStream) return this.service.answer(a, input);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
    for await (const event of this.service.answerStream(a, input)) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
    res.end();
    return undefined;
  }
}
