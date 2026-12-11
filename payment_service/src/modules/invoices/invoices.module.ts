import { Module } from '@nestjs/common';
import { InvoicesController } from './invoices.controller';
import { InvoicesRepository } from './invoices.repository';
import { InvoicesService } from './invoices.service';
import { RemindersService } from './reminders.service';

@Module({
  controllers: [InvoicesController],
  providers: [InvoicesService, InvoicesRepository, RemindersService],
  exports: [InvoicesService],
})
export class InvoicesModule {}
