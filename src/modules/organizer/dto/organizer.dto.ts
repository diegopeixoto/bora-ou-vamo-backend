import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  CampaignChannel,
  CouponType,
  BibAssignmentMode,
  EventModality,
  EventStatus,
  EventVisibility,
  KycStatus,
  LotStatus,
  OrgMemberRole,
  PaymentStatus,
  PayoutStatus,
  RegistrationStatus,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Max,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PaginationMetaDto } from '../../../common/dto/api-response.dto';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { IsStorageUrl } from '../../../common/decorators/is-storage-url.decorator';

export class CreateOrganizationDto {
  @ApiProperty({ example: 'Produtora Bora Run' })
  @IsString()
  name!: string;

  @ApiProperty({ example: '12.345.678/0001-90' })
  @IsString()
  cnpj!: string;

  @ApiProperty({ example: 'contato@borarun.com' })
  @IsEmail()
  email!: string;

  @ApiPropertyOptional({ example: '+5511999990000' })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional({ example: 'https://borarun.com' })
  @IsOptional()
  @IsString()
  site?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;
}

export class UpdateOrganizationDto extends PartialType(CreateOrganizationDto) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  logoUrl?: string;
}

export class OrganizationDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  cnpj!: string;

  @ApiProperty()
  email!: string;

  @ApiPropertyOptional({ nullable: true })
  phone!: string | null;

  @ApiPropertyOptional({ nullable: true })
  site!: string | null;

  @ApiPropertyOptional({ nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ nullable: true })
  logoUrl!: string | null;

  @ApiProperty({ enum: KycStatus })
  kycStatus!: KycStatus;

  @ApiPropertyOptional({ nullable: true })
  verifiedAt!: string | null;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;
}

export class SubmitKycDocumentDto {
  @ApiProperty({ example: 'contrato' })
  @IsString()
  @MinLength(2)
  type!: string;

  @ApiPropertyOptional({ example: 'contrato-social.pdf' })
  @IsOptional()
  @IsString()
  fileName?: string;

  @ApiProperty({ example: 'https://cdn.example.com/kyc/contrato.pdf' })
  @IsString()
  @MinLength(3)
  @IsStorageUrl()
  url!: string;
}

