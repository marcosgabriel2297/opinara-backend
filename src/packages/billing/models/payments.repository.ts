import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { DatabaseRepository } from '@shared/repositories';
import { Payment } from './payment.model';

@Injectable()
export class PaymentsRepository extends DatabaseRepository<Payment> {
  constructor(@InjectModel(Payment.name) model: Model<Payment>) {
    super(model);
  }

  /** Del más reciente al más viejo. */
  findAllForBusiness(businessUrn: string): Promise<Payment[]> {
    return this.find({ businessUrn }, { sort: { paidAt: -1, createdAt: -1 } });
  }
}
