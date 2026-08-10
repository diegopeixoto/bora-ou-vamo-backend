import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MinLength } from 'class-validator';

export class RegisterDto {
  @ApiProperty({ example: 'Marina Santos' })
  @IsString()
  @MinLength(2)
  name!: string;

  @ApiProperty({ example: 'atleta@bora.com' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: '********', minLength: 6 })
  @IsString()
  @MinLength(6)
  password!: string;
}
