import { Controller, Get } from '@nestjs/common';

import { AllowWhenBillingBlocked, BusinessAccess, GetBusiness } from '@shared/common/decorators';
import { Business } from '@shared/models/business';

import * as Services from '../services';

/** Pagos del negocio y si está al día. Cualquier miembro, aunque el negocio esté bloqueado. */
@Controller('businesses/:businessUrn/billing')
export class BillingController {
  constructor(private readonly service: Services.Billing) {}

  @Get()
  @BusinessAccess()
  @AllowWhenBillingBlocked()
  get(@GetBusiness() business: Business) {
    return this.service.forBusiness(business);
  }
}
