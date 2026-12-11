import { Module } from '@nestjs/common';
import { CommonModule } from './modules/common/common.module';
import { FeeRulesModule } from './modules/fee-rules/fee-rules.module';
import { InvoicesModule } from './modules/invoices/invoices.module';
import { TransactionsModule } from './modules/transactions/transactions.module';

@Module({
  imports: [CommonModule, FeeRulesModule, InvoicesModule, TransactionsModule],
})
export class AppModule {}
