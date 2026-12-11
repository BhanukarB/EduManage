import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export type ManualMethodCode = 1 | 2 | 5;
export type TransactionFilterStatus =
  'PENDING' | 'AUTHORIZED' | 'SUCCESS' | 'FAILED' | 'CANCELLED';

export class RecordManualPaymentDto {
  @IsUUID()
  invoice_id!: string;

  @IsInt()
  @IsIn([1, 2, 5], {
    message: 'method must be 1 (UPI), 2 (CASH), or 5 (BANK_TRANSFER)',
  })
  method!: ManualMethodCode;

  @IsInt()
  @IsPositive()
  amount!: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  reference_number?: string;

  @IsDateString()
  paid_at!: string;
}

export class ListTransactionsQueryDto {
  @IsOptional()
  @IsUUID()
  student_id?: string;

  @IsOptional()
  @IsUUID()
  invoice_id?: string;

  @IsOptional()
  @IsUUID()
  branch_id?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  method?: number;

  @IsOptional()
  @IsIn(['PENDING', 'AUTHORIZED', 'SUCCESS', 'FAILED', 'CANCELLED'])
  status?: TransactionFilterStatus;

  @IsOptional()
  @IsDateString()
  paid_from?: string;

  @IsOptional()
  @IsDateString()
  paid_to?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
