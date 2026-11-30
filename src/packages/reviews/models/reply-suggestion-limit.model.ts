import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/**
 * La última vez que el proveedor de IA de las respuestas sugeridas rechazó un pedido por límite de
 * uso (en el plan gratis de Groq, cuando se acaba lo gratis). Una fila por proveedor: lo lee el admin
 * para avisar. No es de ningún negocio, así que no lleva `businessUrn`.
 */
@Schema({ collection: 'reply_suggestion_limits', timestamps: true })
export class ReplySuggestionLimit {
  @Prop({ required: true, unique: true })
  provider!: string;

  @Prop({ required: true, enum: ['minute', 'day'] })
  window!: 'minute' | 'day';

  @Prop({ required: true })
  lastHitAt!: Date;

  /** Desde cuándo vuelve a responder, según el proveedor (o una estimación si no lo dijo). */
  @Prop({ required: true })
  retryAt!: Date;

  /** Cuántos pedidos rechazó desde `since` (se reinicia cuando pasan 24 h sin rechazos). */
  @Prop({ required: true, default: 0 })
  hits!: number;

  @Prop({ required: true })
  since!: Date;
}

export type ReplySuggestionLimitDocument = HydratedDocument<ReplySuggestionLimit>;
export const ReplySuggestionLimitSchema = SchemaFactory.createForClass(ReplySuggestionLimit);
