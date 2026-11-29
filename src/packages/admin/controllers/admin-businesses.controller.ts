import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';

import { BusinessStatus } from '@shared/models/enums/business';

import * as DTO from '../dtos';
import { AdminAuth, type AuthenticatedAdmin, GetAdmin } from '../guards';
import * as Services from '../services';

@Controller('businesses')
@AdminAuth()
export class AdminBusinessesController {
  constructor(
    private readonly service: Services.Businesses,
    private readonly billing: Services.Billing,
  ) {}

  /** Negocios con sus sucursales, sin paginar: alimentan los filtros del panel. */
  @Get('/options')
  options() {
    return this.service.options();
  }

  @Get()
  list(@Query() query: DTO.ListBusinesses) {
    return this.service.list(query);
  }

  @Get('/:businessUrn')
  detail(@Param('businessUrn') businessUrn: string) {
    return this.service.detail(businessUrn);
  }

  @Post('/:businessUrn/suspend')
  @HttpCode(HttpStatus.OK)
  suspend(@GetAdmin() admin: AuthenticatedAdmin, @Param('businessUrn') businessUrn: string) {
    return this.service.setStatus(admin, businessUrn, BusinessStatus.SUSPENDED);
  }

  @Post('/:businessUrn/reactivate')
  @HttpCode(HttpStatus.OK)
  reactivate(@GetAdmin() admin: AuthenticatedAdmin, @Param('businessUrn') businessUrn: string) {
    return this.service.setStatus(admin, businessUrn, BusinessStatus.ACTIVE);
  }

  /** Cambia el plan a mano, mientras no haya cobro. */
  @Post('/:businessUrn/plan')
  @HttpCode(HttpStatus.OK)
  setPlan(
    @GetAdmin() admin: AuthenticatedAdmin,
    @Param('businessUrn') businessUrn: string,
    @Body() payload: DTO.SetPlan,
  ) {
    return this.service.setPlan(admin, businessUrn, payload.plan);
  }

  /** Carga un pago (a mano: no hay cobro automático). */
  @Post('/:businessUrn/payments')
  recordPayment(
    @GetAdmin() admin: AuthenticatedAdmin,
    @Param('businessUrn') businessUrn: string,
    @Body() payload: DTO.RecordPayment,
  ) {
    return this.billing.recordPayment(admin, businessUrn, payload);
  }

  /** Borra un pago cargado por error. */
  @Delete('/:businessUrn/payments/:paymentUrn')
  deletePayment(
    @GetAdmin() admin: AuthenticatedAdmin,
    @Param('businessUrn') businessUrn: string,
    @Param('paymentUrn') paymentUrn: string,
  ) {
    return this.billing.deletePayment(admin, businessUrn, paymentUrn);
  }

  /** Bloquea el panel por falta de pago. Los QR y la tarjeta de sellos siguen andando. */
  @Post('/:businessUrn/billing-block')
  @HttpCode(HttpStatus.OK)
  block(@GetAdmin() admin: AuthenticatedAdmin, @Param('businessUrn') businessUrn: string) {
    return this.billing.setBlocked(admin, businessUrn, true);
  }

  @Post('/:businessUrn/billing-unblock')
  @HttpCode(HttpStatus.OK)
  unblock(@GetAdmin() admin: AuthenticatedAdmin, @Param('businessUrn') businessUrn: string) {
    return this.billing.setBlocked(admin, businessUrn, false);
  }
}
