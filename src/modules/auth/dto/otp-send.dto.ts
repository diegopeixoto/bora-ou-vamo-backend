import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsIn, IsOptional, IsString } from 'class-validator';

export class OtpSendDto {
  @ApiProperty({ enum: ['email', 'sms'], example: 'email' })
  @IsIn(['email', 'sms'])
  channel!: 'email' | 'sms';

  @ApiProperty({ required: false, example: 'atleta@bora.com' })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiProperty({ required: false, example: '+5571999999999' })
  @IsOptional()
  @IsString()
  phone?: string;
}
