import { Body, Controller, Get, Put } from '@nestjs/common';

import * as DTO from '../dtos';
import { AdminAuth, type AuthenticatedAdmin, GetAdmin } from '../guards';
import * as Services from '../services';

@Controller('settings')
@AdminAuth()
export class AdminSettingsController {
  constructor(private readonly service: Services.Settings) {}

  @Get()
  get() {
    return this.service.get();
  }

  @Put()
  update(@GetAdmin() admin: AuthenticatedAdmin, @Body() payload: DTO.UpdateSettings) {
    return this.service.update(admin, payload);
  }
}
