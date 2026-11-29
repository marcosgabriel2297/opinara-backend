import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';

import { QrRequestStatus } from '@shared/models/enums/campaign';

import { ADMIN_MAX_PAGE_SIZE } from './admin-reviews.dto';

export class ListAdminQrRequestsDto {
  @IsOptional()
  @IsEnum(QrRequestStatus)
  status?: QrRequestStatus;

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

export class SetQrRequestStatusDto {
  @IsEnum(QrRequestStatus)
  status!: QrRequestStatus;
}
