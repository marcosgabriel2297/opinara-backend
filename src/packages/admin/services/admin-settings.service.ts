import { Injectable } from '@nestjs/common';

import { PLATFORM_SETTINGS_URN, PlatformSettingsService, REVIEWS_REFRESH } from '@packages/settings';

import * as DTO from '../dtos';
import { type AuthenticatedAdmin } from '../guards';
import { AuditAction, AuditTargetType } from '../models';
import { AdminAuditService } from './admin-audit.service';

export interface AdminPlatformSettings {
  reviewsRefreshSeconds: number;
  updatedAt: Date | null;
  /** Lo fijo, para que el panel lo explique: no se configura. */
  reviewsRefresh: {
    minSeconds: number;
    maxSeconds: number;
    defaultSeconds: number;
    nightSeconds: number;
    dayStart: string;
    dayEnd: string;
  };
}

const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** La configuración de toda la plataforma. Cada cambio queda en la auditoría. */
@Injectable()
export class AdminSettingsService {
  constructor(
    private readonly settings: PlatformSettingsService,
    private readonly audit: AdminAuditService,
  ) {}

  async get(): Promise<AdminPlatformSettings> {
    const current = await this.settings.get();

    return {
      ...current,
      reviewsRefresh: {
        minSeconds: REVIEWS_REFRESH.MIN_SECONDS,
        maxSeconds: REVIEWS_REFRESH.MAX_SECONDS,
        defaultSeconds: REVIEWS_REFRESH.DEFAULT_SECONDS,
        nightSeconds: REVIEWS_REFRESH.NIGHT_SECONDS,
        dayStart: clock(REVIEWS_REFRESH.DAY_START_MINUTE),
        dayEnd: clock(REVIEWS_REFRESH.DAY_END_MINUTE),
      },
    };
  }

  /** Guardar el mismo valor no deja otro evento en la auditoría. */
  async update(admin: AuthenticatedAdmin, dto: DTO.UpdateSettings): Promise<AdminPlatformSettings> {
    const before = await this.settings.get();
    if (before.reviewsRefreshSeconds !== dto.reviewsRefreshSeconds) {
      await this.settings.update({ reviewsRefreshSeconds: dto.reviewsRefreshSeconds }, admin.urn);
      await this.audit.record(admin, AuditAction.PLATFORM_SETTINGS_CHANGED, {
        type: AuditTargetType.PLATFORM,
        urn: PLATFORM_SETTINGS_URN,
        label: `Actualización de reseñas: cada ${String(before.reviewsRefreshSeconds)} s → cada ${String(dto.reviewsRefreshSeconds)} s`,
      });
    }

    return this.get();
  }
}