export class SubmitKycDto {
  @ApiPropertyOptional({
    type: [String],
    description: 'Compatibilidade: URLs simples no primeiro envio',
    example: ['https://cdn.example.com/kyc/contrato.pdf'],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @IsStorageUrl({ each: true })
  documentUrls?: string[];

  @ApiPropertyOptional({
    type: [SubmitKycDocumentDto],
    description: 'Documentos estruturados (preferido no reenvio)',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SubmitKycDocumentDto)
  documents?: SubmitKycDocumentDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class KycRejectedDocumentResponseDto {
  @ApiProperty({ example: 'selfie' })
  type!: string;

  @ApiProperty({ example: 'Selfie com o documento' })
  label!: string;

  @ApiProperty({ example: 'Rosto e documento não aparecem nítidos' })
  reason!: string;
}

export class KycDocumentResponseDto {
  @ApiProperty({ example: 'contrato' })
  type!: string;

  @ApiProperty({ example: 'Contrato social ou MEI' })
  label!: string;

  @ApiProperty({ example: 'contrato-social.pdf' })
  fileName!: string;

  @ApiPropertyOptional({ nullable: true })
  url!: string | null;

  @ApiProperty({ example: 'image' })
  kind!: 'image' | 'pdf' | 'other';
}

export class KycStatusResponseDto {
  @ApiProperty({ enum: KycStatus })
  status!: KycStatus;

  @ApiPropertyOptional({ nullable: true })
  verifiedAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  rejectionReason!: string | null;

  @ApiProperty({ type: [KycRejectedDocumentResponseDto] })
  rejectedDocuments!: KycRejectedDocumentResponseDto[];

  @ApiProperty({ type: [KycDocumentResponseDto] })
  documents!: KycDocumentResponseDto[];
}

export class OrgMemberDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty({ example: 'Ana Produtora' })
  name!: string;

  @ApiProperty({ example: 'ana@borarun.com' })
  email!: string;

  @ApiProperty({ enum: OrgMemberRole })
  role!: OrgMemberRole;

  @ApiPropertyOptional({ nullable: true })
  avatarUrl!: string | null;

  @ApiProperty()
  createdAt!: string;
}

export class InviteMemberDto {
  @ApiProperty({ example: 'ops@borarun.com' })
  @IsEmail()
  email!: string;

  @ApiProperty({ enum: OrgMemberRole, example: OrgMemberRole.CHECK_IN })
  @IsEnum(OrgMemberRole)
  role!: OrgMemberRole;
}

export class UpdateMemberDto {
  @ApiProperty({ enum: OrgMemberRole })
  @IsEnum(OrgMemberRole)
  role!: OrgMemberRole;
}

export class BankAccountDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Nubank' })
  bankName!: string;

  @ApiProperty({ example: '0001' })
  agency!: string;

  @ApiProperty({ example: '12345678' })
  accountNumber!: string;

  @ApiPropertyOptional({ nullable: true })
  accountDigit!: string | null;

  @ApiProperty({ example: 'Produtora Bora Run LTDA' })
  holderName!: string;

  @ApiProperty({ example: '12.345.678/0001-90' })
  holderDocument!: string;
}

export class UpdateBankAccountDto {
  @ApiProperty()
  @IsString()
  bankName!: string;

  @ApiProperty()
  @IsString()
  agency!: string;

  @ApiProperty()
  @IsString()
  accountNumber!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  accountDigit?: string;

  @ApiProperty()
  @IsString()
  holderName!: string;

  @ApiProperty()
  @IsString()
  holderDocument!: string;
}

export class OrganizerEventDistanceInputDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Omitir ao criar' })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiProperty({ example: '10K' })
  @IsString()
  label!: string;

  @ApiPropertyOptional({ example: 10 })
  @IsOptional()
  @IsNumber()
  distanceKm?: number;

  @ApiProperty({ example: 12900 })
  @IsInt()
  @Min(0)
  priceCents!: number;

  @ApiPropertyOptional({ example: 500 })
  @IsOptional()
  @IsInt()
  @Min(0)
  totalVacancies?: number;

  @ApiPropertyOptional({
    description: 'Pontos de referência a cada 1 km [{ km, name, lat, lng }]',
    type: 'array',
    items: {
      type: 'object',
      properties: {
        km: { type: 'number' },
        name: { type: 'string' },
        lat: { type: 'number' },
        lng: { type: 'number' },
      },
    },
  })
  @IsOptional()
  @IsArray()
  waypoints?: Array<{ km: number; name: string; lat: number; lng: number }>;

  @ApiPropertyOptional({
    description: 'Polyline do trajeto [{ lat, lng }]',
    type: 'array',
    items: {
      type: 'object',
      properties: {
        lat: { type: 'number' },
        lng: { type: 'number' },
      },
    },
  })
  @IsOptional()
  @IsArray()
  coordinates?: Array<{ lat: number; lng: number }>;
}

export class OrganizerEventLotInputDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  number!: number;

  @ApiPropertyOptional({ example: '1º lote' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiProperty({ example: 9900 })
  @IsInt()
  @Min(0)
  priceCents!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  totalVacancies?: number;

  @ApiPropertyOptional({ enum: LotStatus })
  @IsOptional()
  @IsEnum(LotStatus)
  status?: LotStatus;
}

export class CreateOrganizerEventDto {
  @ApiProperty({ example: 'Corrida Noturna SP' })
  @IsString()
  title!: string;

  @ApiPropertyOptional({ example: 'corrida-noturna-sp' })
  @IsOptional()
  @IsString()
  slug?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ enum: EventModality })
  @IsEnum(EventModality)
  modality!: EventModality;

  @ApiPropertyOptional({ enum: EventVisibility, default: EventVisibility.PUBLIC })
  @IsOptional()
  @IsEnum(EventVisibility)
  visibility?: EventVisibility;

  @ApiProperty({ example: '2026-09-15T12:00:00.000Z' })
  @IsDateString()
  startsAt!: string;

  @ApiPropertyOptional({ example: '19:00' })
  @IsOptional()
  @IsString()
  startTime?: string;

  @ApiProperty({ example: 'São Paulo' })
  @IsString()
  city!: string;

  @ApiProperty({ example: 'SP' })
  @IsString()
  state!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  place?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  addressStart?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  addressEnd?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  latitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  longitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsStorageUrl()
  coverUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  registrationOpensAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  registrationClosesAt?: string;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  passFeeToAthlete?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  allowCoupons?: boolean;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  allowTransfer?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  acceptPix?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  acceptCard?: boolean;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  acceptBoleto?: boolean;

