import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, SortOrder } from 'mongoose';

import { Errors } from '@shared/common/errors';
import { Exceptions } from '@shared/common/exceptions';
import { Paginated, paginate } from '@shared/common/interfaces';
import { Business } from '@shared/models/business';
import { BusinessStatus } from '@shared/models/enums/business';
import { CampaignStatus, OPEN_QR_REQUEST_STATUSES, QrRequestStatus } from '@shared/models/enums/campaign';
import { User } from '@shared/models/user';
import { isDuplicateKeyError } from '@shared/utils';
import { Campaign, QrRequest, campaignTargetUrl, renderCampaignQr } from '@packages/campaigns';
import { Location } from '@packages/locations';

import * as DTO from '../dtos';
import { AuthenticatedAdmin } from '../guards';
import { AuditAction, AuditTargetType } from '../models';

import { AdminAuditService } from './admin-audit.service';

export interface AdminQrRequestRow {
  urn: string;
  status: QrRequestStatus;
  requestedAt: Date;
  statusChangedAt: Date;
  deliveredAt: Date | null;
  /** `logoUpdatedAt` versiona la URL pública del logo, que va en la hoja impresa. */
  business: { urn: string; name: string; slug: string; status: BusinessStatus; logoUpdatedAt: Date | null } | null;
  campaign: { urn: string; name: string; slug: string; status: CampaignStatus } | null;
  location: { urn: string; title: string; address: string | null } | null;
  requestedBy: { urn: string; name: string; email: string } | null;
}

export interface AdminQrRequestDetail extends AdminQrRequestRow {
  /** Lo que codifica el QR. `null` si se borró la campaña o el negocio. */
  targetUrl: string | null;
  /** PNG en base64, listo para armar las hojas de impresión. */
  pngDataUrl: string | null;
}

export type QrRequestSummary = Record<QrRequestStatus, number>;

/**
 * Pedidos de QR de todos los negocios. El comercio no ve su QR: lo pide, y acá el equipo lo
 * descarga, lo imprime y va marcando el estado, que el comercio ve en el detalle de la campaña.
 */
@Injectable()
export class AdminQrRequestsService {
  constructor(
    @InjectModel(QrRequest.name) private readonly requestModel: Model<QrRequest>,
    @InjectModel(Business.name) private readonly businessModel: Model<Business>,
    @InjectModel(Campaign.name) private readonly campaignModel: Model<Campaign>,
    @InjectModel(Location.name) private readonly locationModel: Model<Location>,
    @InjectModel(User.name) private readonly userModel: Model<User>,
    private readonly audit: AdminAuditService,
  ) {}

  async summary(): Promise<QrRequestSummary> {
    const counts = await this.requestModel
      .aggregate<{ _id: QrRequestStatus; count: number }>([{ $group: { _id: '$status', count: { $sum: 1 } } }])
      .exec();
    const summary: QrRequestSummary = {
      [QrRequestStatus.PENDING]: 0,
      [QrRequestStatus.IN_PROGRESS]: 0,
      [QrRequestStatus.DELIVERED]: 0,
    };
    for (const { _id, count } of counts) summary[_id] = count;
    return summary;
  }

  /** Los abiertos, del más viejo al más nuevo (se atienden en orden); los entregados, al revés. */
  async list(dto: DTO.ListQrRequests): Promise<Paginated<AdminQrRequestRow>> {
    const page = dto.page ?? 0;
    const limit = dto.limit ?? DTO.ADMIN_DEFAULT_PAGE_SIZE;
    const filter: FilterQuery<QrRequest> = dto.status ? { status: dto.status } : {};
    const open = dto.status !== undefined && (OPEN_QR_REQUEST_STATUSES as readonly string[]).includes(dto.status);
    const sort: Record<string, SortOrder> = { createdAt: open ? 1 : -1 };

    const [requests, total] = await Promise.all([
      this.requestModel
        .find(filter)
        .sort(sort)
        .skip(page * limit)
        .limit(limit)
        .lean<QrRequest[]>()
        .exec(),
      this.requestModel.countDocuments(filter).exec(),
    ]);

    return paginate(await this.toRows(requests), page, limit, total);
  }

