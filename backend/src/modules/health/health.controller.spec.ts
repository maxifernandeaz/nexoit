import { describe, expect, it, vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import { HealthController } from './health.controller.js';
import { HealthService } from './health.service.js';
import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator.js';

describe('HealthController', () => {
  it('el método check debe tener la metadata @Public() configurada', () => {
    const reflector = new Reflector();
    const isPublic = reflector.get<boolean>(
      IS_PUBLIC_KEY,
      HealthController.prototype.check,
    );
    expect(isPublic).toBe(true);
  });

  it('debe delegar en healthService.check()', async () => {
    const mockHealthResponse = {
      status: 'ok',
      database: 'connected',
      timestamp: '2026-11-21T00:00:00.000Z',
    };
    const mockService = {
      check: vi.fn().mockResolvedValue(mockHealthResponse),
    } as unknown as HealthService;

    const controller = new HealthController(mockService);
    const result = await controller.check();

    expect(result).toEqual(mockHealthResponse);
    expect(mockService.check).toHaveBeenCalledOnce();
  });
});
