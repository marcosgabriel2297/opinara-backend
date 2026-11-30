/**
 * Puerto hacia un modelo de lenguaje. El dominio (por ejemplo, las respuestas sugeridas) arma
 * las instrucciones y depende solo de esto; cada proveedor tiene su adaptador, que traduce este
 * pedido al formato de su API. Cambiar de proveedor es cambiar de adaptador (`LLM_PROVIDER`), sin
 * tocar el dominio.
 */
export interface TextGenerationRequest {
  /** Instrucciones fijas: sin datos del pedido, así los proveedores que cachean las reutilizan. */
  system: string;
  /** Lo que varía en cada pedido. Si trae texto de terceros, el dominio lo marca como dato. */
  prompt: string;
  /** Tope de tokens de la respuesta. */
  maxTokens: number;
}

export type TextGenerationResult =
  | { status: 'ok'; text: string }
  /** El modelo declinó el pedido, o no devolvió texto utilizable. */
  | { status: 'empty'; reason: string };

export interface TextGenerationAdapter {
  /** Nombre del proveedor, para logs y diagnóstico. */
  readonly provider: string;
  /** `false` si el proveedor elegido no tiene credenciales: la función que lo usa no se ofrece. */
  readonly available: boolean;
  /**
   * Genera el texto. Un error de red, de cuota o del proveedor se propaga como excepción: quien
   * llama decide cómo mostrarlo.
   */
  generate(request: TextGenerationRequest): Promise<TextGenerationResult>;
}

export const TEXT_GENERATION_ADAPTER = Symbol('TEXT_GENERATION_ADAPTER');

/** De qué ventana es el límite que se alcanzó: por minuto (pasa sola) o por día (dura horas). */
export type RateLimitWindow = 'minute' | 'day';

/**
 * El proveedor rechazó el pedido por límite de uso (HTTP 429). En el plan gratis de Groq es lo que
 * pasa al terminarse lo gratis: no cobra, deja de responder hasta que se libera el límite.
 */
export class TextGenerationRateLimitError extends Error {
  constructor(
    readonly provider: string,
    readonly window: RateLimitWindow,
    /** Lo que indica el proveedor (`retry-after`); `null` si no lo dijo. */
    readonly retryAfterSeconds: number | null,
  ) {
    super(`${provider}: limite de uso por ${window === 'day' ? 'dia' : 'minuto'}`);
    this.name = 'TextGenerationRateLimitError';
  }
}

/** `retry-after` en segundos (el formato con fecha no lo usan estos proveedores). */
export function parseRetryAfter(value: unknown): number | null {
  const seconds = Number(Array.isArray(value) ? value[0] : value);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds) : null;
}