  async detail(urn: string): Promise<AdminQrRequestDetail> {
    const request = await this.requestModel.findOne({ urn }).lean<QrRequest | null>().exec();
    if (!request) {
      Exceptions.notFound(Errors.QR_REQUEST_NOT_FOUND);
    }

    const [row] = await this.toRows([request]);
    const targetUrl = row.business && row.campaign ? campaignTargetUrl(row.business.slug, row.campaign.slug) : null;

    return { ...row, targetUrl, pngDataUrl: targetUrl ? await renderCampaignQr(targetUrl) : null };
  }

  /**
   * Cambia el estado. Se puede volver atrás (un error al marcar), salvo reabrir un entregado
   * cuando la campaña ya tiene otro pedido abierto. Repetir el mismo estado no deja otro evento.
   */
  async setStatus(admin: AuthenticatedAdmin, urn: string, status: QrRequestStatus): Promise<AdminQrRequestDetail> {
    const now = new Date();
    const update =
      status === QrRequestStatus.DELIVERED
        ? { $set: { status, statusChangedAt: now, deliveredAt: now } }
        : { $set: { status, statusChangedAt: now }, $unset: { deliveredAt: '' } };

    let previous: QrRequest | null;
    try {
      previous = await this.requestModel
        .findOneAndUpdate({ urn, status: { $ne: status } }, update, { new: false })
        .lean<QrRequest | null>()
        .exec();
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        Exceptions.conflict(Errors.QR_REQUEST_ALREADY_OPEN);
      }
      throw error;
    }

    if (previous) {
      const [row] = await this.toRows([previous]);
      await this.audit.record(admin, AuditAction.QR_REQUEST_STATUS_CHANGED, {
        type: AuditTargetType.QR_REQUEST,
        urn: previous.urn,
        label: `${row.business?.name ?? '?'} · ${row.campaign?.name ?? '?'}: ${previous.status} → ${status}`,
      });
    }

    // Sin cambio: o ya estaba así (devuelve el detalle) o no existe (`detail` responde 404).
    return this.detail(urn);
  }

  private async toRows(requests: QrRequest[]): Promise<AdminQrRequestRow[]> {
    const unique = (values: string[]) => [...new Set(values)];
    const [businesses, campaigns, locations, users] = await Promise.all([
      this.businessModel
        .find({ urn: { $in: unique(requests.map((r) => r.businessUrn)) } })
        .select('urn name slug status logoUpdatedAt')
        .lean<Pick<Business, 'urn' | 'name' | 'slug' | 'status' | 'logoUpdatedAt'>[]>()
        .exec(),
      this.campaignModel
        .find({ urn: { $in: unique(requests.map((r) => r.campaignUrn)) } })
        .select('urn name slug status')
        .lean<Pick<Campaign, 'urn' | 'name' | 'slug' | 'status'>[]>()
        .exec(),
      this.locationModel
        .find({ urn: { $in: unique(requests.map((r) => r.locationUrn)) } })
        .select('urn title address')
        .lean<Pick<Location, 'urn' | 'title' | 'address'>[]>()
        .exec(),
      this.userModel
        .find({ urn: { $in: unique(requests.map((r) => r.requestedByUserUrn)) } })
        .select('urn name email')
        .lean<Pick<User, 'urn' | 'name' | 'email'>[]>()
        .exec(),
    ]);
    const byUrn = <T extends { urn: string }>(items: T[]) => new Map(items.map((item) => [item.urn, item]));
    const [b, c, l, u] = [byUrn(businesses), byUrn(campaigns), byUrn(locations), byUrn(users)];

    return requests.map((request) => {
      const business = b.get(request.businessUrn);
      const campaign = c.get(request.campaignUrn);
      const location = l.get(request.locationUrn);
      const user = u.get(request.requestedByUserUrn);

      return {
        urn: request.urn,
        status: request.status,
        requestedAt: request.createdAt ?? request.statusChangedAt,
        statusChangedAt: request.statusChangedAt,
        deliveredAt: request.deliveredAt ?? null,
        business: business
          ? {
              urn: business.urn,
              name: business.name,
              slug: business.slug,
              status: business.status,
              logoUpdatedAt: business.logoUpdatedAt ?? null,
            }
          : null,
        campaign: campaign
          ? { urn: campaign.urn, name: campaign.name, slug: campaign.slug, status: campaign.status }
          : null,
        location: location ? { urn: location.urn, title: location.title, address: location.address ?? null } : null,
        requestedBy: user ? { urn: user.urn, name: user.name, email: user.email } : null,
      };
    });
  }
}
