/**
 * Cada cuánto la app de los comercios pregunta si hay reseñas nuevas.
 *
 * - De 7:00 a 23:30 (hora del negocio): el intervalo que configura el admin.
 * - De madrugada: cada 4 horas, sin importar la configuración. Si falta menos para las 7:00, la
 *   próxima consulta cae justo a las 7:00, así a la mañana ya pregunta con el intervalo normal.
 */
export const REVIEWS_REFRESH = {
  MIN_SECONDS: 15,
  MAX_SECONDS: 3600,
  DEFAULT_SECONDS: 60,
  NIGHT_SECONDS: 4 * 60 * 60,
  /** Minutos desde la medianoche. */
  DAY_START_MINUTE: 7 * 60,
  DAY_END_MINUTE: 23 * 60 + 30,
} as const;

const DEFAULT_TIMEZONE = 'America/Argentina/Buenos_Aires';
const SECONDS_PER_DAY = 24 * 60 * 60;

/** Segundos desde la medianoche en esa zona horaria. Una zona inválida cae a la de Argentina. */
export function secondsOfDay(now: Date, timezone: string | undefined): number {
  const format = (timeZone: string) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);

  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = format(timezone ?? DEFAULT_TIMEZONE);
  } catch {
    parts = format(DEFAULT_TIMEZONE);
  }

  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return value('hour') * 3600 + value('minute') * 60 + value('second');
}

/** En cuántos segundos tiene que volver a preguntar la app. */
export function nextReviewsCheckSeconds(now: Date, timezone: string | undefined, configuredSeconds: number): number {
  const seconds = secondsOfDay(now, timezone);
  const dayStart = REVIEWS_REFRESH.DAY_START_MINUTE * 60;
  const dayEnd = REVIEWS_REFRESH.DAY_END_MINUTE * 60;

  if (seconds >= dayStart && seconds < dayEnd) {
    return configuredSeconds;
  }

  const untilMorning = (dayStart - seconds + SECONDS_PER_DAY) % SECONDS_PER_DAY;
  return Math.max(1, Math.min(REVIEWS_REFRESH.NIGHT_SECONDS, untilMorning));
}
