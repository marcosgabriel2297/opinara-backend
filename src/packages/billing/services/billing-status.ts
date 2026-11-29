import { Business } from '@shared/models/business';

const DEFAULT_TIMEZONE = 'America/Argentina/Buenos_Aires';

/** Hoy (`YYYY-MM-DD`) en la zona del negocio. */
export function todayIn(timezone: string = DEFAULT_TIMEZONE, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export interface BillingStatus {
  /** Hasta cuándo está pago; `null` sin pagos. */
  paidUntil: string | null;
  /** Pagado hasta hoy inclusive. Sin pagos, `false`. */
  upToDate: boolean;
  /** Bloqueado por falta de pago (no entra al panel). */
  blocked: boolean;
  blockedAt: Date | null;
}

export function billingStatusOf(business: Business, now: Date = new Date()): BillingStatus {
  const paidUntil = business.paidUntil ?? null;
  return {
    paidUntil,
    upToDate: paidUntil !== null && paidUntil >= todayIn(business.timezone ?? DEFAULT_TIMEZONE, now),
    blocked: Boolean(business.billingBlockedAt),
    blockedAt: business.billingBlockedAt ?? null,
  };
}