  @ApiPropertyOptional({ example: 3, description: 'Máximo de parcelas no cartão (1 a 12)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  maxCardInstallments?: number;

  @ApiPropertyOptional({ example: true, description: 'Utilizar número de peito' })
  @IsOptional()
  @IsBoolean()
  bibEnabled?: boolean;

  @ApiPropertyOptional({ enum: BibAssignmentMode })
  @IsOptional()
  @IsEnum(BibAssignmentMode)
  bibMode?: BibAssignmentMode;

  @ApiPropertyOptional({ example: 1001, description: 'Número inicial (modo AUTO)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  bibStartNumber?: number;

  @ApiProperty({ type: [OrganizerEventDistanceInputDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrganizerEventDistanceInputDto)
  distances!: OrganizerEventDistanceInputDto[];

  @ApiPropertyOptional({ type: [OrganizerEventLotInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrganizerEventLotInputDto)
  lots?: OrganizerEventLotInputDto[];
}

export class UpdateOrganizerEventDto extends PartialType(CreateOrganizerEventDto) {}

export class OrganizerEventLotDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  number!: number;

  @ApiPropertyOptional({ nullable: true })
  name!: string | null;

  @ApiProperty()
  priceCents!: number;

  @ApiPropertyOptional({ nullable: true })
  startsAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  endsAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  totalVacancies!: number | null;

  @ApiProperty()
  soldCount!: number;

  @ApiProperty({ enum: LotStatus })
  status!: LotStatus;
}

export class OrganizerEventDistanceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  label!: string;

  @ApiPropertyOptional({ nullable: true })
  distanceKm!: number | null;

  @ApiProperty()
  priceCents!: number;

  @ApiPropertyOptional({ nullable: true })
  totalVacancies!: number | null;

  @ApiPropertyOptional({ nullable: true, type: 'array' })
  waypoints!: Array<{
    km: number;
    name: string;
    lat: number;
    lng: number;
  }> | null;

  @ApiPropertyOptional({ nullable: true, type: 'array' })
  coordinates!: Array<{ lat: number; lng: number }> | null;
}

export class OrganizerEventDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  slug!: string;

  @ApiProperty()
  title!: string;

  @ApiPropertyOptional({ nullable: true })
  description!: string | null;

  @ApiProperty({ enum: EventModality })
  modality!: EventModality;

  @ApiProperty({ enum: EventStatus })
  status!: EventStatus;

  @ApiProperty({ enum: EventVisibility })
  visibility!: EventVisibility;

  @ApiProperty()
  startsAt!: string;

  @ApiPropertyOptional({ nullable: true })
  startTime!: string | null;

  @ApiProperty()
  city!: string;

  @ApiProperty()
  state!: string;

  @ApiPropertyOptional({ nullable: true })
  place!: string | null;

  @ApiPropertyOptional({ nullable: true })
  addressStart!: string | null;

  @ApiPropertyOptional({ nullable: true })
  addressEnd!: string | null;

  @ApiPropertyOptional({ nullable: true })
  coverUrl!: string | null;

  @ApiPropertyOptional({ nullable: true })
  registrationOpensAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  registrationClosesAt!: string | null;

  @ApiProperty()
  priceFromCents!: number;

  @ApiProperty({ example: 320 })
  registrationsCount!: number;

  @ApiProperty({ example: 4128000, description: 'Receita bruta em centavos' })
  revenueCents!: number;

  @ApiPropertyOptional({ nullable: true })
  totalVacancies!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Motivo da última rejeição administrativa, se houver',
  })
  rejectionReason!: string | null;

  @ApiProperty({ example: false })
  bibEnabled!: boolean;

  @ApiPropertyOptional({ enum: BibAssignmentMode, nullable: true })
  bibMode!: BibAssignmentMode | null;

  @ApiPropertyOptional({ nullable: true, example: 1001 })
  bibStartNumber!: number | null;

  @ApiProperty({ example: true })
  acceptPix!: boolean;

  @ApiProperty({ example: true })
  acceptCard!: boolean;

  @ApiProperty({ example: false })
  acceptBoleto!: boolean;

  @ApiProperty({ example: 3 })
  maxCardInstallments!: number;

  @ApiProperty({ type: [OrganizerEventDistanceDto] })
  distances!: OrganizerEventDistanceDto[];

  @ApiProperty({ type: [OrganizerEventLotDto] })
  lots!: OrganizerEventLotDto[];

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;
}

export class OrganizerEventListResponseDto {
  @ApiProperty({ type: [OrganizerEventDto] })
  data!: OrganizerEventDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}

export class OrganizerEventsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: EventStatus })
  @IsOptional()
  @IsEnum(EventStatus)
  status?: EventStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  q?: string;
}

