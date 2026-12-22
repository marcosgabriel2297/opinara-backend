import request from 'supertest';

import { TestApp, createTestApp } from '../../../../test/app.factory';
import { TEST_PASSWORD } from '../../../../test/helpers';
import { hashPassword } from '../password';
import { validate } from '../../config/env.validation';

const SECRET = 'un-secreto-de-cloudflare-con-mas-de-32-caracteres';

describe('Solo por Cloudflare (ORIGIN_AUTH_SECRET)', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await createTestApp({ ORIGIN_AUTH_SECRET: SECRET });
  });

  afterAll(async () => {
    delete process.env.ORIGIN_AUTH_SECRET;
    await testApp.close();
  });

  const http = () => request(testApp.app.getHttpServer());

  it('rechaza con 403 lo que llega sin el header de Cloudflare (el origen directo de Render)', async () => {
    const response = await http()
      .post('/api/auth/login')
      .set('X-Forwarded-For', '1.2.3.4')
      .send({ email: 'alguien@opinara.test', password: TEST_PASSWORD })
      .expect(403);

    expect(response.body.errorCode).toBe('FORBIDDEN');
  });

  it('rechaza un header con otro valor', async () => {
    await http().get('/api/auth/me').set('x-origin-auth', 'adivinado').expect(403);
    await http().get('/api/auth/me').set('x-origin-auth', `${SECRET}x`).expect(403);
  });

  it('deja pasar lo que trae el header correcto', async () => {
    // Sin token es 401: llego al guard, el middleware no lo freno.
    await http().get('/api/auth/me').set('x-origin-auth', SECRET).expect(401);
  });

  it('cubre tambien las rutas publicas (el QR y el callback de Google)', async () => {
    await http().get('/api/public/r/negocio/campana').expect(403);
    await http().get('/api/auth/google/callback').query({ code: 'c', state: 's' }).expect(403);
  });

  it('el health check sigue respondiendo sin el header: lo usa el cron que despierta a Render', async () => {
    await http().get('/api/health').expect(200);
    await http().post('/api/health').expect(403);
  });

  it('con el header, el login funciona normal', async () => {
    await testApp.connection.collection('users').insertOne({
      urn: 'urn:user:11111111-1111-1111-1111-111111111111',
      email: 'duena@opinara.test',
      name: 'Dueña',
      password: await hashPassword(TEST_PASSWORD),
      status: 'ACTIVE',
      mustChangePassword: false,
    });

    const response = await http()
      .post('/api/auth/login')
      .set('x-origin-auth', SECRET)
      .send({ email: 'duena@opinara.test', password: TEST_PASSWORD })
      .expect(200);

    expect(response.body.accessToken).toEqual(expect.any(String));
  });
});

describe('ORIGIN_AUTH_SECRET al arrancar', () => {
  const base = {
    DATABASE_URI: 'mongodb://localhost/x',
    JWT_SECRET_KEY: 'x',
    TOKEN_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
  };

  it('no arranca con un secreto corto', () => {
    expect(() => validate({ ...base, ORIGIN_AUTH_SECRET: 'corto' })).toThrow(/ORIGIN_AUTH_SECRET/);
  });

  it('arranca sin el secreto (desarrollo) o con uno largo', () => {
    expect(() => validate(base)).not.toThrow();
    expect(() => validate({ ...base, ORIGIN_AUTH_SECRET: SECRET })).not.toThrow();
  });
});
