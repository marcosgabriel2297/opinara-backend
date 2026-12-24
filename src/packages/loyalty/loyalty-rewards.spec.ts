import { INestApplication } from '@nestjs/common';
import { Connection } from 'mongoose';
import request from 'supertest';

import { MAILER } from '@shared/common/mailer';
import { createTestApp } from '../../../test/app.factory';
import { TestUser, createBusiness, registerUser } from '../../../test/helpers';
import { FakeMailer } from '../../../test/mailer.fake';

const CENTRO = 'urn:location:ffffffff-0000-4000-8000-000000000001';
const TOKEN_HEADER = 'X-Loyalty-Card-Token';
const DAY_MS = 24 * 60 * 60 * 1000;
const COLLECTIONS = [
  'users',
  'sessions',
  'businesses',
  'business_members',
  'locations',
  'loyalty_programs',
  'loyalty_members',
  'loyalty_events',
];

/** 15 sellos: un cafe a los 5, algo sorpresa a los 10 y un desayuno sorpresa al completarla. */
const PROGRAM = {
  locationUrn: CENTRO,
  stampsRequired: 15,
  rewardDescription: 'Un desayuno',
  rewardHidden: true,
  milestones: [
    { stamps: 10, description: 'Una torta', hidden: true },
    { stamps: 5, description: 'Un café' },
  ],
};

interface Program {
  urn: string;
  slug: string;
  milestones: { id: string; stamps: number; description: string; hidden: boolean }[];
}

