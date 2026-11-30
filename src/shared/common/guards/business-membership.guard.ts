import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';

import {
  BUSINESS_ENTITY,
  Business,
  BusinessMember,
  BusinessMembersRepository,
  BusinessesRepository,
} from '@shared/models/business';
import { BusinessMemberRole, BusinessStatus } from '@shared/models/enums/business';
import { Feature, hasFeature } from '@shared/models/enums/plan';
import { Errors } from '../errors';
import { Exceptions } from '../exceptions';
import { AuthenticatedUser } from '../interfaces';
import { Urn } from '../urn';

export const BUSINESS_ROLES_KEY = 'business-roles';
export const BUSINESS_FEATURE_KEY = 'business-feature';
export const ALLOW_BILLING_BLOCKED_KEY = 'allow-billing-blocked';

export interface BusinessRequest extends Request {
  user?: AuthenticatedUser;
  membership?: BusinessMember;
  business?: Business;
}

/**
 * Autorizacion multi-tenant. Corre despues de `AuthGuard` y exige una membresia activa
 * del usuario en el `:businessUrn` de la ruta.
 *
 * Si no hay membresia responde 404 y no 403: un 403 confirmaria que ese business existe,
 * lo que permitiria enumerar negocios cambiando el id de la URL.
 */
@Injectable()
export class BusinessMembershipGuard implements CanActivate {
  constructor(
    private readonly membersRepository: BusinessMembersRepository,
    private readonly businessesRepository: BusinessesRepository,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<BusinessRequest>();

    if (!request.user) {
      return Exceptions.unauthorized(Errors.UNAUTHORIZED);
    }

    // Express puede entregar un array si el parametro llega repetido: solo se acepta un string.
    const param: unknown = request.params.businessUrn;
    if (typeof param !== 'string' || !Urn.isValid(param, BUSINESS_ENTITY)) {
      return Exceptions.notFound(Errors.BUSINESS_NOT_FOUND);
    }

    const [membership, business] = await Promise.all([
      this.membersRepository.findActiveMembership(param, request.user.urn),
      this.businessesRepository.one(param),
    ]);

    if (!membership || !business) {
      return Exceptions.notFound(Errors.BUSINESS_NOT_FOUND);
    }

    // El business existe y el usuario pertenece: si esta suspendido, 403 es informativo y correcto.
    if (business.status === BusinessStatus.SUSPENDED) {
      return Exceptions.forbidden(Errors.BUSINESS_SUSPENDED);
    }

    // Bloqueado por falta de pago: el equipo no usa el panel, salvo lo marcado con
    // `@AllowWhenBillingBlocked()` (ver sus pagos). Los QR y la tarjeta de sellos no pasan por acá.
    const allowBlocked = this.reflector.getAllAndOverride<boolean | undefined>(ALLOW_BILLING_BLOCKED_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (business.billingBlockedAt && allowBlocked !== true) {
      return Exceptions.forbidden(Errors.BUSINESS_BILLING_BLOCKED);
    }

    const roles = this.reflector.getAllAndOverride<BusinessMemberRole[] | undefined>(BUSINESS_ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // Ya sabemos que pertenece al business: si el rol no alcanza, 403 es la respuesta correcta.
    if (roles && roles.length > 0 && !roles.includes(membership.role)) {
      return Exceptions.forbidden(Errors.BUSINESS_FORBIDDEN);
    }

    // Tambien despues de confirmar la membresia: a un miembro no hay nada que ocultarle, y el 403
    // le dice al frontend que muestre "esto viene en otro plan" en lugar de un error.
    const feature = this.reflector.getAllAndOverride<Feature | undefined>(BUSINESS_FEATURE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (feature !== undefined && !hasFeature(business.plan, feature)) {
      return Exceptions.forbidden(Errors.PLAN_FEATURE_NOT_INCLUDED);
    }

    request.membership = membership;
    // Se adjunta para que los handlers no vuelvan a consultar el mismo documento.
    request.business = business;

    return true;
  }
}
