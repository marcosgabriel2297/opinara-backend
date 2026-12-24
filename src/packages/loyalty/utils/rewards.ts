import type { LoyaltyMember } from '../models/loyalty-member.model';
import type { LoyaltyProgram } from '../models/loyalty-program.model';

/** Lo que lee el cliente en lugar de un premio sorpresa que todavia no alcanzo. */
export const HIDDEN_REWARD_LABEL = 'una sorpresa';

export enum LoyaltyRewardStatus {
  /** Le faltan sellos. */
  PENDING = 'PENDING',
  /** Lo puede pedir en la caja. */
  AVAILABLE = 'AVAILABLE',
  /** Ya se lo llevo en esta vuelta de la tarjeta. Solo los intermedios: canjear el final empieza otra. */
  CLAIMED = 'CLAIMED',
}

/** Un premio de la tarjeta, como lo ve el local: siempre con su descripcion de verdad. */
export interface LoyaltyReward {
  /** `null` en el premio final. */
  milestoneId: string | null;
  /** Con cuantos sellos se alcanza. */
  stamps: number;
  description: string;
  /** Es sorpresa: el cliente no sabe cual es hasta alcanzarlo. */
  hidden: boolean;
  status: LoyaltyRewardStatus;
}

/** El mismo premio como lo ve el cliente: `hidden` dice si todavia no se le revelo. */
export type ClientLoyaltyReward = Omit<LoyaltyReward, 'milestoneId'>;

type RewardProgram = Pick<LoyaltyProgram, 'stampsRequired' | 'rewardDescription' | 'rewardHidden' | 'milestones'>;
type RewardMember = Pick<LoyaltyMember, 'stamps' | 'claimedMilestones'>;

/** Los premios de la tarjeta en orden: los intermedios y, al final, el de completarla. */
export function rewardsOf(program: RewardProgram, member: RewardMember = { stamps: 0 }): LoyaltyReward[] {
  const claimed = new Set(member.claimedMilestones ?? []);
  const reached = (stamps: number) =>
    member.stamps >= stamps ? LoyaltyRewardStatus.AVAILABLE : LoyaltyRewardStatus.PENDING;

  return [
    ...(program.milestones ?? []).map((milestone) => ({
      milestoneId: milestone.id,
      stamps: milestone.stamps,
      description: milestone.description,
      hidden: milestone.hidden,
      status: claimed.has(milestone.id) ? LoyaltyRewardStatus.CLAIMED : reached(milestone.stamps),
    })),
    {
      milestoneId: null,
      stamps: program.stampsRequired,
      description: program.rewardDescription,
      hidden: program.rewardHidden ?? false,
      status: reached(program.stampsRequired),
    },
  ];
}

/**
 * Lo unico que puede salir hacia el cliente (tarjeta, alta, mails y WhatsApp): un
 * premio sorpresa va sin su descripcion hasta que lo alcanza. Taparlo solo en la pantalla no
 * alcanza: se leeria en la respuesta.
 */
export function clientReward(reward: LoyaltyReward): ClientLoyaltyReward {
  const hidden = reward.hidden && reward.status === LoyaltyRewardStatus.PENDING;
  return {
    stamps: reward.stamps,
    description: hidden ? HIDDEN_REWARD_LABEL : reward.description,
    hidden,
    status: reward.status,
  };
}

export const availableRewards = <T extends { status: LoyaltyRewardStatus }>(rewards: T[]): T[] =>
  rewards.filter((reward) => reward.status === LoyaltyRewardStatus.AVAILABLE);

/** El proximo premio que le falta alcanzar con esos sellos, si queda alguno. */
export const nextReward = <T extends { stamps: number }>(rewards: T[], stamps: number): T | undefined =>
  rewards.find((reward) => reward.stamps > stamps);

/** "Con 5 sellos: un cafe · Con 10 sellos: una sorpresa", para quien todavia no tiene sellos. */
export const rewardsLine = (program: RewardProgram): string =>
  rewardsOf(program)
    .map(clientReward)
    .map(({ stamps, description }) => `Con ${stamps === 1 ? '1 sello' : `${String(stamps)} sellos`}: ${description}`)
    .join(' · ');
