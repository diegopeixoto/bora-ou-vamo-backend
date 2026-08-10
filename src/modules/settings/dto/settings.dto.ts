import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';

export class AppSettingsDto {
  @ApiProperty({ example: 'pt-BR' })
  language!: string;

  @ApiProperty({ example: 'system', enum: ['light', 'dark', 'system'] })
  theme!: string;

  @ApiProperty({ example: 'metric', enum: ['metric', 'imperial'] })
  units!: string;
}

export class NotificationSettingsDto {
  @ApiProperty({ example: true })
  pushEnabled!: boolean;

  @ApiProperty({ example: true })
  emailEnabled!: boolean;

  @ApiProperty({ example: true })
  eventReminders!: boolean;

  @ApiProperty({ example: true })
  marketing!: boolean;
}

export class PrivacySettingsDto {
  @ApiProperty({ example: false })
  privateProfile!: boolean;

  @ApiProperty({ example: true })
  showOnRanking!: boolean;

  @ApiProperty({ example: true })
  allowMessages!: boolean;
}

export class SettingsResponseDto {
  @ApiProperty({ type: AppSettingsDto })
  app!: AppSettingsDto;

  @ApiProperty({ type: NotificationSettingsDto })
  notifications!: NotificationSettingsDto;

  @ApiProperty({ type: PrivacySettingsDto })
  privacy!: PrivacySettingsDto;
}

export class UpdateAppSettingsDto {
  @ApiPropertyOptional({ example: 'pt-BR' })
  @IsOptional()
  @IsString()
  language?: string;

  @ApiPropertyOptional({ enum: ['light', 'dark', 'system'] })
  @IsOptional()
  @IsIn(['light', 'dark', 'system'])
  theme?: string;

  @ApiPropertyOptional({ enum: ['metric', 'imperial'] })
  @IsOptional()
  @IsIn(['metric', 'imperial'])
  units?: string;
}
