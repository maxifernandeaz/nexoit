import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  isRetryablePostgresError,
  runWithTransactionRetry,
} from './transaction-retry.util.js';

describe('transaction-retry.util', () => {
  describe('isRetryablePostgresError', () => {
    it('debe retornar true para 40001 y 40P01 directamente en el error', () => {
      expect(isRetryablePostgresError({ code: '40001' })).toBe(true);
      expect(isRetryablePostgresError({ code: '40P01' })).toBe(true);
    });

    it('debe retornar true para 40001 y 40P01 dentro de driverError', () => {
      expect(
        isRetryablePostgresError({ driverError: { code: '40001' } }),
      ).toBe(true);
      expect(
        isRetryablePostgresError({ driverError: { code: '40P01' } }),
      ).toBe(true);
    });

    it('debe retornar false para otros códigos de PostgreSQL u otros errores', () => {
      expect(isRetryablePostgresError({ code: '23505' })).toBe(false);
      expect(isRetryablePostgresError(new Error('general error'))).toBe(false);
      expect(isRetryablePostgresError(null)).toBe(false);
      expect(isRetryablePostgresError(undefined)).toBe(false);
      expect(isRetryablePostgresError('string error')).toBe(false);
    });
  });

  describe('runWithTransactionRetry', () => {
    it('debe retornar el resultado inmediatamente si no hay errores', async () => {
      const op = vi.fn().mockResolvedValue('ok');
      const sleep = vi.fn();

      const result = await runWithTransactionRetry(op, { sleepFn: sleep });

      expect(result).toBe('ok');
      expect(op).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
    });

    it('debe reintentar ante 40P01 y tener éxito en un intento posterior', async () => {
      const deadlockError = { code: '40P01' };
      const op = vi
        .fn()
        .mockRejectedValueOnce(deadlockError)
        .mockResolvedValueOnce('recovered');
      const sleep = vi.fn().mockResolvedValue(undefined);

      const result = await runWithTransactionRetry(op, {
        sleepFn: sleep,
        minBackoffMs: 10,
        maxBackoffMs: 20,
      });

      expect(result).toBe('recovered');
      expect(op).toHaveBeenCalledTimes(2);
      expect(sleep).toHaveBeenCalledTimes(1);
    });

    it('debe reintentar ante 40001 y tener éxito en el tercer intento', async () => {
      const serializationError = { code: '40001' };
      const op = vi
        .fn()
        .mockRejectedValueOnce(serializationError)
        .mockRejectedValueOnce(serializationError)
        .mockResolvedValueOnce('third-time-luck');
      const sleep = vi.fn().mockResolvedValue(undefined);

      const result = await runWithTransactionRetry(op, {
        sleepFn: sleep,
        minBackoffMs: 10,
        maxBackoffMs: 20,
      });

      expect(result).toBe('third-time-luck');
      expect(op).toHaveBeenCalledTimes(3);
      expect(sleep).toHaveBeenCalledTimes(2);
    });

    it('debe lanzar ServiceUnavailableException (503) cuando se agotan los 3 intentos', async () => {
      const deadlockError = { code: '40P01' };
      const op = vi.fn().mockRejectedValue(deadlockError);
      const sleep = vi.fn().mockResolvedValue(undefined);

      await expect(
        runWithTransactionRetry(op, {
          maxAttempts: 3,
          sleepFn: sleep,
          minBackoffMs: 5,
          maxBackoffMs: 10,
        }),
      ).rejects.toThrow(ServiceUnavailableException);

      expect(op).toHaveBeenCalledTimes(3);
      expect(sleep).toHaveBeenCalledTimes(2);
    });

    it('debe propagar de inmediato cualquier error no reintentable sin esperar ni reintentar', async () => {
      const uniqueConstraintError = { code: '23505', message: 'duplicate key' };
      const op = vi.fn().mockRejectedValue(uniqueConstraintError);
      const sleep = vi.fn();

      await expect(
        runWithTransactionRetry(op, { sleepFn: sleep }),
      ).rejects.toEqual(uniqueConstraintError);

      expect(op).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
    });

    it('debe admitir un predicado isRetryable personalizado', async () => {
      class CustomError extends Error {}
      const customError = new CustomError('custom');
      const op = vi
        .fn()
        .mockRejectedValueOnce(customError)
        .mockResolvedValueOnce('ok-custom');
      const sleep = vi.fn().mockResolvedValue(undefined);

      const result = await runWithTransactionRetry(op, {
        sleepFn: sleep,
        isRetryable: (err) => err instanceof CustomError,
      });

      expect(result).toBe('ok-custom');
      expect(op).toHaveBeenCalledTimes(2);
      expect(sleep).toHaveBeenCalledTimes(1);
    });
  });
});
