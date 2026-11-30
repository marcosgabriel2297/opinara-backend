import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { Payment, PaymentSchema } from '@packages/billing';
import { Campaign, CampaignSchema, QrRequest, QrRequestSchema, ScanEvent, ScanEventSchema } from '@packages/campaigns';
import { GoogleConnection, GoogleConnectionSchema } from '@packages/google';
import { Location, LocationSchema } from '@packages/locations';
import {
  LoyaltyEvent,
  LoyaltyEventSchema,
  LoyaltyMember,
  LoyaltyMemberSchema,
  LoyaltyProgram,
  LoyaltyProgramSchema,
} from '@packages/loyalty';
import { ReplySuggestionLimit, ReplySuggestionLimitSchema, Review, ReviewSchema } from '@packages/reviews';
import { SettingsModule } from '@packages/settings';

import * as Controllers from './controllers';
import { AdminGuard } from './guards';
import { Admin, AdminReviewsRepository, AdminSchema, AdminsRepository, AuditEvent, AuditEventSchema } from './models';
import * as Services from './services';

@Module({
  // `UsersRepository` y los modelos de `User` y `Business` llegan por `SharedModelsModule`, que es global.
  // El resto se registra aca para leerlo sin filtrar por negocio, que sus repositorios no permiten.
  imports: [
    MongooseModule.forFeature([
      { name: Admin.name, schema: AdminSchema },
      { name: AuditEvent.name, schema: AuditEventSchema },
      { name: Review.name, schema: ReviewSchema },
      { name: ReplySuggestionLimit.name, schema: ReplySuggestionLimitSchema },
      { name: Location.name, schema: LocationSchema },
      { name: Campaign.name, schema: CampaignSchema },
      { name: QrRequest.name, schema: QrRequestSchema },
      { name: Payment.name, schema: PaymentSchema },
      { name: ScanEvent.name, schema: ScanEventSchema },
      { name: GoogleConnection.name, schema: GoogleConnectionSchema },
      { name: LoyaltyProgram.name, schema: LoyaltyProgramSchema },
      { name: LoyaltyMember.name, schema: LoyaltyMemberSchema },
      { name: LoyaltyEvent.name, schema: LoyaltyEventSchema },
    ]),
    SettingsModule,
  ],
  controllers: [
    Controllers.Accounts,
    Controllers.Users,
    Controllers.Businesses,
    Controllers.Reports,
    Controllers.QrRequests,
    Controllers.Settings,
    Controllers.Suggestions,
  ],
  providers: [
    Services.Accounts,
    Services.Users,
    Services.Reports,
    Services.Stats,
    Services.Businesses,
    Services.Scans,
    Services.Loyalty,
    Services.LoyaltyMembers,
    Services.Audit,
    Services.Google,
    Services.QrRequests,
    Services.Settings,
    Services.Suggestions,
    Services.Billing,
    AdminsRepository,
    AdminReviewsRepository,
    AdminGuard,
  ],
})
export class AdminModule {}
