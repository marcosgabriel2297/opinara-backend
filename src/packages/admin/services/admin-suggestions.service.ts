import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { TextGenerationConfig } from '@shared/integrations/text-generation/exports';
import { ReplySuggestionLimit } from '@packages/reviews';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ReplySuggestionsStatus {
  provider: string;
  model: string;
  /** `false` si el proveedor elegido no tiene credenciales: los comercios no ven el botón. */
  configured: boolean;
  /** El último rechazo por límite de uso del proveedor actual; `null` si nunca pasó. */
  limit: {
    window: 'minute' | 'day';
    lastHitAt: Date;
    retryAt: Date;
    /** Pedidos rechazados desde `since`. */
    hits: number;
    since: Date;
    /** Todavía no se liberó: los comercios están viendo el aviso. */
    active: boolean;
    /** Pasó en las últimas 24 horas. */
    recent: boolean;
  } | null;
}

/** Si las respuestas sugeridas están andando: para avisar cuando se acaba lo gratis del proveedor. */
@Injectable()
export class AdminSuggestionsService {
  constructor(@InjectModel(ReplySuggestionLimit.name) private readonly model: Model<ReplySuggestionLimit>) {}

  async status(now: Date = new Date()): Promise<ReplySuggestionsStatus> {
    const provider = TextGenerationConfig.Provider;
    const row = await this.model.findOne({ provider }).lean<ReplySuggestionLimit | null>().exec();

    return {
      provider,
      model: provider === 'groq' ? TextGenerationConfig.Groq.Model : TextGenerationConfig.Anthropic.Model,
      configured:
        provider === 'groq'
          ? TextGenerationConfig.Groq.ApiKey !== undefined
          : TextGenerationConfig.Anthropic.ApiKey !== undefined,
      limit:
        row === null
          ? null
          : {
              window: row.window,
              lastHitAt: row.lastHitAt,
              retryAt: row.retryAt,
              hits: row.hits,
              since: row.since,
              active: row.retryAt.getTime() > now.getTime(),
              recent: row.lastHitAt.getTime() > now.getTime() - DAY_MS,
            },
    };
  }
}
