import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, Matches, MinLength } from 'class-validator';

export class RegisterOrganizerDto {
  @ApiProperty({ example: 'Marina Santos' })
  @IsString()
  @MinLength(2)
  name!: string;

  @ApiProperty({ example: 'marina@boraeventos.com' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'bora1234', minLength: 6 })
  @IsString()
  @MinLength(6)
  password!: string;

  @ApiProperty({ example: 'Bora Eventos' })
  @IsString()
  @MinLength(2)
  organizationName!: string;

  @ApiProperty({
    example: '42.318.907/0001-55',
    description: 'CNPJ da organização',
  })
  @IsString()
  @Matches(/^\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}$/, {
    message: 'CNPJ inválido',
  })
  cnpj!: string;

  @ApiPropertyOptional({ example: '+5571999990000' })
  @IsOptional()
  @IsString()
  phone?: string;
}
