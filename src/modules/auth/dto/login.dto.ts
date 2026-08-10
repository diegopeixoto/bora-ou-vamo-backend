import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'atleta@bora.com' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: '********', minLength: 6 })
  @IsString()
  @MinLength(6)
  password!: string;
}
