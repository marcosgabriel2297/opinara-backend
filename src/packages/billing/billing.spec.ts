import { INestApplication } from '@nestjs/common';
import { Connection } from 'mongoose';
import request from 'supertest';

import {
  GOOGLE_ACCOUNTS_ADAPTER,
  GOOGLE_LOCATIONS_ADAPTER,
  GOOGLE_OAUTH_ADAPTER,
  GOOGLE_REVIEWS_ADAPTER,
} from '@shared/integrations/google/exports';
import { createTestApp } from '../../../test/app.factory';
import {
  FakeGoogleAccountsAdapter,
  FakeGoogleLocationsAdapter,
  FakeGoogleOAuthAdapter,
  FakeGoogleReviewsAdapter,
} from '../../../test/google.fakes';
import { TestUser, createAdmin, createBusiness, registerUser } from '../../../test/helpers';
import { todayIn } from './services/billing-status';

const DAY = 24 * 60 * 60 * 1000;
const day = (offset: number) => todayIn(undefined, new Date(Date.now() + offset * DAY));

describe('Pagos y bloqueo por falta de pago (integracion)', () => {
  let app: INestApplication;
  let connection: Connection;
  let close: () => Promise<void>;
  let owner: TestUser;
  let member: TestUser;
  let adminAuth: string;
  let businessUrn: string;
  let businessSlug: string;

  beforeAll(async () => {
    ({ app, connection, close } = await createTestApp({ PUBLIC_APP_BASE_URL: 'https://app.opinara.test' }, [
      { token: GOOGLE_OAUTH_ADAPTER, value: new FakeGoogleOAuthAdapter() },
      { token: GOOGLE_ACCOUNTS_ADAPTER, value: new FakeGoogleAccountsAdapter() },
      { token: GOOGLE_LOCATIONS_ADAPTER, value: new FakeGoogleLocationsAdapter() },
      { token: GOOGLE_REVIEWS_ADAPTER, value: new FakeGoogleReviewsAdapter() },
    ]));
  }, 120000);

  afterAll(async () => {
    await close();
  });

  beforeEach(async () => {
    adminAuth = await createAdmin(app);
    owner = await registerUser(app);
    member = await registerUser(app);
    const business = await createBusiness(app, owner, { name: `Cafe ${Date.now()}${Math.random()}` });
    businessUrn = business.urn;
    businessSlug = business.slug;
    await connection.collection('business_members').insertOne({
      urn: `urn:business-member:${Math.random()}`,
      businessUrn,
      userUrn: member.urn,
      role: 'MEMBER',
      status: 'ACTIVE',
    });
  });

  afterEach(async () => {
    await Promise.all(
      [
        'users',
        'admins',
        'sessions',
        'businesses',
        'business_members',
        'payments',
        'admin_audit_events',
        'google_connections',
        'oauth_states',
        'locations',
        'campaigns',
        'qr_requests',
        'scan_events',
      ].map((name) => connection.collection(name).deleteMany({})),
    );
  });

  const http = () => request(app.getHttpServer());
  const billing = (auth = owner.auth) =>
    http().get(`/api/businesses/${businessUrn}/billing`).set('Authorization', auth);
  const recordPayment = (payload: Record<string, unknown>) =>
    http().post(`/api/admin/businesses/${businessUrn}/payments`).set('Authorization', adminAuth).send(payload);
  const block = (action: 'billing-block' | 'billing-unblock') =>
    http().post(`/api/admin/businesses/${businessUrn}/${action}`).set('Authorization', adminAuth);
  const audits = (action: string) => connection.collection('admin_audit_events').countDocuments({ action });

  it('sin pagos: no está al día ni bloqueado', async () => {
    const response = await billing().expect(200);

    expect(response.body).toEqual({ paidUntil: null, upToDate: false, blocked: false, blockedAt: null, payments: [] });
  });

  it('el admin carga pagos; todo el equipo ve el historial y si está al día', async () => {
    await recordPayment({ paidAt: day(-40), amount: 30000, paidUntil: day(-10), note: 'Transferencia' }).expect(201);
    const vencido = await billing().expect(200);
    expect(vencido.body).toMatchObject({ paidUntil: day(-10), upToDate: false });

    const detalle = await recordPayment({ paidAt: day(-10), amount: 30000.5, paidUntil: day(20) }).expect(201);
    expect(detalle.body.billing).toMatchObject({ paidUntil: day(20), upToDate: true, blocked: false });
    expect(detalle.body.payments).toHaveLength(2);

    const response = await billing(member.auth).expect(200);
    expect(response.body.upToDate).toBe(true);
    expect(response.body.payments).toEqual([
      { urn: expect.any(String), paidAt: day(-10), amount: 30000.5, paidUntil: day(20), note: null },
      { urn: expect.any(String), paidAt: day(-40), amount: 30000, paidUntil: day(-10), note: 'Transferencia' },
    ]);
    expect(await audits('PAYMENT_RECORDED')).toBe(2);
  });

  it('valida el pago', async () => {
    const periodo = await recordPayment({ paidAt: day(0), amount: 1000, paidUntil: day(-1) }).expect(400);
    expect(periodo.body.errorCode).toBe('PAYMENT_INVALID_PERIOD');

    await recordPayment({ paidAt: '5/12/2026', amount: 1000, paidUntil: day(30) }).expect(400);
    await recordPayment({ paidAt: day(0), amount: -1, paidUntil: day(30) }).expect(400);
    await recordPayment({ paidAt: day(0), paidUntil: day(30) }).expect(400);
    await http()
      .post('/api/admin/businesses/urn:business:no-existe/payments')
      .set('Authorization', adminAuth)
      .send({ paidAt: day(0), amount: 1, paidUntil: day(1) })
      .expect(404);
  });

  it('borrar un pago recalcula hasta cuándo está pago', async () => {
    await recordPayment({ paidAt: day(-40), amount: 1, paidUntil: day(-10) }).expect(201);
    const ultimo = await recordPayment({ paidAt: day(-10), amount: 1, paidUntil: day(20) }).expect(201);
    const urn = ultimo.body.payments.find((payment: { paidUntil: string }) => payment.paidUntil === day(20)).urn;

    const response = await http()
      .delete(`/api/admin/businesses/${businessUrn}/payments/${urn}`)
      .set('Authorization', adminAuth)
      .expect(200);
    expect(response.body.billing).toMatchObject({ paidUntil: day(-10), upToDate: false });

    await http()
      .delete(`/api/admin/businesses/${businessUrn}/payments/${urn}`)
      .set('Authorization', adminAuth)
      .expect(404);
    expect(await audits('PAYMENT_DELETED')).toBe(1);
  });

  it('bloqueado: el equipo no entra al panel, pero ve sus pagos y que está bloqueado', async () => {
    await block('billing-block').expect(200);

    const panel = await http()
      .get(`/api/businesses/${businessUrn}/campaigns`)
      .set('Authorization', owner.auth)
      .expect(403);
    expect(panel.body.errorCode).toBe('BUSINESS_BILLING_BLOCKED');
    await http().get(`/api/businesses/${businessUrn}/members`).set('Authorization', member.auth).expect(403);

    const negocios = await http().get('/api/businesses').set('Authorization', owner.auth).expect(200);
    expect(negocios.body.find((item: { urn: string }) => item.urn === businessUrn).billingBlocked).toBe(true);

    const pagos = await billing(member.auth).expect(200);
    expect(pagos.body).toMatchObject({ blocked: true, blockedAt: expect.any(String) });

    // Repetir no deja otro evento; desbloquear devuelve el acceso.
    await block('billing-block').expect(200);
    expect(await audits('BUSINESS_BILLING_BLOCKED')).toBe(1);
    await block('billing-unblock').expect(200);
    await http().get(`/api/businesses/${businessUrn}/campaigns`).set('Authorization', owner.auth).expect(200);
    expect(await audits('BUSINESS_BILLING_UNBLOCKED')).toBe(1);
  });

  it('bloqueado: el QR impreso da 404 y no cuenta el escaneo; al desbloquear vuelve a Google', async () => {
    const { body } = await http()
      .post(`/api/businesses/${businessUrn}/google/connect`)
      .set('Authorization', owner.auth)
      .expect(201);
    await http()
      .get('/api/auth/google/callback')
      .query({ code: 'codigo-valido', state: new URL(body.authorizationUrl).searchParams.get('state') ?? '' })
      .expect(200);
    const imported = await http()
      .post(`/api/businesses/${businessUrn}/google/locations/import`)
      .set('Authorization', owner.auth)
      .send({ accountName: 'accounts/111', locationNames: ['locations/555'] })
      .expect(201);
    await http()
      .post(`/api/businesses/${businessUrn}/campaigns`)
      .set('Authorization', owner.auth)
      .send({ name: 'Mostrador', locationUrn: imported.body[0].urn })
      .expect(201);

    await block('billing-block').expect(200);

    const bloqueado = await http().get(`/api/public/r/${businessSlug}/mostrador`).expect(404);
    expect(bloqueado.headers['content-type']).toContain('text/html');
    expect(bloqueado.headers['cache-control']).toBe('no-store');
    expect(bloqueado.text).toContain('Este código no está disponible');
    const campaign = await connection.collection('campaigns').findOne({ businessUrn });
    expect(campaign?.stats.scans).toBe(0);
    expect(await connection.collection('scan_events').countDocuments({ businessUrn })).toBe(0);

    await block('billing-unblock').expect(200);
    const scan = await http().get(`/api/public/r/${businessSlug}/mostrador`).expect(302);
    expect(scan.headers.location).toContain('search.google.com');
  }, 20000);

  it('el admin filtra negocios al día, vencidos y bloqueados', async () => {
    const otro = await createBusiness(app, owner, { name: `Otro ${Date.now()}` });
    await recordPayment({ paidAt: day(-1), amount: 1, paidUntil: day(30) }).expect(201);
    await http().post(`/api/admin/businesses/${otro.urn}/billing-block`).set('Authorization', adminAuth).expect(200);

    const list = (billingFilter: string) =>
      http().get('/api/admin/businesses').query({ billing: billingFilter }).set('Authorization', adminAuth).expect(200);

    expect((await list('up_to_date')).body.items.map((item: { urn: string }) => item.urn)).toEqual([businessUrn]);
    expect((await list('overdue')).body.items.map((item: { urn: string }) => item.urn)).toEqual([otro.urn]);
    const bloqueados = (await list('blocked')).body.items;
    expect(bloqueados.map((item: { urn: string }) => item.urn)).toEqual([otro.urn]);
    expect(bloqueados[0].billing).toMatchObject({ blocked: true, upToDate: false, paidUntil: null });
  });

  it('solo un admin carga pagos o bloquea', async () => {
    await http()
      .post(`/api/admin/businesses/${businessUrn}/payments`)
      .set('Authorization', owner.auth)
      .send({ paidAt: day(0), amount: 1, paidUntil: day(1) })
      .expect(401);
    await http()
      .post(`/api/admin/businesses/${businessUrn}/billing-block`)
      .set('Authorization', owner.auth)
      .expect(401);
  });

  it('un usuario ajeno no ve los pagos (404)', async () => {
    const ajeno = await registerUser(app);
    await billing(ajeno.auth).expect(404);
  });
});
