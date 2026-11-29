import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

import { QrRequestStatus } from '@shared/models/enums/campaign';
import { Entity } from '@shared/repositories';

export const QR_REQUEST_ENTITY = 'qr-request';

/**
 * Pedido del QR impreso de una campaña. El comercio no ve el QR ni su link: lo pide, y el equipo
 * de Opinara lo descarga desde el admin, lo imprime y lo entrega. Una campaña puede tener varios
 * pedidos (reimpresiones), pero uno solo abierto a la vez.
 */
@Schema({ collection: 'qr_requests', timestamps: true })
export class QrRequest implements Entity {
  @Prop({ required: true, unique: true, index: true })
  urn!: string;

  @Prop({ required: true, index: true })
  businessUrn!: string;

  // Sin `index: true`: el índice único parcial de abajo usa la misma clave, y Mongo no crea dos
  // índices sobre la misma clave con opciones distintas (el segundo fallaría en silencio).
  @Prop({ required: true })
  campaignUrn!: string;

  @Prop({ required: true })
  locationUrn!: string;

  @Prop({ required: true, enum: QrRequestStatus, default: QrRequestStatus.PENDING, index: true })
  status!: QrRequestStatus;

  @Prop({ required: true })
  requestedByUserUrn!: string;

  /** Último cambio de estado: es la fecha que ve el comercio ("en preparación desde…"). */
  @Prop({ required: true })
  statusChangedAt!: Date;

  @Prop({ required: false })
  deliveredAt?: Date;

  declare createdAt?: Date;
  declare updatedAt?: Date;
}

export type QrRequestDocument = HydratedDocument<QrRequest>;
export const QrRequestSchema = SchemaFactory.createForClass(QrRequest);

// Un solo pedido abierto por campaña, aunque lleguen dos clics a la vez.
QrRequestSchema.index(
  { campaignUrn: 1 },
  {
    unique: true,
    name: 'one_open_request_per_campaign',
    partialFilterExpression: { status: { $in: [QrRequestStatus.PENDING, QrRequestStatus.IN_PROGRESS] } },
  },
);
QrRequestSchema.index({ businessUrn: 1, campaignUrn: 1, createdAt: -1 });

/** Lo que ve el comercio de su pedido. */
export interface PublicQrRequest {
  urn: string;
  status: QrRequestStatus;
  requestedAt: Date;
  statusChangedAt: Date;
}
