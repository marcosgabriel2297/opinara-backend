import { timingSafeEqual } from 'crypto';

import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';

import SharedConfig from '@shared/config';

import { Errors } from '../errors';
import { Exceptions } from '../exceptions';

/** Header que agrega Cloudflare (Transform Rule) a todo lo que reenvia al backend. */
export const ORIGIN_AUTH_HEADER = 'x-origin-auth';

const sameSecret = (received: string, expected: string): boolean => {
  const a = Buffer.from(received, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
};

/**
 * Solo deja entrar lo que viene por Cloudflare.
 *
 * La API tambien responde en `opinara-api.onrender.com`, sin Cloudflare. Por ese camino hay un
 * proxy menos y, con `TRUST_PROXY=3`, Express toma como IP del cliente un valor de
 * `X-Forwarded-For` que escribe quien llama: el rate limit (login, admin, QR, sugerencias) se
 * saltea cambiando ese header en cada pedido. Con `ORIGIN_AUTH_SECRET` configurado, lo que no
 * trae el header secreto que agrega Cloudflare responde 403.
 *
 * Sin la variable no hace nada (desarrollo, tests, y el deploy previo a configurar Cloudflare).
 * El health check queda afuera: el cron que despierta el plan Free le pega a la URL de Render, y no
 * devuelve nada sensible.
 */
@Injectable()
export class OriginAuthMiddleware implements NestMiddleware {
  use(request: Request, _response: Response, next: NextFunction): void {
    const secret = SharedConfig.App.OriginAuthSecret;
    if (secret === undefined || this.isHealthCheck(request)) {
      next();
      return;
    }

    const received = request.headers[ORIGIN_AUTH_HEADER];
    if (typeof received !== 'string' || !sameSecret(received, secret)) {
      Exceptions.forbidden(Errors.FORBIDDEN);
    }

    next();
  }

  private isHealthCheck(request: Request): boolean {
    const path = request.originalUrl.split('?')[0];
    return request.method === 'GET' && path === `/${SharedConfig.App.Prefix}/health`;
  }
}
