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

describe('Campañas y QR (integracion)', () => {
  let app: INestApplication;
  let connection: Connection;
  let close: () => Promise<void>;
  let owner: TestUser;
  let businessUrn: string;
  let businessSlug: string;
  let locationUrn: string;
  /** Sucursal sin link de Google: no puede usarse en campañas. */
  let sinLinkUrn: string;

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
    owner = await registerUser(app);
    const business = await createBusiness(app, owner, { name: `Cafe ${Date.now()}${Math.random()}` });
    businessUrn = business.urn;
    businessSlug = business.slug;

    const { body } = await request(app.getHttpServer())
      .post(`/api/businesses/${businessUrn}/google/connect`)
      .set('Authorization', owner.auth)
      .expect(201);
    await request(app.getHttpServer())
      .get('/api/auth/google/callback')
      .query({ code: 'codigo-valido', state: new URL(body.authorizationUrl).searchParams.get('state') ?? '' })
      .expect(200);

    // locations/555 tiene newReviewUri; locations/666 no.
    const imported = await request(app.getHttpServer())
      .post(`/api/businesses/${businessUrn}/google/locations/import`)
      .set('Authorization', owner.auth)
      .send({ accountName: 'accounts/111', locationNames: ['locations/555', 'locations/666'] })
      .expect(201);
    locationUrn = imported.body[0].urn;
    sinLinkUrn = imported.body[1].urn;
  });

  afterEach(async () => {
    await Promise.all(
      [
        'users',
        'businesses',
        'business_members',
        'google_connections',
        'oauth_states',
        'locations',
        'campaigns',
        'qr_requests',
        'admins',
        'sessions',
        'admin_audit_events',
      ].map((name) => connection.collection(name).deleteMany({})),
    );
  });

  const create = (payload: Record<string, unknown>, auth = owner.auth) =>
    request(app.getHttpServer())
      .post(`/api/businesses/${businessUrn}/campaigns`)
      .set('Authorization', auth)
      .send(payload);

  describe('creacion', () => {
    it('crea la campaña con contadores en cero y el QR ya pedido, sin QR ni link', async () => {
      const response = await create({ name: 'Mostrador Principal', locationUrn }).expect(201);

      expect(response.body).toMatchObject({
        name: 'Mostrador Principal',
        slug: 'mostrador-principal',
        locationUrn,
        status: 'ACTIVE',
        stats: { scans: 0, googleClicks: 0 },
        qrRequest: { status: 'PENDING' },
      });
      expect(response.body).not.toHaveProperty('targetUrl');
      expect(JSON.stringify(response.body)).not.toContain('/r/');
      expect(await connection.collection('qr_requests').countDocuments({ campaignUrn: response.body.urn })).toBe(1);
    });

    it('rechaza una location sin link de Google', async () => {
      const response = await create({ name: 'Sin Link', locationUrn: sinLinkUrn }).expect(400);

      expect(response.body.errorCode).toBe('LOCATION_NOT_REVIEWABLE');
    });

    it('rechaza una location de otro negocio', async () => {
      const ajeno = await registerUser(app);
      const otro = await createBusiness(app, ajeno, { name: 'Negocio Vecino' });

      await request(app.getHttpServer())
        .post(`/api/businesses/${otro.urn}/campaigns`)
        .set('Authorization', ajeno.auth)
        .send({ name: 'Robada', locationUrn })
        .expect(404);
    });

    it('el slug es unico dentro del negocio, incluso con altas concurrentes', async () => {
      await create({ name: 'Mostrador', locationUrn }).expect(201);
      const repetido = await create({ name: 'Mostrador', locationUrn }).expect(409);
      expect(repetido.body.errorCode).toBe('CAMPAIGN_SLUG_ALREADY_EXISTS');

      const concurrentes = await Promise.all([
        create({ name: 'Vidriera', locationUrn }),
        create({ name: 'Vidriera', locationUrn }),
        create({ name: 'Vidriera', locationUrn }),
      ]);
      expect(concurrentes.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    });

    it('el mismo slug puede repetirse en otro negocio', async () => {
      await create({ name: 'Mostrador', locationUrn }).expect(201);

      const otroDueno = await registerUser(app);
      const otro = await createBusiness(app, otroDueno, { name: 'Bar Vecino' });
      const { body } = await request(app.getHttpServer())
        .post(`/api/businesses/${otro.urn}/google/connect`)
        .set('Authorization', otroDueno.auth)
        .expect(201);
      await request(app.getHttpServer())
        .get('/api/auth/google/callback')
        .query({ code: 'codigo-valido', state: new URL(body.authorizationUrl).searchParams.get('state') ?? '' })
        .expect(200);
      const imported = await request(app.getHttpServer())
        .post(`/api/businesses/${otro.urn}/google/locations/import`)
        .set('Authorization', otroDueno.auth)
        .send({ accountName: 'accounts/111', locationNames: ['locations/555'] })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/businesses/${otro.urn}/campaigns`)
        .set('Authorization', otroDueno.auth)
        .send({ name: 'Mostrador', locationUrn: imported.body[0].urn })
        .expect(201);
    });

    it('pide un slug explicito cuando del nombre no sale ninguno', async () => {
      // Un nombre solo con emoji o simbolos no produce slug: el error tiene que decir eso,
      // no que el slug ya esta tomado.
      const soloEmoji = await create({ name: '🍕🍕🍕', locationUrn }).expect(400);
      expect(soloEmoji.body.errorCode).toBe('SLUG_NOT_DERIVABLE');

      // Con un slug explicito, el mismo nombre funciona.
      const conSlug = await create({ name: '🍕🍕🍕', locationUrn, slug: 'pizzeria' }).expect(201);
      expect(conSlug.body.slug).toBe('pizzeria');
    });

    it('normaliza acentos y simbolos al derivar el slug', async () => {
      const response = await create({ name: '  Café & Té — 2x1  ', locationUrn }).expect(201);

      expect(response.body).toMatchObject({ name: 'Café & Té — 2x1', slug: 'cafe-te-2x1' });
    });

    it('valida el payload', async () => {
      await create({ name: 'A', locationUrn }).expect(400);
      // El nombre se recorta antes de validar: no alcanza con mandar espacios.
      await create({ name: '   ', locationUrn }).expect(400);
      await create({ name: 'Valida', locationUrn: 'no-es-urn' }).expect(400);
      await create({ name: 'Valida', locationUrn, slug: 'Con Mayusculas' }).expect(400);
      await create({ name: 'Valida', locationUrn, status: 'ACTIVE' }).expect(400);
    });

    it('solo OWNER o ADMIN pueden crear campañas', async () => {
      const miembro = await registerUser(app);
      await connection.collection('business_members').insertOne({
        urn: 'urn:business-member:miembro-campanas',
        businessUrn,
        userUrn: miembro.urn,
        role: 'MEMBER',
        status: 'ACTIVE',
      });

      await create({ name: 'Del miembro', locationUrn }, miembro.auth).expect(403);
    });
  });

  describe('pedido de QR (comercio)', () => {
    const requestQr = (campaignUrn: string, auth = owner.auth, business = businessUrn) =>
      request(app.getHttpServer())
        .post(`/api/businesses/${business}/campaigns/${campaignUrn}/qr-request`)
        .set('Authorization', auth);

    it('el comercio ya no puede generar ni ver el QR', async () => {
      const campaign = await create({ name: 'Mostrador', locationUrn }).expect(201);

      await request(app.getHttpServer())
        .post(`/api/businesses/${businessUrn}/campaigns/${campaign.body.urn}/qr`)
        .set('Authorization', owner.auth)
        .expect(404);

      const detalle = await request(app.getHttpServer())
        .get(`/api/businesses/${businessUrn}/campaigns/${campaign.body.urn}`)
        .set('Authorization', owner.auth)
        .expect(200);
      expect(detalle.body).not.toHaveProperty('targetUrl');
      expect(detalle.body).not.toHaveProperty('pngDataUrl');
    });

    it('pedir de nuevo con uno abierto devuelve el mismo, aunque lleguen varios a la vez', async () => {
      const campaign = await create({ name: 'Mostrador', locationUrn }).expect(201);

      const respuestas = await Promise.all([
        requestQr(campaign.body.urn),
        requestQr(campaign.body.urn),
        requestQr(campaign.body.urn),
      ]);

      expect(respuestas.map((r) => r.status)).toEqual([201, 201, 201]);
      expect(new Set(respuestas.map((r) => r.body.qrRequest.urn))).toEqual(new Set([campaign.body.qrRequest.urn]));
      expect(await connection.collection('qr_requests').countDocuments({ campaignUrn: campaign.body.urn })).toBe(1);
    });

    it('una campaña sin pedido (anterior a esta funcion) lo puede pedir', async () => {
      const campaign = await create({ name: 'Mostrador', locationUrn }).expect(201);
      await connection.collection('qr_requests').deleteMany({});

      const sinPedido = await request(app.getHttpServer())
        .get(`/api/businesses/${businessUrn}/campaigns`)
        .set('Authorization', owner.auth)
        .expect(200);
      expect(sinPedido.body[0].qrRequest).toBeNull();

      const pedido = await requestQr(campaign.body.urn).expect(201);
      expect(pedido.body.qrRequest).toMatchObject({ status: 'PENDING' });
    });

    it('solo OWNER o ADMIN lo piden, y nunca sobre una campaña ajena', async () => {
      const campaign = await create({ name: 'Mostrador', locationUrn }).expect(201);
      const miembro = await registerUser(app);
      await connection.collection('business_members').insertOne({
        urn: 'urn:business-member:miembro-qr',
        businessUrn,
        userUrn: miembro.urn,
        role: 'MEMBER',
        status: 'ACTIVE',
      });
      await requestQr(campaign.body.urn, miembro.auth).expect(403);

      const ajeno = await registerUser(app);
      const otro = await createBusiness(app, ajeno, { name: 'Negocio Vecino' });
      await requestQr(campaign.body.urn, ajeno.auth, otro.urn).expect(404);
    });
  });

  describe('pedidos de QR (admin)', () => {
    let adminAuth: string;
    beforeEach(async () => {
      adminAuth = await createAdmin(app);
    });

    const admin = () => request(app.getHttpServer());
    const setStatus = (urn: string, status: string) =>
      admin().post(`/api/admin/qr-requests/${urn}/status`).set('Authorization', adminAuth).send({ status });

    it('el admin ve el pedido, descarga el QR y el comercio sigue el estado', async () => {
      const campaign = await create({ name: 'Mostrador', locationUrn }).expect(201);
      const requestUrn = campaign.body.qrRequest.urn;

      const resumen = await admin().get('/api/admin/qr-requests/summary').set('Authorization', adminAuth).expect(200);
      expect(resumen.body).toEqual({ PENDING: 1, IN_PROGRESS: 0, DELIVERED: 0 });

      const listado = await admin()
        .get('/api/admin/qr-requests')
        .query({ status: 'PENDING' })
        .set('Authorization', adminAuth)
        .expect(200);
      expect(listado.body).toMatchObject({ total: 1, page: 0 });
      expect(listado.body.items[0]).toMatchObject({
        urn: requestUrn,
        status: 'PENDING',
        business: { urn: businessUrn, slug: businessSlug },
        campaign: { urn: campaign.body.urn, name: 'Mostrador' },
        location: { urn: locationUrn },
        requestedBy: { urn: owner.urn },
      });

      const detalle = await admin()
        .get(`/api/admin/qr-requests/${requestUrn}`)
        .set('Authorization', adminAuth)
        .expect(200);
      expect(detalle.body.targetUrl).toBe(`https://app.opinara.test/r/${businessSlug}/mostrador`);
      expect(detalle.body.pngDataUrl).toMatch(/^data:image\/png;base64,/);

      await setStatus(requestUrn, 'IN_PROGRESS').expect(200);
      const enPreparacion = await request(app.getHttpServer())
        .get(`/api/businesses/${businessUrn}/campaigns/${campaign.body.urn}`)
        .set('Authorization', owner.auth)
        .expect(200);
      expect(enPreparacion.body.qrRequest).toMatchObject({ urn: requestUrn, status: 'IN_PROGRESS' });

      const entregado = await setStatus(requestUrn, 'DELIVERED').expect(200);
      expect(entregado.body.deliveredAt).not.toBeNull();

      expect(
        await connection.collection('admin_audit_events').countDocuments({ action: 'QR_REQUEST_STATUS_CHANGED' }),
      ).toBe(2);
      // Repetir el mismo estado no deja otro evento.
      await setStatus(requestUrn, 'DELIVERED').expect(200);
      expect(
        await connection.collection('admin_audit_events').countDocuments({ action: 'QR_REQUEST_STATUS_CHANGED' }),
      ).toBe(2);
    }, 20000);

    it('entregado, el comercio puede pedir una reimpresion; no se reabre el viejo si hay otro abierto', async () => {
      const campaign = await create({ name: 'Mostrador', locationUrn }).expect(201);
      const primero = campaign.body.qrRequest.urn;
      await setStatus(primero, 'DELIVERED').expect(200);

      const reimpresion = await request(app.getHttpServer())
        .post(`/api/businesses/${businessUrn}/campaigns/${campaign.body.urn}/qr-request`)
        .set('Authorization', owner.auth)
        .expect(201);
      expect(reimpresion.body.qrRequest.urn).not.toBe(primero);
      expect(reimpresion.body.qrRequest.status).toBe('PENDING');

      const reabrir = await setStatus(primero, 'PENDING').expect(409);
      expect(reabrir.body.errorCode).toBe('QR_REQUEST_ALREADY_OPEN');
    });

    it('valida el estado, responde 404 si no existe y exige token de admin', async () => {
      const campaign = await create({ name: 'Mostrador', locationUrn }).expect(201);

      await setStatus(campaign.body.qrRequest.urn, 'PERDIDO').expect(400);
      const inexistente = await setStatus('urn:qr-request:no-existe', 'DELIVERED').expect(404);
      expect(inexistente.body.errorCode).toBe('QR_REQUEST_NOT_FOUND');

      await admin().get('/api/admin/qr-requests').set('Authorization', owner.auth).expect(401);
    });
  });

  describe('listado', () => {
    it('solo devuelve las campañas del negocio', async () => {
      await create({ name: 'Mostrador', locationUrn }).expect(201);
      const ajeno = await registerUser(app);
      const otro = await createBusiness(app, ajeno, { name: 'Negocio Vecino' });

      const propias = await request(app.getHttpServer())
        .get(`/api/businesses/${businessUrn}/campaigns`)
        .set('Authorization', owner.auth)
        .expect(200);
      expect(propias.body).toHaveLength(1);

      const ajenas = await request(app.getHttpServer())
        .get(`/api/businesses/${otro.urn}/campaigns`)
        .set('Authorization', ajeno.auth)
        .expect(200);
      expect(ajenas.body).toHaveLength(0);
    });
  });
});
