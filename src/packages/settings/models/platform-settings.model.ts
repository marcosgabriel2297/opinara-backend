import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

import { REVIEWS_REFRESH } from '../refresh-schedule';

/** La única fila de configuración: se busca siempre por esta clave. */
export const PLATFORM_SETTINGS_KEY = 'global';
export const PLATFORM_SETTINGS_URN = 'urn:platform-settings:global';

/**
 * Configuración de toda la plataforma, editable desde el admin. Es un solo documento: no es de
 * ningún negocio, así que no lleva `businessUrn`.
 */
@Schema({ collection: 'platform_settings', timestamps: true })
export class PlatformSettings {
  @Prop({ required: true, unique: true })
  key!: string;

  /** Cada cuántos segundos la app vuelve a preguntar si hay reseñas nuevas, de 7:00 a 23:30. */
  @Prop({ required: true, min: REVIEWS_REFRESH.MIN_SECONDS, max: REVIEWS_REFRESH.MAX_SECONDS })
  reviewsRefreshSeconds!: number;

  @Prop({ required: false })
  updatedByAdminUrn?: string;

  declare updatedAt?: Date;
}

export type PlatformSettingsDocument = HydratedDocument<PlatformSettings>;
export const PlatformSettingsSchema = SchemaFactory.createForClass(PlatformSettings);
