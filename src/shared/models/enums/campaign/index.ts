export enum CampaignStatus {
  ACTIVE = 'ACTIVE',
  PAUSED = 'PAUSED',
  ARCHIVED = 'ARCHIVED',
}

/** Estado de un pedido de QR impreso. Lo prepara y lo entrega el equipo de Opinara. */
export enum QrRequestStatus {
  PENDING = 'PENDING',
  IN_PROGRESS = 'IN_PROGRESS',
  DELIVERED = 'DELIVERED',
}

/** Pendiente o en preparación: el comercio no puede pedir otro hasta que se entregue. */
export const OPEN_QR_REQUEST_STATUSES = [QrRequestStatus.PENDING, QrRequestStatus.IN_PROGRESS] as const;
