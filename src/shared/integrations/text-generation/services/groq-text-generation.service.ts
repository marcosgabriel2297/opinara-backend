import { Injectable, Logger } from '@nestjs/common';
import { isAxiosError } from 'axios';

import { HttpClientService } from '@shared/common/client';

import {
  parseRetryAfter,
  RateLimitWindow,
  TextGenerationAdapter,
  TextGenerationRateLimitError,
  TextGenerationRequest,
  TextGenerationResult,
} from '../adapters';
import config from '../config';

/** Lo que se usa de la respuesta de `chat/completions` (formato de OpenAI, que Groq replica). */
interface ChatCompletionResponse {
  choices?: {
    message?: { content?: string | null; refusal?: string | null };
    finish_reason?: string;
  }[];
}

const HTTP_TOO_MANY_REQUESTS = 429;
const HOUR_SECONDS = 3600;

/**
 * De qué ventana es un 429 de Groq. Su mensaje dice cuál se pasó: "on requests per day (RPD)",
 * "on tokens per minute (TPM)". Si no lo dice, se deduce de cuánto pide esperar. Del mensaje solo
 * se usa eso: puede repetir datos de la organización y no va al log.
 */
export function groqLimitWindow(message: unknown, retryAfterSeconds: number | null): RateLimitWindow {
  const text = typeof message === 'string' ? message : '';
  if (/per day|\((RPD|TPD)\)/i.test(text)) return 'day';
  if (/per minute|\((RPM|TPM)\)/i.test(text)) return 'minute';
  return retryAfterSeconds !== null && retryAfterSeconds >= HOUR_SECONDS ? 'day' : 'minute';
}

/**
 * Adaptador de Groq: traduce el pedido del dominio a `POST /chat/completions`.
 *
 * Los modelos `gpt-oss` razonan antes de responder: cuánto, lo dice `GROQ_REASONING_EFFORT`
 * (`medium` por defecto). El razonamiento no se pide de vuelta (`include_reasoning: false`): solo
 * interesa la respuesta final. Otros modelos de Groq no aceptan esos parámetros.
 */
@Injectable()
export class GroqTextGenerationService implements TextGenerationAdapter {
  readonly provider = 'groq';
  private readonly logger = new Logger(GroqTextGenerationService.name);

  constructor(private readonly http: HttpClientService) {}

  get available(): boolean {
    return config.Groq.ApiKey !== undefined;
  }

  async generate(request: TextGenerationRequest): Promise<TextGenerationResult> {
    if (config.Groq.ApiKey === undefined) return { status: 'empty', reason: 'sin GROQ_API_KEY' };

    const reasoning = config.Groq.Model.startsWith('openai/gpt-oss')
      ? { reasoning_effort: config.Groq.ReasoningEffort, include_reasoning: false }
      : {};

    let response: ChatCompletionResponse;
    try {
      response = await this.http.post<ChatCompletionResponse>({
        url: `${config.Groq.BaseUrl}/chat/completions`,
        headers: { Authorization: `Bearer ${config.Groq.ApiKey}` },
        body: {
          model: config.Groq.Model,
          max_completion_tokens: request.maxTokens,
          messages: [
            { role: 'system', content: request.system },
            { role: 'user', content: request.prompt },
          ],
          ...reasoning,
        },
        // El pedido lleva el texto de la reseña: no va al log.
        sensitive: true,
      });
    } catch (error) {
      // Solo el estado: el cuerpo del error puede repetir el pedido.
      const status = isAxiosError(error) ? (error.response?.status ?? 'sin respuesta') : 'error';
      this.logger.warn(`Groq respondio ${String(status)} (${config.Groq.Model})`);

      if (isAxiosError(error) && error.response?.status === HTTP_TOO_MANY_REQUESTS) {
        const retryAfter = parseRetryAfter(error.response.headers['retry-after']);
        const body = error.response.data as { error?: { message?: unknown } } | undefined;
        throw new TextGenerationRateLimitError('groq', groqLimitWindow(body?.error?.message, retryAfter), retryAfter);
      }
      throw error;
    }

    const choice = response.choices?.[0];
    if (choice?.message?.refusal) return { status: 'empty', reason: 'el modelo declino el pedido' };

    const text = choice?.message?.content?.trim() ?? '';
    if (text === '') return { status: 'empty', reason: `sin texto (${choice?.finish_reason ?? 'sin motivo'})` };

    return { status: 'ok', text };
  }
}
