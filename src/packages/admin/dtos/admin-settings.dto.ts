import { IsInt, Max, Min } from 'class-validator';

import { REVIEWS_REFRESH } from '@packages/settings';

export class UpdatePlatformSettingsDto {
  /** Cada cuántos segundos la app pregunta si hay reseñas nuevas, de 7:00 a 23:30. */
  @IsInt()
  @Min(REVIEWS_REFRESH.MIN_SECONDS)
  @Max(REVIEWS_REFRESH.MAX_SECONDS)
  reviewsRefreshSeconds!: number;
}
