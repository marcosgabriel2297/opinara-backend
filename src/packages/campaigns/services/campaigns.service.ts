import { Injectable, Logger } from '@nestjs/common';

import { Errors } from '@shared/common/errors';
import { Exceptions } from '@shared/common/exceptions';
import { AuthenticatedUser } from '@shared/common/interfaces';
import { Urn } from '@shared/common/urn';
import { Business } from '@shared/models/business';
import { CampaignStatus, QrRequestStatus } from '@shared/models/enums/campaign';
import { isDuplicateKeyError, slugify } from '@shared/utils';
import { LocationsService } from '@packages/locations';

import * as DTO from '../dtos';
import {
  CAMPAIGN_ENTITY,
  Campaign,
  CampaignsRepository,
  PublicCampaign,
  PublicQrRequest,
  QR_REQUEST_ENTITY,
  QrRequest,
  QrRequestsRepository,
  ScanEventsRepository,
} from '../models';
import { lastMondays } from './scan-weeks';

export interface ScansByWeek {
  /** Una entrada por semana, de la más vieja a la actual (lunes en la zona horaria del negocio). */
  weeks: { week: string; scans: number }[];
  /** Desde cuándo hay escaneos con fecha. Los anteriores están en el total pero no acá. */
  trackedSince: Date | null;
}

const DEFAULT_TIMEZONE = 'America/Argentina/Buenos_Aires';

@Injectable()
export class CampaignsService {
  private readonly logger = new Logger(CampaignsService.name);

  constructor(
    private readonly campaignsRepository: CampaignsRepository,
    private readonly qrRequestsRepository: QrRequestsRepository,
    private readonly scanEventsRepository: ScanEventsRepository,
    private readonly locationsService: LocationsService,
  ) {}

  /**
   * Escaneos por semana del negocio entero o de una campaña. Las semanas sin escaneos vienen en
   * 0: el gráfico no tiene que adivinar huecos.
   */
  async scansByWeek(business: Business, weeks: number, campaignUrn?: string): Promise<ScansByWeek> {
    if (campaignUrn !== undefined) {
      await this.getOwned(business.urn, campaignUrn);
    }

    const timezone = business.timezone ?? DEFAULT_TIMEZONE;
    const mondays = lastMondays(timezone, weeks);
    // Un día de margen antes del primer lunes: el filtro es por instante y la semana por zona.
    const since = new Date(Date.parse(`${mondays[0]}T00:00:00Z`) - 24 * 60 * 60 * 1000);

    const [counts, trackedSince] = await Promise.all([
      this.scanEventsRepository.weekly(business.urn, since, timezone, campaignUrn),
      this.scanEventsRepository.firstScanAt(business.urn, campaignUrn),
    ]);
    const byWeek = new Map(counts.map((count) => [count.week, count.scans]));

    return { weeks: mondays.map((week) => ({ week, scans: byWeek.get(week) ?? 0 })), trackedSince };
  }

