import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { TextGenerationRateLimitError } from '@shared/integrations/text-generation/exports';

import { ReplySuggestionLimit } from '../models';

/** Si el proveedor no dice cuánto esperar: un minuto, o una hora si el límite es diario. */
const DEFAULT_WAIT_SECONDS = { minute: 60, day: 60 * 60 } as const;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Anota cada vez que el proveedor de IA rechaza por límite, para que el admin lo vea. */
@Injectable()
export class ReplySuggestionLimits {
  private readonly logger = new Logger(ReplySuggestionLimits.name);

  constructor(@InjectModel(ReplySuggestionLimit.name) private readonly model: Model<ReplySuggestionLimit>) {}

  /** Nunca tira: si no se puede anotar, la persona igual recibe su mensaje. */
  async record(error: TextGenerationRateLimitError, now: Date = new Date()): Promise<void> {
    const wait = error.retryAfterSeconds ?? DEFAULT_WAIT_SECONDS[error.window];
    const retryAt = new Date(now.getTime() + wait * 1000);
    const staleBefore = new Date(now.getTime() - DAY_MS);

    try {
      // Con un pipeline: si pasaron 24 h desde el último rechazo, el contador vuelve a empezar.
      await this.model
        .updateOne(
          { provider: error.provider },
          [
            {
              $set: {
                provider: error.provider,
                window: error.window,
                retryAt,
                since: {
                  $cond: [{ $gt: [{ $ifNull: ['$lastHitAt', staleBefore] }, staleBefore] }, '$since', now],
                },
                hits: {
                  $cond: [{ $gt: [{ $ifNull: ['$lastHitAt', staleBefore] }, staleBefore] }, { $add: ['$hits', 1] }, 1],
                },
                lastHitAt: now,
                updatedAt: now,
                createdAt: { $ifNull: ['$createdAt', now] },
              },
            },
          ],
          { upsert: true },
        )
        .exec();
    } catch (cause) {
      this.logger.warn(`No se pudo anotar el limite de ${error.provider}: ${String(cause)}`);
    }
  }
}
