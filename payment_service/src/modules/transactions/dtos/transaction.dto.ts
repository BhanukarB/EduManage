import { Transform, Type } from 'class-transformer';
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
  Validate,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';
import { PaymentMethodCode, type PaymentStatusLabel } from '../../common/enums';

export type ManualMethodCode =
  | PaymentMethodCode.UPI
  | PaymentMethodCode.CASH
  | PaymentMethodCode.BANK_TRANSFER;

@ValidatorConstraint({ name: 'notFutureIsoTimestamp', async: false })
export class NotFutureTimestampConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'string') return false;
    if (
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(
        value,
      )
    ) {
      return false;
    }
    const ms = Date.parse(value);
    if (Number.isNaN(ms)) return false;
    return ms <= Date.now() + 60_000;
  }

  defaultMessage(): string {
    return 'paid_at must be an ISO 8601 timestamp with timezone offset and cannot be in the future';
  }
}

export class RecordManualPaymentDto {
  @IsUUID()
  invoice_id!: string;

  @IsInt()
  @IsIn(
    [
      PaymentMethodCode.UPI,
      PaymentMethodCode.CASH,
      PaymentMethodCode.BANK_TRANSFER,
    ],
    {
      message: 'method must be 1 (UPI), 2 (CASH), or 5 (BANK_TRANSFER)',
    },
  )
  method!: ManualMethodCode;

  @IsInt()
  @IsPositive()
  @Max(Number.MAX_SAFE_INTEGER)
  amount!: number;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  reference_number?: string;

  @IsDateString()
  @Validate(NotFutureTimestampConstraint)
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
  status?: PaymentStatusLabel;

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