  async create(business: Business, user: AuthenticatedUser, payload: DTO.CreateCampaign): Promise<PublicCampaign> {
    const location = await this.locationsService.getOwned(business.urn, payload.locationUrn);

    // Sin link de Google la campaña no tiene a donde mandar al cliente. Pasa con locations
    // sin verificar o sin Voice of Merchant.
    if (!location.newReviewUri) {
      Exceptions.badRequest(Errors.LOCATION_NOT_REVIEWABLE);
    }

    const slug = slugify(payload.slug ?? payload.name);

    // Si del nombre no sale un slug utilizable hay que pedir uno explicito, no reportar
    // un conflicto de unicidad que no existe.
    if (slug.length < 2) {
      Exceptions.badRequest(Errors.SLUG_NOT_DERIVABLE);
    }

    if (await this.campaignsRepository.findBySlug(business.urn, slug)) {
      Exceptions.conflict(Errors.CAMPAIGN_SLUG_ALREADY_EXISTS);
    }

    try {
      const campaign = await this.campaignsRepository.createOrUpdate({
        urn: Urn.createUUID(CAMPAIGN_ENTITY),
        businessUrn: business.urn,
        locationUrn: location.urn,
        name: payload.name.trim(),
        slug,
        status: CampaignStatus.ACTIVE,
        stats: { scans: 0, googleClicks: 0 },
        createdByUserUrn: user.urn,
      });

      // El QR no se muestra: crear la campaña ya es pedirlo. Si el pedido fallara, la campaña
      // queda igual y el comercio lo puede volver a pedir desde el detalle.
      const qrRequest = await this.openRequest(campaign, user).catch((error: unknown) => {
        this.logger.error(`No se pudo pedir el QR de ${campaign.urn}`, error instanceof Error ? error.stack : error);
        return null;
      });

      return this.toPublic(campaign, qrRequest);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        Exceptions.conflict(Errors.CAMPAIGN_SLUG_ALREADY_EXISTS);
      }

      throw error;
    }
  }

  async findAll(business: Business): Promise<PublicCampaign[]> {
    const campaigns = await this.campaignsRepository.findAllForBusiness(business.urn);
    const requests = await this.qrRequestsRepository.latestByCampaign(
      business.urn,
      campaigns.map((campaign) => campaign.urn),
    );

    return campaigns.map((campaign) => this.toPublic(campaign, requests.get(campaign.urn) ?? null));
  }

  async findOne(business: Business, urn: string): Promise<PublicCampaign> {
    const campaign = await this.getOwned(business.urn, urn);
    const requests = await this.qrRequestsRepository.latestByCampaign(business.urn, [campaign.urn]);

    return this.toPublic(campaign, requests.get(campaign.urn) ?? null);
  }

  /**
   * Pide el QR impreso: para las campañas anteriores a los pedidos o para una reimpresión. Si ya
   * hay uno pendiente o en preparación devuelve ese, sin crear otro.
   */
  async requestQr(business: Business, user: AuthenticatedUser, campaignUrn: string): Promise<PublicCampaign> {
    const campaign = await this.getOwned(business.urn, campaignUrn);

    return this.toPublic(campaign, await this.openRequest(campaign, user));
  }

  private async getOwned(businessUrn: string, urn: string): Promise<Campaign> {
    if (!Urn.isValid(urn, CAMPAIGN_ENTITY)) {
      Exceptions.notFound(Errors.CAMPAIGN_NOT_FOUND);
    }

    const campaign = await this.campaignsRepository.findForBusiness(businessUrn, urn);
    if (!campaign) {
      Exceptions.notFound(Errors.CAMPAIGN_NOT_FOUND);
    }

    return campaign;
  }

  /** El pedido abierto de la campaña, o uno nuevo. El índice único resuelve dos clics a la vez. */
  private async openRequest(campaign: Campaign, user: AuthenticatedUser): Promise<QrRequest> {
    const existing = await this.qrRequestsRepository.findOpen(campaign.businessUrn, campaign.urn);
    if (existing) return existing;

    try {
      return await this.qrRequestsRepository.createOrUpdate({
        urn: Urn.createUUID(QR_REQUEST_ENTITY),
        businessUrn: campaign.businessUrn,
        campaignUrn: campaign.urn,
        locationUrn: campaign.locationUrn,
        status: QrRequestStatus.PENDING,
        requestedByUserUrn: user.urn,
        statusChangedAt: new Date(),
      });
    } catch (error) {
      const raced = isDuplicateKeyError(error)
        ? await this.qrRequestsRepository.findOpen(campaign.businessUrn, campaign.urn)
        : null;
      if (raced) return raced;
      throw error;
    }
  }

  private toPublic(campaign: Campaign, qrRequest: QrRequest | null): PublicCampaign {
    return {
      urn: campaign.urn,
      name: campaign.name,
      slug: campaign.slug,
      locationUrn: campaign.locationUrn,
      status: campaign.status,
      // Campo por campo: las campañas viejas todavia tienen `feedbacks` guardado en la base.
      stats: { scans: campaign.stats.scans, googleClicks: campaign.stats.googleClicks },
      qrRequest: qrRequest ? toPublicQrRequest(qrRequest) : null,
      createdAt: campaign.createdAt,
    };
  }
}

const toPublicQrRequest = (request: QrRequest): PublicQrRequest => ({
  urn: request.urn,
  status: request.status,
  requestedAt: request.createdAt ?? request.statusChangedAt,
  statusChangedAt: request.statusChangedAt,
});
