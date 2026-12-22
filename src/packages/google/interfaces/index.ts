export interface AuthorizationRequest {
  authorizationUrl: string;
  expiresAt: Date;
}

/** Lo que arma el servicio: el nonce va a la cookie del navegador, nunca al cuerpo de la respuesta. */
export interface StartedAuthorization extends AuthorizationRequest {
  browserNonce: string;
}

export interface CallbackResult {
  businessUrn: string;
}
