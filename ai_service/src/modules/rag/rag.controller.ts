import { Controller, UseGuards, Post, Body } from '@nestjs/common';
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
  ): Promise<unknown> {
    return this.service.answer(a, validated(chat, data));
  }
}
