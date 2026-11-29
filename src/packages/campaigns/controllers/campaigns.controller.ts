import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';

import { BusinessAccess, GetBusiness, GetUser, RequiresFeature } from '@shared/common/decorators';
import { AuthenticatedUser } from '@shared/common/interfaces';
import { Business } from '@shared/models/business';
import { Feature } from '@shared/models/enums/plan';
import { BusinessMemberRole } from '@shared/models/enums/business';

import * as DTO from '../dtos';
import * as Services from '../services';

@Controller('businesses/:businessUrn/campaigns')
@RequiresFeature(Feature.REVIEWS)
export class CampaignsController {
  constructor(private readonly service: Services.Campaigns) {}

  @Post()
  @BusinessAccess(BusinessMemberRole.OWNER, BusinessMemberRole.ADMIN)
  create(@GetBusiness() business: Business, @GetUser() user: AuthenticatedUser, @Body() payload: DTO.CreateCampaign) {
    return this.service.create(business, user, payload);
  }

  @Get()
  @BusinessAccess()
  findAll(@GetBusiness() business: Business) {
    return this.service.findAll(business);
  }

  @Get('/:campaignUrn')
  @BusinessAccess()
  findOne(@GetBusiness() business: Business, @Param('campaignUrn') campaignUrn: string) {
    return this.service.findOne(business, campaignUrn);
  }

  @Get('/:campaignUrn/scans')
  @BusinessAccess()
  scans(@GetBusiness() business: Business, @Param('campaignUrn') campaignUrn: string, @Query() query: DTO.ScansQuery) {
    return this.service.scansByWeek(business, query.weeks ?? DTO.DEFAULT_SCAN_WEEKS, campaignUrn);
  }

  /** Pide el QR impreso (o una reimpresión). El QR en sí nunca llega al comercio. */
  @Post('/:campaignUrn/qr-request')
  @BusinessAccess(BusinessMemberRole.OWNER, BusinessMemberRole.ADMIN)
  requestQr(
    @GetBusiness() business: Business,
    @GetUser() user: AuthenticatedUser,
    @Param('campaignUrn') campaignUrn: string,
  ) {
    return this.service.requestQr(business, user, campaignUrn);
  }
}

/** Los escaneos de todas las campañas del negocio, por semana. */
@Controller('businesses/:businessUrn/scans')
@RequiresFeature(Feature.REVIEWS)
export class BusinessScansController {
  constructor(private readonly service: Services.Campaigns) {}

  @Get()
  @BusinessAccess()
  scans(@GetBusiness() business: Business, @Query() query: DTO.ScansQuery) {
    return this.service.scansByWeek(business, query.weeks ?? DTO.DEFAULT_SCAN_WEEKS);
  }
}
