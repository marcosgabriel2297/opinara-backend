import { Controller, Get } from '@nestjs/common';

import { AdminAuth } from '../guards';
import * as Services from '../services';

@Controller('reply-suggestions')
@AdminAuth()
export class AdminSuggestionsController {
  constructor(private readonly service: Services.Suggestions) {}

  @Get('/status')
  status() {
    return this.service.status();
  }
}
