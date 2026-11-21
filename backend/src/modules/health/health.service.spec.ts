import { ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { HealthService } from './health.service.js';

type QueryFn = (query: string) => Promise<unknown>;

function createDataSource(query: QueryFn): DataSource {
  return { query } as unknown as DataSource;
}

const isoStringPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

describe('HealthService', () => {
  it('devuelve status ok y database connected cuando SELECT 1 funciona', async () => {
    const service = new HealthService(
      createDataSource(async () => [{ '?column?': 1 }]),
    );

    const result = await service.check();

    expect(result.status).toBe('ok');
    expect(result.database).toBe('connected');
    expect(result.timestamp).toMatch(isoStringPattern);
  });

  it('lanza ServiceUnavailableException con el contrato 503 cuando SELECT 1 falla', async () => {
    const service = new HealthService(
      createDataSource(async () => {
        throw new Error('database unavailable');
      }),
    );

    const error = await service.check().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ServiceUnavailableException);

    const response = (error as ServiceUnavailableException).getResponse();
    expect(response).toMatchObject({
      status: 'error',
      database: 'disconnected',
    });
    expect((response as { timestamp: string }).timestamp).toMatch(
      isoStringPattern,
    );
  });
});
