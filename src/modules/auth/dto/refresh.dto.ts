import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MinLength } from 'class-validator';

export class RefreshDto {
  @ApiPropertyOptional({
    description: 'Opcional se o refresh token estiver no cookie httpOnly',
  })
  @IsOptional()
  @IsString()
  @MinLength(10)
  refreshToken?: string;
}
