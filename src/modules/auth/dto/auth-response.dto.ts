import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Role } from '@prisma/client';

export class AuthUserSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Rayan Silva' })
  name!: string;

  @ApiProperty({ example: 'atleta@bora.com' })
  email!: string;

  @ApiProperty({ enum: Role, example: Role.ATHLETE })
  role!: Role;

  @ApiProperty({ example: false })
  onboardingDone!: boolean;
}

export class AuthTokensResponseDto {
  @ApiProperty({
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
  })
  accessToken!: string;

  @ApiProperty({
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
  })
  refreshToken!: string;

  @ApiProperty({
    description: 'TTL do access token em segundos',
    example: 900,
  })
  expiresIn!: number;

  @ApiProperty({ type: AuthUserSummaryDto })
  user!: AuthUserSummaryDto;
}

export class AuthMeResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'atleta@bora.com' })
  email!: string;

  @ApiProperty({ enum: Role, example: Role.ATHLETE })
  role!: Role;

  @ApiPropertyOptional({ example: '+5511999999999', nullable: true })
  phone!: string | null;

  @ApiProperty({ example: 'Rayan Silva' })
  name!: string;

  @ApiProperty({ example: 'rayan.silva' })
  username!: string;

  @ApiPropertyOptional({ nullable: true })
  avatarUrl!: string | null;

  @ApiProperty({ example: false })
  onboardingDone!: boolean;
}

export class OtpSendResponseDto {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ example: 'OTP enviado (stub)' })
  message!: string;
}
