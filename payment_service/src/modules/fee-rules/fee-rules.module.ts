import { Module } from '@nestjs/common';
import { FeeRulesController } from './fee-rules.controller';
import { FeeRulesRepository } from './fee-rules.repository';
import { FeeRulesService } from './fee-rules.service';

@Module({
  controllers: [FeeRulesController],
  providers: [FeeRulesService, FeeRulesRepository],
  exports: [FeeRulesService],
})
export class FeeRulesModule {}
