import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

import config from '../config';
import { LoyaltyProgramStatus } from '../models';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Texto libre en el que cada `{...}` es una de las variables de `config.Reminders.Placeholders`. */
export const REMINDER_MESSAGE_PATTERN = new RegExp(`^(?:[^{}]|\\{(?:${config.Reminders.Placeholders.join('|')})\\})*$`);

export class LoyaltyMilestoneDto {
  /** El de un premio que ya existe, para editarlo sin perder quien lo canjeo. Uno nuevo va sin `id`. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  id?: string;

  /** Menos que los del premio final: eso lo valida el servicio, que conoce los dos. */
  @IsInt()
  @Min(1)
  @Max(config.Program.MaxStampsRequired - 1)
  stamps!: number;

  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  description!: string;

  @IsOptional()
  @IsBoolean()
  hidden?: boolean;
}

export class CreateLoyaltyProgramDto {
  /** Un programa por sucursal. */
  @IsString()
  @Matches(/^urn:location:[A-Za-z0-9-]{1,64}$/, { message: 'locationUrn must be a valid location urn' })
  locationUrn!: string;

  /** Va en la URL impresa (`/f/{negocio}/{slug}`). Si no viene, sale del nombre de la sucursal. */
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'slug must be lowercase alphanumeric words separated by dashes' })
  slug?: string;

  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  rewardDescription!: string;

  /** Premio sorpresa: el cliente no sabe cual es hasta alcanzarlo. */
  @IsOptional()
  @IsBoolean()
  rewardHidden?: boolean;

  /** Los premios intermedios, todos: reemplaza a los que haya. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(config.Program.MaxMilestones)
  @ArrayUnique((milestone: LoyaltyMilestoneDto) => milestone?.stamps, {
    message: 'milestones must have different stamps',
  })
  @ValidateNested({ each: true })
  @Type(() => LoyaltyMilestoneDto)
  milestones?: LoyaltyMilestoneDto[];

  @IsOptional()
  @IsInt()
  @Min(config.Program.MinStampsRequired)
  @Max(config.Program.MaxStampsRequired)
  stampsRequired?: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  terms?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(config.Program.MaxStampCooldownMinutes)
  stampCooldownMinutes?: number;
}

/** El slug y la sucursal no se cambian: el QR ya puede estar impreso. */
export class UpdateLoyaltyProgramDto {
  @IsOptional()
  @IsEnum(LoyaltyProgramStatus)
  status?: LoyaltyProgramStatus;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  rewardDescription?: string;

  /** Premio sorpresa: el cliente no sabe cual es hasta alcanzarlo. */
  @IsOptional()
  @IsBoolean()
  rewardHidden?: boolean;

  /** Los premios intermedios, todos: reemplaza a los que haya. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(config.Program.MaxMilestones)
  @ArrayUnique((milestone: LoyaltyMilestoneDto) => milestone?.stamps, {
    message: 'milestones must have different stamps',
  })
  @ValidateNested({ each: true })
  @Type(() => LoyaltyMilestoneDto)
  milestones?: LoyaltyMilestoneDto[];

  @IsOptional()
  @IsInt()
  @Min(config.Program.MinStampsRequired)
  @Max(config.Program.MaxStampsRequired)
  stampsRequired?: number;

  /** Vacio borra las condiciones. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  terms?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(config.Program.MaxStampCooldownMinutes)
  stampCooldownMinutes?: number;

  /** Plantilla del recordatorio por WhatsApp. Vacio vuelve al texto recomendado. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(config.Reminders.MessageMaxLength)
  @Matches(REMINDER_MESSAGE_PATTERN, {
    message: `reminderMessage can only use these placeholders: ${config.Reminders.Placeholders.map((name) => `{${name}}`).join(', ')}`,
  })
  reminderMessage?: string;

  @IsOptional()
  @IsInt()
  @Min(config.Reminders.MinInactiveDays)
  @Max(config.Reminders.MaxInactiveDays)
  inactiveDays?: number;

  /** Plantilla del "te extrañamos". Vacio vuelve al texto recomendado. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(config.Reminders.MessageMaxLength)
  @Matches(REMINDER_MESSAGE_PATTERN, {
    message: `inactiveReminderMessage can only use these placeholders: ${config.Reminders.Placeholders.map((name) => `{${name}}`).join(', ')}`,
  })
  inactiveReminderMessage?: string;
}
