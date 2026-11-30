import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import { BusinessAccess, GetBusiness, RequiresFeature } from '@shared/common/decorators';
import { Business } from '@shared/models/business';
import { Feature } from '@shared/models/enums/plan';

import config from '../config';
import * as DTO from '../dtos';
import * as Services from '../services';

@Controller('businesses/:businessUrn/locations/:locationUrn/reviews')
@RequiresFeature(Feature.REVIEWS)
export class ReviewsController {
  constructor(private readonly service: Services.Reviews) {}

  @Get()
  @BusinessAccess()
  findAll(
    @GetBusiness() business: Business,
    @Param('locationUrn') locationUrn: string,
    @Query() query: DTO.ListReviewsQuery,
  ) {
    return this.service.findAll(business.urn, locationUrn, query);
  }

  @Get('/:reviewUrn')
  @BusinessAccess()
  findOne(
    @GetBusiness() business: Business,
    @Param('locationUrn') locationUrn: string,
    @Param('reviewUrn') reviewUrn: string,
  ) {
    return this.service.findOne(business.urn, locationUrn, reviewUrn);
  }

  /** PUT y no POST: `updateReply` de Google crea la respuesta si no existe y la edita si ya esta. */
  @Put('/:reviewUrn/reply')
  @BusinessAccess()
  reply(
    @GetBusiness() business: Business,
    @Param('locationUrn') locationUrn: string,
    @Param('reviewUrn') reviewUrn: string,
    @Body() payload: DTO.ReplyReview,
  ) {
    return this.service.reply(business.urn, locationUrn, reviewUrn, payload);
  }

  /** Cuesta una llamada a un modelo: con tope propio, más bajo que el general. */
  @Post('/:reviewUrn/reply-suggestion')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: config.Suggestions.ThrottleLimit, ttl: 60_000 } })
  @BusinessAccess()
  suggestReply(
    @GetBusiness() business: Business,
    @Param('locationUrn') locationUrn: string,
    @Param('reviewUrn') reviewUrn: string,
  ) {
    return this.service.suggestReply(business, locationUrn, reviewUrn);
  }

  @Delete('/:reviewUrn/reply')
  @HttpCode(HttpStatus.NO_CONTENT)
  @BusinessAccess()
  deleteReply(
    @GetBusiness() business: Business,
    @Param('locationUrn') locationUrn: string,
    @Param('reviewUrn') reviewUrn: string,
  ) {
    return this.service.deleteReply(business.urn, locationUrn, reviewUrn);
  }
}

/** Las reseñas de todas las sucursales del negocio: la fila de respuesta y el resumen de "Hoy". */
@Controller('businesses/:businessUrn/reviews')
@RequiresFeature(Feature.REVIEWS)
export class BusinessReviewsController {
  constructor(private readonly service: Services.Reviews) {}

  @Get()
  @BusinessAccess()
  findAll(@GetBusiness() business: Business, @Query() query: DTO.ListBusinessReviewsQuery) {
    return this.service.findAllForBusiness(business.urn, query);
  }

  @Get('/summary')
  @BusinessAccess()
  summary(@GetBusiness() business: Business) {
    return this.service.summary(business.urn);
  }

  /**
   * La consulta liviana que la app repite sola: cuándo cambió la última reseña y en cuántos segundos
   * volver a preguntar (el intervalo del admin de día, cada 4 horas de madrugada). La app pide el
   * listado y el resumen solo si `lastChangeAt` se movió.
   */
  @Get('/changes')
  @BusinessAccess()
  changes(@GetBusiness() business: Business) {
    return this.service.changes(business);
  }
}
