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
import { REVIEWS_REFRESH, nextReviewsCheckSeconds, secondsOfDay } from './refresh-schedule';

const AR = 'America/Argentina/Buenos_Aires';
/** Una hora de Buenos Aires (UTC-3, sin horario de verano) como instante. */
const ar = (time: string) => new Date(`2026-11-30T${time}-03:00`);
const HOUR = 3600;

describe('Cada cuánto la app pregunta por reseñas nuevas', () => {
  it('de 7:00 a 23:30 usa el intervalo configurado', () => {
    expect(nextReviewsCheckSeconds(ar('07:00:00'), AR, 60)).toBe(60);
    expect(nextReviewsCheckSeconds(ar('13:45:10'), AR, 120)).toBe(120);
    expect(nextReviewsCheckSeconds(ar('23:29:59'), AR, 30)).toBe(30);
  });

  it('de madrugada pregunta cada 4 horas, sin importar la configuración', () => {
    expect(nextReviewsCheckSeconds(ar('23:30:00'), AR, 30)).toBe(4 * HOUR);
    expect(nextReviewsCheckSeconds(ar('01:00:00'), AR, 30)).toBe(4 * HOUR);
  });

  it('si faltan menos de 4 horas para las 7:00, la próxima cae justo a las 7:00', () => {
    expect(nextReviewsCheckSeconds(ar('03:30:00'), AR, 30)).toBe(3.5 * HOUR);
    expect(nextReviewsCheckSeconds(ar('06:59:30'), AR, 30)).toBe(30);
  });

  it('usa la hora del negocio, no la del servidor', () => {
    // 12:00 UTC: en Buenos Aires son las 9:00 (de día); en Tokio, las 21:00 (de día); en
    // Auckland, la 1:00 del día siguiente (madrugada).
    const noonUtc = new Date('2026-11-30T12:00:00Z');
    expect(nextReviewsCheckSeconds(noonUtc, AR, 60)).toBe(60);
    expect(nextReviewsCheckSeconds(noonUtc, 'Pacific/Auckland', 60)).toBe(4 * HOUR);
  });

  it('una zona horaria inválida cae a la de Argentina', () => {
    expect(secondsOfDay(ar('08:30:00'), 'Marte/Olympus')).toBe(8.5 * HOUR);
    expect(secondsOfDay(ar('08:30:00'), undefined)).toBe(8.5 * HOUR);
  });
});

