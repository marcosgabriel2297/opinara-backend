import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { PLATFORM_SETTINGS_KEY, PlatformSettings } from './models/platform-settings.model';
import { REVIEWS_REFRESH } from './refresh-schedule';

export interface PlatformSettingsView {
  reviewsRefreshSeconds: number;
  /** `null` mientras nadie la cambió: rigen los valores por defecto. */
  updatedAt: Date | null;
}

/** Cuánto se guarda en memoria: cada consulta de la app la lee, y cambia muy de vez en cuando. */
const CACHE_MS = 30_000;

@Injectable()
export class PlatformSettingsService {
  private cached?: { value: PlatformSettingsView; until: number };

  constructor(@InjectModel(PlatformSettings.name) private readonly model: Model<PlatformSettings>) {}

  async get(): Promise<PlatformSettingsView> {
    if (this.cached && this.cached.until > Date.now()) {
      return this.cached.value;
    }

    const row = await this.model
      .findOne({ key: PLATFORM_SETTINGS_KEY })
      .lean<Pick<PlatformSettings, 'reviewsRefreshSeconds' | 'updatedAt'> | null>()
      .exec();
    const value: PlatformSettingsView = {
      reviewsRefreshSeconds: row?.reviewsRefreshSeconds ?? REVIEWS_REFRESH.DEFAULT_SECONDS,
      updatedAt: row?.updatedAt ?? null,
    };

    this.cached = { value, until: Date.now() + CACHE_MS };
    return value;
  }

  async update(patch: { reviewsRefreshSeconds: number }, adminUrn: string): Promise<PlatformSettingsView> {
    await this.model
      .updateOne(
        { key: PLATFORM_SETTINGS_KEY },
        { $set: { ...patch, updatedByAdminUrn: adminUrn } },
        { upsert: true, runValidators: true },
      )
      .exec();

    this.cached = undefined;
    return this.get();
  }
}
