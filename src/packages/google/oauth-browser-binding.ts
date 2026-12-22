import { CookieOptions, Request, Response } from 'express';

import SharedConfig from '@shared/config';
import { isProduction } from '@shared/environment';

import config from './config';

/**
 * Liga el flujo OAuth al navegador que lo inicio.
 *
 * El `state` solo prueba que el flujo lo empezamos nosotros, no *quien* vuelve de Google: sin esto,
 * un comercio podia mandarle su link de consentimiento a otro y, si el otro autorizaba, sus tokens
 * de Google quedaban guardados en el negocio del primero. Al iniciar se deja un nonce en una cookie
 * `HttpOnly` que solo viaja al callback; el callback exige que coincida con el hash guardado junto
 * al `state`. El link reenviado llega desde otro navegador, sin esa cookie, y se rechaza.
 *
 * `SameSite=Lax` alcanza: la vuelta desde Google es una navegacion GET de primer nivel, y el
 * frontend (`app.`) y la API (`api.`) son el mismo sitio, asi que la cookie que deja el `fetch`
 * del frontend no es de terceros.
 */
export const OAUTH_BROWSER_COOKIE = 'opinara_google_oauth';

const callbackPath = (): string => `/${SharedConfig.App.Prefix}/auth/google/callback`;

const cookieOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: isProduction(),
  sameSite: 'lax',
  path: callbackPath(),
});

export function setOAuthBrowserCookie(response: Response, nonce: string): void {
  response.cookie(OAUTH_BROWSER_COOKIE, nonce, { ...cookieOptions(), maxAge: config.State.TtlSeconds * 1000 });
}

export function clearOAuthBrowserCookie(response: Response): void {
  response.clearCookie(OAUTH_BROWSER_COOKIE, cookieOptions());
}

/** El nonce de la cookie, si vino. Sin `cookie-parser`: es la unica cookie que lee la API. */
export function readOAuthBrowserCookie(request: Request): string | undefined {
  const header = request.headers.cookie;
  if (typeof header !== 'string') return undefined;

  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() !== OAUTH_BROWSER_COOKIE) continue;

    const value = part.slice(separator + 1).trim();
    return value.length > 0 && value.length <= 128 ? value : undefined;
  }

  return undefined;
}
