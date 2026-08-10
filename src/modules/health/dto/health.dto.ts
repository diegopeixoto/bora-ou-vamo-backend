import { ApiProperty } from '@nestjs/swagger';

export class HealthResponseDto {
  @ApiProperty({ example: 'ok' })
  status!: string;

  @ApiProperty({ example: '2026-08-08T12:00:00.000Z' })
  timestamp!: string;
}

export class ReadyResponseDto {
  @ApiProperty({ example: 'ok' })
  status!: string;

  @ApiProperty({
    example: { database: 'up', redis: 'up' },
  })
  checks!: Record<string, string>;

  @ApiProperty()
  timestamp!: string;
}
