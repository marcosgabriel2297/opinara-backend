import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

import { Entity } from '@shared/repositories';

export const PAYMENT_ENTITY = 'payment';

/**
 * Un pago del negocio a Opinara, cargado a mano por un admin (no hay cobro automático). Las fechas
 * son días (`YYYY-MM-DD`), sin hora: así "pagado hasta el 5/1" no depende de la zona horaria.
 */
@Schema({ collection: 'payments', timestamps: true })
export class Payment implements Entity {
  @Prop({ required: true, unique: true, index: true })
  urn!: string;

  @Prop({ required: true, index: true })
  businessUrn!: string;

  /** Cuándo pagó. */
  @Prop({ required: true })
  paidAt!: string;

  /** En pesos. */
  @Prop({ required: true, min: 0 })
  amount!: number;

  /** Hasta qué día cubre este pago. */
  @Prop({ required: true })
  paidUntil!: string;

  /** Opcional, la ve el equipo del negocio (p. ej. "Transferencia"). */
  @Prop({ required: false, trim: true })
  note?: string;

  @Prop({ required: true })
  recordedByAdminUrn!: string;

  declare createdAt?: Date;
  declare updatedAt?: Date;
}

export type PaymentDocument = HydratedDocument<Payment>;
export const PaymentSchema = SchemaFactory.createForClass(Payment);
PaymentSchema.index({ businessUrn: 1, paidAt: -1 });

export interface PublicPayment {
  urn: string;
  paidAt: string;
  amount: number;
  paidUntil: string;
  note: string | null;
}

export const toPublicPayment = (payment: Payment): PublicPayment => ({
  urn: payment.urn,
  paidAt: payment.paidAt,
  amount: payment.amount,
  paidUntil: payment.paidUntil,
  note: payment.note ?? null,
});
