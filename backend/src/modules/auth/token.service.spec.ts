import { describe, expect, it } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import jwt from 'jsonwebtoken';
import { Role } from '../../database/entities/enums.js';
import {
  AccessTokenPayload,
  CreateAccessTokenParams,
  TokenService,
  validateJwtAccessSecret,
  validateJwtAccessTtl,
} from './token.service.js';

describe('TokenService - Validaciones de configuración', () => {
  describe('validateJwtAccessSecret', () => {
    it('debe aceptar un secreto de 32 bytes o más', () => {
      const validSecret = '12345678901234567890123456789012'; // 32 caracteres ASCII = 32 bytes
      expect(validateJwtAccessSecret(validSecret)).toBe(validSecret);
    });

    it('debe rechazar un secreto menor a 32 bytes sin imprimir el valor en el error', () => {
      const shortSecret = 'secreto_demasiado_corto_123'; // 27 bytes
      expect(() => validateJwtAccessSecret(shortSecret)).toThrowError(
        /JWT_ACCESS_SECRET es obligatorio y debe tener al menos 32 bytes UTF-8/,
      );
      try {
        validateJwtAccessSecret(shortSecret);
      } catch (err: unknown) {
        expect((err as Error).message).not.toContain(shortSecret);
      }
    });

    it('debe rechazar si el secreto es undefined o vacío sin imprimir nada sensible', () => {
      expect(() => validateJwtAccessSecret(undefined)).toThrowError(
        /JWT_ACCESS_SECRET es obligatorio y debe tener al menos 32 bytes UTF-8/,
      );
      expect(() => validateJwtAccessSecret('')).toThrowError(
        /JWT_ACCESS_SECRET es obligatorio y debe tener al menos 32 bytes UTF-8/,
      );
    });
  });

  describe('validateJwtAccessTtl', () => {
    it('debe retornar 900 por defecto si no está definido o es vacío', () => {
      expect(validateJwtAccessTtl(undefined)).toBe(900);
      expect(validateJwtAccessTtl('')).toBe(900);
      expect(validateJwtAccessTtl('   ')).toBe(900);
    });

    it('debe retornar un number entero positivo válido', () => {
      expect(validateJwtAccessTtl('600')).toBe(600);
      expect(validateJwtAccessTtl(' 1800 ')).toBe(1800);
    });

    it('debe rechazar valores no numéricos, flotantes, cero o negativos', () => {
      expect(() => validateJwtAccessTtl('30abc')).toThrowError(
        /JWT_ACCESS_TTL inválido/,
      );
      expect(() => validateJwtAccessTtl('1.5')).toThrowError(
        /JWT_ACCESS_TTL inválido/,
      );
      expect(() => validateJwtAccessTtl('0')).toThrowError(
        /JWT_ACCESS_TTL inválido/,
      );
      expect(() => validateJwtAccessTtl('-60')).toThrowError(
        /JWT_ACCESS_TTL inválido/,
      );
    });
  });
});