export class OrganizerRegistrationsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Busca por nome, e-mail, CPF ou peito' })
  @IsOptional()
  @IsString()
  q?: string;

  @ApiPropertyOptional({
    enum: ['createdAt', 'bib'],
    description: 'Campo de ordenação',
  })
  @IsOptional()
  @IsString()
  orderBy?: 'createdAt' | 'bib';

  @ApiPropertyOptional({ enum: ['asc', 'desc'] })
  @IsOptional()
  @IsString()
  order?: 'asc' | 'desc';
}

export class SetRegistrationBibDto {
  @ApiProperty({ example: '1542' })
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  bib!: string;
}

export class OrganizerRegistrationRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  eventId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  email!: string;

  @ApiPropertyOptional({ nullable: true })
  cpf!: string | null;

  @ApiPropertyOptional({ nullable: true })
  distanceLabel!: string | null;

  @ApiPropertyOptional({ nullable: true })
  lotNumber!: number | null;

  @ApiProperty({ enum: RegistrationStatus })
  registrationStatus!: RegistrationStatus;

  @ApiPropertyOptional({ enum: PaymentStatus, nullable: true })
  paymentStatus!: PaymentStatus | null;

  @ApiProperty()
  checkedIn!: boolean;

  @ApiPropertyOptional({ nullable: true })
  bib!: string | null;

  @ApiProperty()
  qrCode!: string;

  @ApiProperty()
  amountPaidCents!: number;

  @ApiProperty()
  registeredAt!: string;
}

export class OrganizerRegistrationsResponseDto {
  @ApiProperty({ type: [OrganizerRegistrationRowDto] })
  data!: OrganizerRegistrationRowDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}

export class DashboardKpisDto {
  @ApiProperty({ example: 'Últimos 30 dias' })
  periodLabel!: string;

  @ApiProperty({ example: 1284 })
  registrationsCount!: number;

  @ApiProperty({ example: 12.4, description: 'Variação % vs período anterior' })
  registrationsDeltaPercent!: number;

  @ApiProperty({ example: 18452000, description: 'Centavos' })
  grossRevenueCents!: number;

  @ApiProperty({ example: 8.1 })
  revenueDeltaPercent!: number;

  @ApiProperty({ example: 7 })
  activeEventsCount!: number;

  @ApiProperty({ example: 0 })
  activeEventsDelta!: number;

  @ApiProperty({ example: 0.34, description: '0-1' })
  conversionRate!: number;

  @ApiProperty({ example: 0.02 })
  conversionDelta!: number;
}

export class FinanceSummaryDto {
  @ApiProperty({ example: 5200000, description: 'A receber (centavos)' })
  pendingCents!: number;

  @ApiProperty({ example: 12800000, description: 'Já recebido (centavos)' })
  paidCents!: number;

  @ApiProperty({ example: 980000, description: 'Taxas (centavos)' })
  feesCents!: number;

  @ApiProperty({ example: 17020000 })
  grossCents!: number;

  @ApiProperty({ example: 31580, description: 'Devolvido a atletas (centavos)' })
  refundedCents!: number;

  @ApiProperty({
    example: 0,
    description:
      'Reembolsos de vendas já repassadas, a descontar dos próximos repasses',
  })
  debtCents!: number;
}

export class PayoutRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  eventId!: string;

  @ApiProperty()
  eventTitle!: string;

  @ApiProperty()
  grossCents!: number;

  @ApiProperty()
  feesCents!: number;

  @ApiProperty()
  netCents!: number;

  @ApiProperty({ enum: PayoutStatus })
  status!: PayoutStatus;

  @ApiPropertyOptional({ nullable: true })
  scheduledFor!: string | null;

  @ApiPropertyOptional({ nullable: true })
  paidAt!: string | null;
}

