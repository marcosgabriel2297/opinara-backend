import { toDataURL } from 'qrcode';

import config from '../config';

/** La URL que codifica el QR de una campaña. Ya hay QR impresos con este formato: no cambiarlo. */
export const campaignTargetUrl = (businessSlug: string, campaignSlug: string): string =>
  `${config.PublicAppBaseUrl}/r/${businessSlug}/${campaignSlug}`;

/** El PNG del QR, en base64. Solo lo pide el admin: el comercio no recibe el QR. */
export const renderCampaignQr = (targetUrl: string): Promise<string> =>
  toDataURL(targetUrl, {
    errorCorrectionLevel: config.Qr.ErrorCorrectionLevel,
    width: config.Qr.Width,
    margin: config.Qr.Margin,
  });
