import { ApiProperty } from '@nestjs/swagger';

export class HealthResponseDto {
  @ApiProperty({
    description: 'Estado general del servicio',
    example: 'ok',
    enum: ['ok', 'error'],
  })
  status: 'ok' | 'error';

  @ApiProperty({
    description: 'Estado de la conexión con PostgreSQL',
    example: 'connected',
    enum: ['connected', 'disconnected'],
  })
  database: 'connected' | 'disconnected';

  @ApiProperty({
    description: 'Momento de la comprobación en formato ISO 8601',
    example: '2026-11-17T12:00:00.000Z',
  })
  timestamp: string;
}
