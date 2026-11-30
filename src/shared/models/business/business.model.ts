import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

import { Entity } from '@shared/repositories';
import { BusinessStatus } from '../enums/business';
import { BusinessPlan, DEFAULT_BUSINESS_PLAN, Feature, featuresOf } from '../enums/plan';

export const BUSINESS_ENTITY = 'business';

/**
 * Unidad de tenancy: todo dato del producto (locations, reviews, campañas)
 * cuelga de un business. El vinculo con los usuarios vive en `BusinessMember`.
 */
@Schema({ collection: 'businesses', timestamps: true })
export class Business implements Entity {
  @Prop({ required: true, unique: true, index: true })
  urn!: string;

  @Prop({ required: true, trim: true })
  name!: string;

  /** Parte publica de la URL del QR: `/r/{businessSlug}/{campaignSlug}`. */
  @Prop({ required: true, unique: true, index: true, lowercase: true, trim: true })
  slug!: string;

  @Prop({ required: true, index: true })
  ownerUserUrn!: string;

  @Prop({ required: true, enum: BusinessStatus, default: BusinessStatus.ACTIVE })
  status!: BusinessStatus;

  @Prop({ required: false, trim: true })
  timezone?: string;

  /** Qué funcionalidades tiene (ver `PLAN_FEATURES`). Los negocios viejos no lo tienen: cuentan como `REVIEWS`. */
  @Prop({ required: false, enum: BusinessPlan, default: DEFAULT_BUSINESS_PLAN })
  plan?: BusinessPlan;

  /** Cuando se subio el logo actual (la imagen esta en `business_logos`); sin logo, no existe. */
  @Prop({ required: false })
  logoUpdatedAt?: Date;

  /**
   * Bloqueado por falta de pago (lo pone un admin a mano). Distinto de `SUSPENDED`: corta el panel
   * del equipo, pero los QR y la tarjeta de sellos de sus clientes siguen andando.
   */
  @Prop({ required: false })
  billingBlockedAt?: Date;

  /** Hasta cuándo está pago (`YYYY-MM-DD`): el mayor `paidUntil` de sus pagos. Sin pagos, no existe. */
  @Prop({ required: false })
  paidUntil?: string;

  declare createdAt?: Date;
  declare updatedAt?: Date;
}

export type BusinessDocument = HydratedDocument<Business>;
export const BusinessSchema = SchemaFactory.createForClass(Business);

export interface PublicBusiness {
  urn: string;
  name: string;
  slug: string;
  status: BusinessStatus;
  timezone?: string;
  createdAt?: Date;
  /** Version del logo para su URL publica (`/public/businesses/{slug}/logo?v=`); `null` sin logo. */
  logoUpdatedAt: Date | null;
  plan: BusinessPlan;
  /** Lo que habilita el plan. El frontend decide por esto, nunca por el nombre del plan. */
  features: readonly Feature[];
  /** Bloqueado por falta de pago: el frontend muestra "comunicate con administración" y los pagos. */
  billingBlocked: boolean;
}

export const toPublicBusiness = (business: Business): PublicBusiness => ({
  urn: business.urn,
  name: business.name,
  slug: business.slug,
  status: business.status,
  timezone: business.timezone,
  createdAt: business.createdAt,
  logoUpdatedAt: business.logoUpdatedAt ?? null,
  plan: business.plan ?? DEFAULT_BUSINESS_PLAN,
  features: featuresOf(business.plan),
  billingBlocked: business.billingBlockedAt !== undefined && business.billingBlockedAt !== null,
});
