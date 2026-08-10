import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';

export class RegisterPhoneDto {
  @ApiProperty({ example: '+5571999999999' })
  @IsString()
  @Matches(/^\+?[1-9]\d{7,14}$/)
  phone!: string;
}
