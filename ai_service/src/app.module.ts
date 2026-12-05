import { Module } from '@nestjs/common';
import { AiModule } from './modules/ai.module';

@Module({
  imports: [AiModule],
})
export class AppModule {}
