import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { OPEN_QR_REQUEST_STATUSES } from '@shared/models/enums/campaign';
import { DatabaseRepository } from '@shared/repositories';
import { QrRequest } from './qr-request.model';

@Injectable()
export class QrRequestsRepository extends DatabaseRepository<QrRequest> {
  constructor(@InjectModel(QrRequest.name) model: Model<QrRequest>) {
    super(model);
  }

  findOpen(businessUrn: string, campaignUrn: string): Promise<QrRequest | null> {
    return this.findOne({ businessUrn, campaignUrn, status: { $in: [...OPEN_QR_REQUEST_STATUSES] } });
  }

  /** El pedido más reciente de cada campaña del negocio. */
  async latestByCampaign(businessUrn: string, campaignUrns: string[]): Promise<Map<string, QrRequest>> {
    const requests = await this.find({ businessUrn, campaignUrn: { $in: campaignUrns } }, { sort: { createdAt: -1 } });
    const latest = new Map<string, QrRequest>();
    for (const request of requests) {
      if (!latest.has(request.campaignUrn)) latest.set(request.campaignUrn, request);
    }
    return latest;
  }
}