describe('Cambios de reseñas y su configuración (integracion)', () => {
  let app: INestApplication;
  let connection: Connection;
  let close: () => Promise<void>;
  let owner: TestUser;
  let stranger: TestUser;
  let adminAuth: string;
  let businessUrn: string;
  let counter = 0;

  beforeAll(async () => {
    ({ app, connection, close } = await createTestApp({}, [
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
    stranger = await registerUser(app);
    businessUrn = (await createBusiness(app, owner, { name: `Cafe ${Date.now()}${Math.random()}` })).urn;
  });

  afterEach(async () => {
    // La configuración se guarda unos segundos en memoria: se vuelve al valor por defecto por la
    // API (así se limpia también esa copia) antes de borrar el admin.
    await request(app.getHttpServer())
      .put('/api/admin/settings')
      .set('Authorization', adminAuth)
      .send({ reviewsRefreshSeconds: REVIEWS_REFRESH.DEFAULT_SECONDS })
      .expect(200);
    await Promise.all(
      [
        'users',
        'admins',
        'sessions',
        'businesses',
        'business_members',
        'reviews',
        'platform_settings',
        'admin_audit_events',
      ].map((name) => connection.collection(name).deleteMany({})),
    );
  });

  const http = () => request(app.getHttpServer());
  const changes = (auth = owner.auth) =>
    http().get(`/api/businesses/${businessUrn}/reviews/changes`).set('Authorization', auth);
  const settings = (payload?: Record<string, unknown>) =>
    payload === undefined
      ? http().get('/api/admin/settings').set('Authorization', adminAuth)
      : http().put('/api/admin/settings').set('Authorization', adminAuth).send(payload);
  const insertReview = (updatedAt: Date, extra: Record<string, unknown> = {}) => {
    counter += 1;
    return connection.collection('reviews').insertOne({
      urn: `urn:review:${String(counter)}`,
      businessUrn,
      locationUrn: 'urn:location:1',
      googleReviewId: `g-${String(counter)}`,
      starRating: 5,
      googleCreateTime: updatedAt,
      googleUpdateTime: updatedAt,
      createdAt: updatedAt,
      updatedAt,
      ...extra,
    });
  };
  const expectedNext = (configured: number) => nextReviewsCheckSeconds(new Date(), undefined, configured);

  it('sin reseñas: no hay cambios y dice cuándo volver a preguntar', async () => {
    const response = await changes().expect(200);

    expect(response.body).toEqual({
      lastChangeAt: null,
      nextCheckInSeconds: expectedNext(REVIEWS_REFRESH.DEFAULT_SECONDS),
    });
  });

  it('devuelve la última reseña tocada, incluidas las borradas', async () => {
    await insertReview(new Date('2026-11-01T10:00:00Z'));
    await insertReview(new Date('2026-11-20T10:00:00Z'), { deletedAt: new Date('2026-11-20T10:00:00Z') });
    // De otro negocio: no cuenta.
    await connection.collection('reviews').insertOne({
      urn: 'urn:review:ajena',
      businessUrn: 'urn:business:otro',
      locationUrn: 'urn:location:2',
      googleReviewId: 'g-ajena',
      updatedAt: new Date('2026-11-29T10:00:00Z'),
    });

    const response = await changes().expect(200);
    expect(response.body.lastChangeAt).toBe('2026-11-20T10:00:00.000Z');
  });

  it('a quien no es del negocio le responde 404', async () => {
    await changes(stranger.auth).expect(404);
    await http().get(`/api/businesses/${businessUrn}/reviews/changes`).expect(401);
  });

  it('el admin cambia el intervalo; la app lo usa en la próxima consulta y queda en la auditoría', async () => {
    const before = await settings().expect(200);
    expect(before.body).toEqual({
      reviewsRefreshSeconds: REVIEWS_REFRESH.DEFAULT_SECONDS,
      updatedAt: null,
      reviewsRefresh: {
        minSeconds: 15,
        maxSeconds: 3600,
        defaultSeconds: 60,
        nightSeconds: 4 * HOUR,
        dayStart: '07:00',
        dayEnd: '23:30',
      },
    });

    const after = await settings({ reviewsRefreshSeconds: 120 }).expect(200);
    expect(after.body.reviewsRefreshSeconds).toBe(120);
    expect((await changes().expect(200)).body.nextCheckInSeconds).toBe(expectedNext(120));

    // Guardar lo mismo no deja otro evento.
    await settings({ reviewsRefreshSeconds: 120 }).expect(200);
    const audit = await connection
      .collection('admin_audit_events')
      .find({ action: 'PLATFORM_SETTINGS_CHANGED' })
      .toArray();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ targetType: 'PLATFORM', targetLabel: expect.stringContaining('cada 120 s') });
  });

  it('rechaza intervalos fuera de rango o no enteros', async () => {
    await settings({ reviewsRefreshSeconds: 10 }).expect(400);
    await settings({ reviewsRefreshSeconds: 3601 }).expect(400);
    await settings({ reviewsRefreshSeconds: 30.5 }).expect(400);
    await settings({}).expect(400);
  });

  it('solo un admin ve y cambia la configuración', async () => {
    await http().get('/api/admin/settings').set('Authorization', owner.auth).expect(401);
    await http().put('/api/admin/settings').send({ reviewsRefreshSeconds: 30 }).expect(401);
  });
});
