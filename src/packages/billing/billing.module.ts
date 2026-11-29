import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import * as Controllers from './controllers';
import { Payment, PaymentSchema, PaymentsRepository } from './models';
import * as Services from './services';

@Module({
  imports: [MongooseModule.forFeature([{ name: Payment.name, schema: PaymentSchema }])],
  controllers: [Controllers.Billing],
  providers: [Services.Billing, PaymentsRepository],
})
export class BillingModule {}
