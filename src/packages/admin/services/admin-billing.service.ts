import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { Errors } from '@shared/common/errors';
import { Exceptions } from '@shared/common/exceptions';
import { Urn } from '@shared/common/urn';
import { Business } from '@shared/models/business';
import { PAYMENT_ENTITY, Payment } from '@packages/billing';

import * as DTO from '../dtos';
import { AuthenticatedAdmin } from '../guards';
import { AuditAction, AuditTargetType } from '../models';

import { AdminAuditService } from './admin-audit.service';
import { AdminBusinessDetail, AdminBusinessesService } from './admin-businesses.service';

const money = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 });

/**
 * Pagos de los negocios y el bloqueo por falta de pago. No hay cobro automático: los pagos se cargan
 * a mano y el bloqueo lo decide un admin. Todo queda en la auditoría.
 */
@Injectable()
export class AdminBillingService {
  constructor(
    @InjectModel(Business.name) private readonly businessModel: Model<Business>,
    @InjectModel(Payment.name) private readonly paymentModel: Model<Payment>,
    private readonly businesses: AdminBusinessesService,
    private readonly audit: AdminAuditService,
  ) {}

  /** Carga un pago. No desbloquea solo: eso lo decide el admin (puede ser un pago parcial). */
  async recordPayment(
    admin: AuthenticatedAdmin,
    businessUrn: string,
    payload: DTO.RecordPayment,
  ): Promise<AdminBusinessDetail> {
    const business = await this.getBusiness(businessUrn);
    if (payload.paidUntil < payload.paidAt) {
      Exceptions.badRequest(Errors.PAYMENT_INVALID_PERIOD);
    }

    await this.paymentModel.create({
      urn: Urn.createUUID(PAYMENT_ENTITY),
      businessUrn,
      paidAt: payload.paidAt,
      amount: payload.amount,
      paidUntil: payload.paidUntil,
      note: payload.note?.trim() || undefined,
      recordedByAdminUrn: admin.urn,
    });
    await this.refreshPaidUntil(businessUrn);
    await this.audit.record(admin, AuditAction.PAYMENT_RECORDED, {
      type: AuditTargetType.BUSINESS,
      urn: businessUrn,
      label: `${business.name}: ${money.format(payload.amount)}, cubre hasta ${payload.paidUntil}`,
    });

    return this.businesses.detail(businessUrn);
  }

  /** Borra un pago cargado por error. */
  async deletePayment(
    admin: AuthenticatedAdmin,
    businessUrn: string,
    paymentUrn: string,
  ): Promise<AdminBusinessDetail> {
    const business = await this.getBusiness(businessUrn);
    const payment = await this.paymentModel
      .findOneAndDelete({ businessUrn, urn: paymentUrn })
      .lean<Payment | null>()
      .exec();
    if (!payment) {
      Exceptions.notFound(Errors.PAYMENT_NOT_FOUND);
    }

    await this.refreshPaidUntil(businessUrn);
    await this.audit.record(admin, AuditAction.PAYMENT_DELETED, {
      type: AuditTargetType.BUSINESS,
      urn: businessUrn,
      label: `${business.name}: ${money.format(payment.amount)} del ${payment.paidAt}`,
    });

    return this.businesses.detail(businessUrn);
  }

  /**
   * Bloquea o desbloquea por falta de pago. Bloqueado, el equipo no entra al panel y ve "comunicate
   * con administración"; los QR y la tarjeta de sellos siguen andando. Repetir no deja otro evento.
   */
  async setBlocked(admin: AuthenticatedAdmin, businessUrn: string, blocked: boolean): Promise<AdminBusinessDetail> {
    const changed = await this.businessModel
      .findOneAndUpdate(
        blocked
          ? { urn: businessUrn, billingBlockedAt: { $in: [null] } }
          : { urn: businessUrn, billingBlockedAt: { $ne: null } },
        blocked ? { $set: { billingBlockedAt: new Date() } } : { $unset: { billingBlockedAt: '' } },
        { new: true },
      )
      .lean<Business | null>()
      .exec();

    if (changed) {
      await this.audit.record(
        admin,
        blocked ? AuditAction.BUSINESS_BILLING_BLOCKED : AuditAction.BUSINESS_BILLING_UNBLOCKED,
        { type: AuditTargetType.BUSINESS, urn: changed.urn, label: changed.name },
      );
    }

    // Sin cambio: o ya estaba así (devuelve el detalle) o no existe (`detail` responde 404).
    return this.businesses.detail(businessUrn);
  }

  private async getBusiness(urn: string): Promise<Business> {
    const business = await this.businessModel.findOne({ urn }).lean<Business | null>().exec();
    if (!business) {
      Exceptions.notFound(Errors.BUSINESS_NOT_FOUND);
    }
    return business;
  }

  /** `paidUntil` del negocio = el mayor de sus pagos (o ninguno). */
  private async refreshPaidUntil(businessUrn: string): Promise<void> {
    const latest = await this.paymentModel
      .findOne({ businessUrn })
      .sort({ paidUntil: -1 })
      .select('paidUntil')
      .lean<Pick<Payment, 'paidUntil'> | null>()
      .exec();
    await this.businessModel
      .updateOne(
        { urn: businessUrn },
        latest ? { $set: { paidUntil: latest.paidUntil } } : { $unset: { paidUntil: '' } },
      )
      .exec();
  }
}