describe('Fidelizacion: premios intermedios y sorpresa (integracion)', () => {
  let app: INestApplication;
  let connection: Connection;
  let close: () => Promise<void>;
  const mailer = new FakeMailer();
  let owner: TestUser;
  let business: { urn: string; slug: string };

  beforeAll(async () => {
    ({ app, connection, close } = await createTestApp({ PUBLIC_APP_BASE_URL: 'https://app.opinara.test' }, [
      { token: MAILER, value: mailer },
    ]));
  }, 120000);

  afterAll(async () => {
    await close();
  });

  beforeEach(async () => {
    mailer.sent.length = 0;
    owner = await registerUser(app);
    business = await createBusiness(app, owner, { name: `Café ${Date.now()}${Math.random()}` });
    await connection.collection('businesses').updateOne({ urn: business.urn }, { $set: { plan: 'REVIEWS_LOYALTY' } });
    await connection.collection('locations').insertOne({
      urn: CENTRO,
      businessUrn: business.urn,
      title: 'Sucursal Centro',
      isActive: true,
      googleAccountName: 'accounts/manual',
      googleLocationName: `locations/${CENTRO}`,
      googleLocationId: CENTRO,
      hasVoiceOfMerchant: false,
      source: 'MANUAL',
    });
  });

  afterEach(async () => {
    await Promise.all(COLLECTIONS.map((name) => connection.collection(name).deleteMany({})));
  });

  const http = () => request(app.getHttpServer());
  const base = () => `/api/businesses/${business.urn}/loyalty`;
  const createProgram = (payload: Record<string, unknown> = {}) =>
    http()
      .post(`${base()}/programs`)
      .set('Authorization', owner.auth)
      .send({ ...PROGRAM, ...payload });
  const patchProgram = (urn: string, payload: Record<string, unknown>) =>
    http().patch(`${base()}/programs/${urn}`).set('Authorization', owner.auth).send(payload);
  const getCard = (token: string) => http().get('/api/public/loyalty/card').set(TOKEN_HEADER, token).expect(200);
  const stamp = (programUrn: string, code: string) =>
    http().post(`${base()}/programs/${programUrn}/members/${code}/stamps`).set('Authorization', owner.auth);
  const redeem = (programUrn: string, code: string, milestoneId?: string) =>
    http()
      .post(`${base()}/programs/${programUrn}/members/${code}/redemptions`)
      .set('Authorization', owner.auth)
      .send(milestoneId === undefined ? undefined : { milestoneId });
  const undo = (eventUrn: string) => http().post(`${base()}/events/${eventUrn}/undo`).set('Authorization', owner.auth);
  const setStamps = (code: string, stamps: number, lastStampAt: Date | null = null) =>
    connection.collection('loyalty_members').updateOne({ memberCode: code }, { $set: { stamps, lastStampAt } });

  const setup = async (payload: Record<string, unknown> = {}) => {
    const program = (await createProgram(payload).expect(201)).body as Program;
    const { body } = await http()
      .post(`/api/public/loyalty/${business.slug}/${program.slug}/members`)
      .send({ name: 'Ana', phone: '11 2345-6789', email: 'ana@mail.test', acceptTerms: true })
      .expect(201);
    const token = body.cardToken as string;
    const code = (await getCard(token)).body.member.memberCode as string;
    const [cafe, torta] = program.milestones.map((milestone) => milestone.id);
    return { program, token, code, cafe: cafe ?? '', torta: torta ?? '' };
  };

  describe('configuracion', () => {
    it('guarda los intermedios ordenados y con id; sin pedirlos, no hay ninguno ni es sorpresa', async () => {
      const { body } = await createProgram().expect(201);
      expect(body).toMatchObject({
        rewardHidden: true,
        milestones: [
          { id: expect.any(String), stamps: 5, description: 'Un café', hidden: false },
          { id: expect.any(String), stamps: 10, description: 'Una torta', hidden: true },
        ],
      });

      // Como los programas creados antes de esta funcionalidad.
      await connection
        .collection('loyalty_programs')
        .updateOne({ urn: body.urn }, { $unset: { milestones: '', rewardHidden: '' } });
      const old = await http().get(`${base()}/programs/${body.urn}`).set('Authorization', owner.auth).expect(200);
      expect(old.body).toMatchObject({ rewardHidden: false, milestones: [] });
    });

    it('rechaza intermedios que no van antes del final, repetidos o invalidos', async () => {
      const late = await createProgram({ milestones: [{ stamps: 15, description: 'Tarde' }] }).expect(400);
      expect(late.body.errorCode).toBe('LOYALTY_INVALID_MILESTONES');
      const twice = [
        { stamps: 5, description: 'Uno' },
        { stamps: 5, description: 'Otro' },
      ];
      await createProgram({ milestones: twice }).expect(400);
      await createProgram({ milestones: [{ stamps: 0, description: 'Cero' }] }).expect(400);
      await createProgram({ milestones: [{ stamps: 5, description: 'x' }] }).expect(400);
      await createProgram({ milestones: [null] }).expect(400);

      const { body } = await createProgram().expect(201);
      const shorter = await patchProgram(body.urn, { stampsRequired: 10 }).expect(400);
      expect(shorter.body.errorCode).toBe('LOYALTY_INVALID_MILESTONES');
      await patchProgram(body.urn, { stampsRequired: 10, milestones: [] }).expect(200);
    });

    it('editar un intermedio conserva su id, asi no se canjea dos veces', async () => {
      const { program, code, cafe } = await setup();
      await setStamps(code, 6);
      await redeem(program.urn, code, cafe).expect(201);

      const { body } = await patchProgram(program.urn, {
        milestones: [
          { id: cafe, stamps: 6, description: 'Un té', hidden: false },
          { id: 'inventado', stamps: 9, description: 'Un jugo' },
        ],
      }).expect(200);

      expect(body.milestones[0]).toEqual({ id: cafe, stamps: 6, description: 'Un té', hidden: false });
      expect(body.milestones[1].id).not.toBe('inventado');
      expect((await redeem(program.urn, code, cafe).expect(409)).body.errorCode).toBe('LOYALTY_REWARD_ALREADY_CLAIMED');
    });
  });

  describe('premio sorpresa', () => {
    it('el cliente no lo recibe por ningun lado hasta alcanzarlo', async () => {
      const { program, token, code } = await setup();
      const secret = /torta|desayuno/i;

      const signup = await http().get(`/api/public/loyalty/${business.slug}/${program.slug}`).expect(200);
      expect(JSON.stringify(signup.body)).not.toMatch(secret);
      expect(signup.body.program).toMatchObject({
        rewardDescription: 'una sorpresa',
        rewards: [
          { stamps: 5, description: 'Un café', hidden: false, status: 'PENDING' },
          { stamps: 10, description: 'una sorpresa', hidden: true, status: 'PENDING' },
          { stamps: 15, description: 'una sorpresa', hidden: true, status: 'PENDING' },
        ],
      });

      const welcome = await mailer.lastTo('ana@mail.test');
      expect(welcome?.text).toContain('Con 5 sellos: Un café · Con 10 sellos: una sorpresa');
      expect(JSON.stringify(welcome)).not.toMatch(secret);

      await setStamps(code, 9, new Date(Date.now() - 2 * DAY_MS));
      expect(JSON.stringify((await getCard(token)).body)).not.toMatch(secret);
      const reminders = await http().get(`${base()}/reminders`).set('Authorization', owner.auth).expect(200);
      expect(reminders.body.items[0]).toMatchObject({ reason: 'NEAR_REWARD', missingStamps: 1 });
      expect(reminders.body.items[0].message).toContain('para tu premio: una sorpresa');

      // La caja si sabe que tiene que entregar.
      const staff = await http().get(`${base()}/members/${code}`).set('Authorization', owner.auth).expect(200);
      expect(staff.body.rewards[1]).toMatchObject({ description: 'Una torta', hidden: true, status: 'PENDING' });
    });

    it('se revela al alcanzarlo, en la tarjeta y en el mail; el final sigue tapado', async () => {
      const { program, token, code } = await setup();
      await setStamps(code, 9);

      const { body } = await stamp(program.urn, code).expect(201);
      expect(body).toMatchObject({ rewardReached: false, reachedReward: { stamps: 10, description: 'Una torta' } });

      const card = await getCard(token);
      expect(card.body.program.rewards).toMatchObject([
        { stamps: 5, status: 'AVAILABLE' },
        { stamps: 10, description: 'Una torta', hidden: false, status: 'AVAILABLE' },
        { stamps: 15, description: 'una sorpresa', hidden: true, status: 'PENDING' },
      ]);
      expect(card.body.program.rewardDescription).toBe('una sorpresa');
      const mail = await mailer.lastTo('ana@mail.test');
      expect(mail?.text).toContain('llegaste a los 10 sellos');
      expect(mail?.text).toContain('Tu premio: Una torta');

      await setStamps(code, 14);
      const last = await stamp(program.urn, code).expect(201);
      expect(last.body).toMatchObject({ rewardReached: true, reachedReward: { milestoneId: null } });
      expect((await getCard(token)).body.program.rewardDescription).toBe('Un desayuno');
      expect((await mailer.lastTo('ana@mail.test'))?.text).toContain('completaste los 15 sellos');
    });
  });

  describe('canjes', () => {
    it('un intermedio no gasta sellos y se canjea una vez, aunque lo pidan dos cajas', async () => {
      const { program, code, cafe, torta } = await setup();
      expect((await redeem(program.urn, code, cafe).expect(409)).body.errorCode).toBe('LOYALTY_NOT_ENOUGH_STAMPS');
      expect((await redeem(program.urn, code, 'otro').expect(404)).body.errorCode).toBe('LOYALTY_REWARD_NOT_FOUND');
      await setStamps(code, 5);

      const responses = await Promise.all([redeem(program.urn, code, cafe), redeem(program.urn, code, cafe)]);
      expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
      const done = responses.find((response) => response.status === 201);
      expect(done?.body).toMatchObject({
        member: { stamps: 5, totalRedemptions: 1, rewards: [{ status: 'CLAIMED' }, {}, { status: 'PENDING' }] },
        event: { type: 'REDEMPTION', amount: 0 },
      });
      expect((await redeem(program.urn, code, torta).expect(409)).body.errorCode).toBe('LOYALTY_NOT_ENOUGH_STAMPS');

      const undone = await undo(done?.body.event.urn as string).expect(200);
      expect(undone.body).toMatchObject({ stamps: 5, totalRedemptions: 0, rewards: [{ status: 'AVAILABLE' }, {}, {}] });
    });

    it('el final va despues de los intermedios, y empieza otra vuelta con todos de nuevo', async () => {
      const { program, code, cafe, torta } = await setup();
      await setStamps(code, 21);
      await redeem(program.urn, code, cafe).expect(201);

      const early = await redeem(program.urn, code).expect(409);
      expect(early.body.errorCode).toBe('LOYALTY_PENDING_REWARDS');

      await redeem(program.urn, code, torta).expect(201);
      const { body } = await redeem(program.urn, code).expect(201);
      expect(body).toMatchObject({
        event: { amount: 15 },
        // Los 6 que sobraron ya alcanzan para el primero de la vuelta nueva.
        member: { stamps: 6, totalRedemptions: 3, rewards: [{ status: 'AVAILABLE' }, { status: 'PENDING' }, {}] },
      });

      const undone = await undo(body.event.urn as string).expect(200);
      expect(undone.body).toMatchObject({
        stamps: 21,
        rewards: [{ status: 'CLAIMED' }, { status: 'CLAIMED' }, { status: 'AVAILABLE' }],
      });
    });

    it('volver a sumar un sello corregido no festeja de nuevo un premio ya canjeado', async () => {
      const { program, code, cafe } = await setup();
      await setStamps(code, 5);
      await redeem(program.urn, code, cafe).expect(201);
      await setStamps(code, 4);
      mailer.sent.length = 0;

      expect((await stamp(program.urn, code).expect(201)).body.reachedReward).toBeNull();
      expect(mailer.sent).toHaveLength(0);
    });
  });

  it('recuerda el proximo premio, no solo el final', async () => {
    const { code } = await setup();
    const reminders = () => http().get(`${base()}/reminders`).set('Authorization', owner.auth).expect(200);

    await setStamps(code, 3, new Date(Date.now() - 2 * DAY_MS));
    expect((await reminders()).body.items[0]).toMatchObject({ reason: 'NEAR_REWARD', missingStamps: 2 });
    await setStamps(code, 6, new Date(Date.now() - 2 * DAY_MS));
    expect((await reminders()).body.total).toBe(0);
    await setStamps(code, 6, new Date(Date.now() - 25 * DAY_MS));
    expect((await reminders()).body.items[0]).toMatchObject({ reason: 'INACTIVE', missingStamps: 4 });
  });
});
