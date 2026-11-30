import { Injectable } from '@nestjs/common';

import { Business } from '@shared/models/business';

import { PaymentsRepository, PublicPayment, toPublicPayment } from '../models';
import { BillingStatus, billingStatusOf } from './billing-status';

export interface BusinessBilling extends BillingStatus {
  payments: PublicPayment[];
}

/** Lo que ve el equipo del negocio de sus pagos. Lo ve también bloqueado. */
@Injectable()
export class BillingService {
  constructor(private readonly paymentsRepository: PaymentsRepository) {}

  async forBusiness(business: Business): Promise<BusinessBilling> {
    const payments = await this.paymentsRepository.findAllForBusiness(business.urn);
    return { ...billingStatusOf(business), payments: payments.map(toPublicPayment) };
  }
}