describe('TokenService - Firma y verificación de Access Token', () => {
  const validSecret = 'test_secret_must_be_at_least_32_characters_long!';
  const createService = (secret = validSecret, ttl = '900'): TokenService => {
    const configService = {
      get: (key: string) => {
        if (key === 'JWT_ACCESS_SECRET') return secret;
        if (key === 'JWT_ACCESS_TTL') return ttl;
        return undefined;
      },
    } as unknown as ConfigService;
    const jwtService = new JwtService();
    return new TokenService(configService, jwtService);
  };

  const sampleParams: CreateAccessTokenParams = {
    userId: '11111111-1111-1111-1111-111111111111',
    orgId: '22222222-2222-2222-2222-222222222222',
    mspId: '33333333-3333-3333-3333-333333333333',
    role: Role.MSP_ADMIN,
    platformRole: null,
    sessionVersion: 0,
  };

  it('debe generar un JWT con los 10 claims exactos firmados con HS256', () => {
    const service = createService();
    const token = service.generateAccessToken(sampleParams);

    // Decodificar encabezado y payload crudos
    const decodedWithHeader = jwt.decode(token, { complete: true });
    expect(decodedWithHeader).toBeDefined();
    expect(decodedWithHeader?.header.alg).toBe('HS256');

    const payload = decodedWithHeader?.payload as Record<string, unknown>;
    const keys = Object.keys(payload);
    // Exactamente los 10 claims
    expect(keys.sort()).toEqual(
      [
        'exp',
        'iat',
        'jti',
        'mspId',
        'orgId',
        'platformRole',
        'role',
        'sub',
        'typ',
        'ver',
      ].sort(),
    );

    expect(payload.sub).toBe(sampleParams.userId);
    expect(payload.orgId).toBe(sampleParams.orgId);
    expect(payload.mspId).toBe(sampleParams.mspId);
    expect(payload.role).toBe(sampleParams.role);
    expect(payload.platformRole).toBe(null);
    expect(payload.ver).toBe(0);
    expect(typeof payload.jti).toBe('string');
    expect(payload.typ).toBe('access');
    expect(typeof payload.iat).toBe('number');
    expect(typeof payload.exp).toBe('number');
    expect((payload.exp as number) - (payload.iat as number)).toBe(900);
  });

  it('debe verificar correctamente un token legítimo', () => {
    const service = createService();
    const token = service.generateAccessToken(sampleParams);
    const verified = service.verifyAccessToken(token);

    expect(verified.sub).toBe(sampleParams.userId);
    expect(verified.orgId).toBe(sampleParams.orgId);
    expect(verified.role).toBe(Role.MSP_ADMIN);
    expect(verified.ver).toBe(0);
    expect(verified.typ).toBe('access');
  });

  it('debe rechazar tokens firmados con otro algoritmo (p. ej. HS384 o HS512)', () => {
    const service = createService();
    // Firmamos un token manualmente con HS384 usando el mismo secreto
    const foreignToken = jwt.sign(
      {
        sub: sampleParams.userId,
        orgId: sampleParams.orgId,
        mspId: sampleParams.mspId,
        role: sampleParams.role,
        platformRole: null,
        ver: 0,
        jti: 'some-jti-uuid',
        typ: 'access',
      },
      validSecret,
      { algorithm: 'HS384', expiresIn: 900 },
    );

    expect(() => service.verifyAccessToken(foreignToken)).toThrow(
      UnauthorizedException,
    );
  });

  it('debe rechazar tokens con alg: none', () => {
    const service = createService();
    // Generar token no firmado (alg: none)
    const noneHeader = Buffer.from(
      JSON.stringify({ alg: 'none', typ: 'JWT' }),
    ).toString('base64url');
    const nonePayload = Buffer.from(
      JSON.stringify({
        sub: sampleParams.userId,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
        ver: 0,
        jti: 'none-token-jti',
        typ: 'access',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 900,
      }),
    ).toString('base64url');
    const noneToken = `${noneHeader}.${nonePayload}.`;

    expect(() => service.verifyAccessToken(noneToken)).toThrow(
      UnauthorizedException,
    );
  });

  it('debe rechazar tokens expirados', () => {
    const service = createService();
    const expiredToken = jwt.sign(
      {
        sub: sampleParams.userId,
        orgId: sampleParams.orgId,
        mspId: sampleParams.mspId,
        role: sampleParams.role,
        platformRole: null,
        ver: 0,
        jti: 'uuid-1',
        typ: 'access',
      },
      validSecret,
      { algorithm: 'HS256', expiresIn: -10 },
    );

    expect(() => service.verifyAccessToken(expiredToken)).toThrow(
      UnauthorizedException,
    );
  });

  describe('validatePayload - Validación exhaustiva de claims', () => {
    const service = createService();
    const basePayload: AccessTokenPayload = {
      sub: '11111111-1111-1111-1111-111111111111',
      orgId: '22222222-2222-2222-2222-222222222222',
      mspId: '33333333-3333-3333-3333-333333333333',
      role: Role.MSP_ADMIN,
      platformRole: null,
      ver: 0,
      jti: '12345678-1234-1234-1234-123456789012',
      typ: 'access',
      iat: 1700000000,
      exp: 1700000900,
    };

    it('acepta un payload completamente válido', () => {
      expect(service.validatePayload(basePayload)).toEqual(basePayload);
    });

    it('rechaza typ distinto de access', () => {
      expect(() =>
        service.validatePayload({ ...basePayload, typ: 'refresh' }),
      ).toThrowError(/Tipo de token no permitido/);
      expect(() =>
        service.validatePayload({ ...basePayload, typ: undefined }),
      ).toThrowError(/Tipo de token no permitido/);
    });

    it('rechaza sub inválido o vacío', () => {
      expect(() =>
        service.validatePayload({ ...basePayload, sub: '' }),
      ).toThrowError(/sub/);
      expect(() =>
        service.validatePayload({ ...basePayload, sub: null }),
      ).toThrowError(/sub/);
    });

    it('rechaza orgId inválido (no string ni null)', () => {
      expect(() =>
        service.validatePayload({ ...basePayload, orgId: 123 }),
      ).toThrowError(/orgId/);
    });

    it('rechaza mspId inválido (no string ni null)', () => {
      expect(() =>
        service.validatePayload({ ...basePayload, mspId: 123 }),
      ).toThrowError(/mspId/);
    });

    it('rechaza role no reconocido o Role.PLATFORM_ADMIN', () => {
      expect(() =>
        service.validatePayload({ ...basePayload, role: 'INVALID_ROLE' }),
      ).toThrowError(/role/);
      expect(() =>
        service.validatePayload({
          ...basePayload,
          role: Role.PLATFORM_ADMIN,
        }),
      ).toThrowError(/role/);
    });

    it('rechaza platformRole no reconocido', () => {
      expect(() =>
        service.validatePayload({
          ...basePayload,
          platformRole: 'NOT_A_ROLE',
        }),
      ).toThrowError(/platformRole/);
    });

    it('valida tipo y rango de ver de forma coherente con la entidad User', () => {
      // Debe aceptar enteros >= 0
      expect(
        service.validatePayload({ ...basePayload, ver: 0 }).ver,
      ).toBe(0);
      expect(
        service.validatePayload({ ...basePayload, ver: 5 }).ver,
      ).toBe(5);

      // Debe rechazar strings
      expect(() =>
        service.validatePayload({ ...basePayload, ver: '0' }),
      ).toThrowError(/ver/);

      // Debe rechazar flotantes
      expect(() =>
        service.validatePayload({ ...basePayload, ver: 1.5 }),
      ).toThrowError(/ver/);

      // Debe rechazar negativos
      expect(() =>
        service.validatePayload({ ...basePayload, ver: -1 }),
      ).toThrowError(/ver/);

      // Debe rechazar mayores a 2147483647 (límite de integer en PostgreSQL)
      expect(() =>
        service.validatePayload({ ...basePayload, ver: 2147483648 }),
      ).toThrowError(/ver/);
    });

    it('rechaza jti inválido o vacío', () => {
      expect(() =>
        service.validatePayload({ ...basePayload, jti: '' }),
      ).toThrowError(/jti/);
      expect(() =>
        service.validatePayload({ ...basePayload, jti: null }),
      ).toThrowError(/jti/);
    });

    it('rechaza iat o exp inválidos', () => {
      expect(() =>
        service.validatePayload({ ...basePayload, iat: -1 }),
      ).toThrowError(/iat/);
      expect(() =>
        service.validatePayload({ ...basePayload, exp: '123' }),
      ).toThrowError(/exp/);
    });
  });
});
