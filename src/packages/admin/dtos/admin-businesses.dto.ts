import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

import { BusinessStatus } from '@shared/models/enums/business';
import { BusinessPlan } from '@shared/models/enums/plan';

import { ADMIN_MAX_PAGE_SIZE } from './admin-reviews.dto';

export const ADMIN_BUSINESS_ORDERS = ['newest', 'name'] as const;
export type AdminBusinessOrder = (typeof ADMIN_BUSINESS_ORDERS)[number];

export class ListAdminBusinessesDto {
  /** Busca en el nombre y el slug. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsEnum(BusinessStatus)
  status?: BusinessStatus;

  /** `connected`: con la conexión de Google activa; `not_connected`: sin conexión o revocada. */
  @IsOptional()
  @IsIn(['connected', 'not_connected'])
  google?: 'connected' | 'not_connected';

  /** `overdue`: sin pagos o con el último vencido. */
  @IsOptional()
  @IsIn(['up_to_date', 'overdue', 'blocked'])
  billing?: 'up_to_date' | 'overdue' | 'blocked';

  @IsOptional()
  @IsIn(ADMIN_BUSINESS_ORDERS)
  order?: AdminBusinessOrder;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(ADMIN_MAX_PAGE_SIZE)
  limit?: number;
}

export class SetBusinessPlanDto {
  @IsEnum(BusinessPlan)
  plan!: BusinessPlan;
}

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export class RecordPaymentDto {
  /** Cuándo pagó (`YYYY-MM-DD`). */
  @Matches(DAY)
  paidAt!: string;

  /** En pesos. */
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100_000_000)
  amount!: number;

  /** Hasta qué día cubre (`YYYY-MM-DD`). */
  @Matches(DAY)
  paidUntil!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}
