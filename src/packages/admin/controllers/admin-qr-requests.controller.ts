import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';

import * as DTO from '../dtos';
import { AdminAuth, type AuthenticatedAdmin, GetAdmin } from '../guards';
import * as Services from '../services';

/** Pedidos de QR impreso de los comercios. */
@Controller('qr-requests')
@AdminAuth()
export class AdminQrRequestsController {
  constructor(private readonly service: Services.QrRequests) {}

  /** Cuántos hay en cada estado: alimenta las pestañas y el aviso del menú. */
  @Get('/summary')
  summary() {
    return this.service.summary();
  }

  @Get()
  list(@Query() query: DTO.ListQrRequests) {
    return this.service.list(query);
  }

  /** Con el QR en PNG y la URL que codifica. */
  @Get('/:qrRequestUrn')
  detail(@Param('qrRequestUrn') qrRequestUrn: string) {
    return this.service.detail(qrRequestUrn);
  }

  @Post('/:qrRequestUrn/status')
  @HttpCode(HttpStatus.OK)
  setStatus(
    @GetAdmin() admin: AuthenticatedAdmin,
    @Param('qrRequestUrn') qrRequestUrn: string,
    @Body() payload: DTO.SetQrRequestStatus,
  ) {
    return this.service.setStatus(admin, qrRequestUrn, payload.status);
  }
}
