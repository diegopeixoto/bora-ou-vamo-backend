import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class SocialLoginDto {
  @ApiProperty({ description: 'ID token do provedor' })
  @IsString()
  @MinLength(10)
  idToken!: string;
}