export class PayoutListResponseDto {
  @ApiProperty({ type: [PayoutRowDto] })
  data!: PayoutRowDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}

export class CreateCouponDto {
  @ApiProperty({ example: 'BORA10' })
  @IsString()
  @MaxLength(40)
  code!: string;

  @ApiProperty({ enum: CouponType })
  @IsEnum(CouponType)
  type!: CouponType;

  @ApiProperty({
    example: 10,
    description: 'PERCENT = %, FIXED = centavos',
  })
  @IsInt()
  @Min(1)
  value!: number;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  eventId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  maxUses?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expiresAt?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class UpdateCouponDto extends PartialType(CreateCouponDto) {}

export class CouponDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty({ enum: CouponType })
  type!: CouponType;

  @ApiProperty()
  value!: number;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  eventId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  eventTitle!: string | null;

  @ApiPropertyOptional({ nullable: true })
  maxUses!: number | null;

  @ApiProperty()
  usedCount!: number;

  @ApiPropertyOptional({ nullable: true })
  startsAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  expiresAt!: string | null;

  @ApiProperty()
  active!: boolean;

  @ApiProperty()
  createdAt!: string;
}

export class CouponListResponseDto {
  @ApiProperty({ type: [CouponDto] })
  data!: CouponDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}

export class CheckInQrDto {
  @ApiProperty({ example: 'BV-9F3A2C' })
  @IsString()
  qrCode!: string;
}

export class CheckInManualDto {
  @ApiPropertyOptional({ example: 'João Atleta' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ example: '123.456.789-00' })
  @IsOptional()
  @IsString()
  cpf?: string;

  @ApiPropertyOptional({ example: '1247' })
  @IsOptional()
  @IsString()
  bib?: string;
}

export class CheckInResultDto {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ format: 'uuid' })
  registrationId!: string;

  @ApiProperty()
  athleteName!: string;

  @ApiPropertyOptional({ nullable: true })
  bib!: string | null;

  @ApiPropertyOptional({ nullable: true })
  distanceLabel!: string | null;

  @ApiPropertyOptional({ nullable: true })
  avatarUrl!: string | null;

  @ApiProperty()
  checkedInAt!: string;

  @ApiPropertyOptional({ nullable: true })
  message!: string | null;
}

export class CheckInProgressDto {
  @ApiProperty({ example: 180 })
  checkedInCount!: number;

  @ApiProperty({ example: 320 })
  totalConfirmed!: number;

  @ApiProperty({ example: 56.25 })
  percent!: number;

  @ApiProperty({ type: [CheckInResultDto] })
  recent!: CheckInResultDto[];
}

export class CreateCampaignDto {
  @ApiProperty({ example: 'Lembrete: kit delivery' })
  @IsString()
  subject!: string;

  @ApiProperty()
  @IsString()
  body!: string;

  @ApiProperty({ enum: CampaignChannel })
  @IsEnum(CampaignChannel)
  channel!: CampaignChannel;

  @ApiProperty({
    example: 'confirmed',
    description: 'Segmento: all | confirmed | pending | checked_in',
  })
  @IsString()
  audience!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  eventId?: string;

  @ApiPropertyOptional({ description: 'ISO; omitir = enviar agora' })
  @IsOptional()
  @IsDateString()
  scheduledFor?: string;
}

export class CampaignDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  subject!: string;

  @ApiProperty()
  body!: string;

  @ApiProperty({ enum: CampaignChannel })
  channel!: CampaignChannel;

  @ApiProperty()
  audience!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  eventId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  scheduledFor!: string | null;

  @ApiPropertyOptional({ nullable: true })
  sentAt!: string | null;

  @ApiProperty()
  totalSent!: number;

  @ApiPropertyOptional({ nullable: true })
  deliveryRate!: number | null;

  @ApiProperty()
  createdAt!: string;
}

export class CampaignListResponseDto {
  @ApiProperty({ type: [CampaignDto] })
  data!: CampaignDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}

export class ExportRegistrationsResponseDto {
  @ApiProperty({
    example: 'https://cdn.example.com/exports/event-xxx.csv',
  })
  downloadUrl!: string;

  @ApiProperty({ example: 'text/csv' })
  contentType!: string;

  @ApiProperty({ example: 320 })
  rowCount!: number;
}
