import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsString } from 'class-validator';
import { UPLOAD_PURPOSES } from '../media.service';

export class UploadFileDto {
  @ApiProperty({
    enum: UPLOAD_PURPOSES,
    example: 'kyc',
    description: 'Define allowlist de MIME, limite de tamanho e prefixo da chave',
  })
  @IsString()
  @IsIn(UPLOAD_PURPOSES as unknown as string[])
  purpose!: string;
}

export class UploadFileResponseDto {
  @ApiProperty({
    example: 'kyc/2f1c.../8b0e2c1a-....pdf',
    description: 'Chave do objeto no bucket',
  })
  key!: string;

  @ApiProperty({
    example: 'https://storage.example.com/bora-vamo/kyc/2f1c.../8b0e.pdf',
    description:
      'URL canonica do objeto. O bucket e privado: serve como referencia para persistir, nao para leitura direta.',
  })
  url!: string;

  @ApiProperty({ example: 'comprovante.pdf' })
  fileName!: string;

  @ApiProperty({ example: 'application/pdf' })
  contentType!: string;

  @ApiProperty({ example: 202_752 })
  size!: number;
}
