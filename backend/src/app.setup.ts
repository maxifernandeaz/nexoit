import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';

export function parseTrustProxy(val: string | undefined): boolean | number {
  if (val === undefined || val.trim() === '') {
    return false;
  }
  const normalized = val.trim().toLowerCase();
  if (normalized === 'false' || normalized === '0') {
    return false;
  }
  if (normalized === 'true') {
    return true;
  }
  if (/^\d+$/.test(normalized)) {
    const num = Number.parseInt(normalized, 10);
    return num === 0 ? false : num;
  }
  throw new Error(
    `TRUST_PROXY inválido: "${val}". Debe ser un entero no negativo o boolean (ej: 0, 1, false).`,
  );
}

export function parseCorsOrigins(
  raw: string | undefined,
  isProduction: boolean,
): string[] {
  if (!raw || raw.trim() === '') {
    if (isProduction) {
      throw new Error('CORS_ORIGIN es obligatorio en entorno de producción.');
    }
    return ['http://localhost:5173'];
  }

  const origins = raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (origins.length === 0) {
    if (isProduction) {
      throw new Error('CORS_ORIGIN es obligatorio en entorno de producción.');
    }
    return ['http://localhost:5173'];
  }

  if (origins.some((origin) => origin.includes('*'))) {
    throw new Error(
      'CORS_ORIGIN no permite el uso de comodines ("*"). Cada origen debe ser explícito y exacto.',
    );
  }

  return origins;
}

export function configureApp(app: NestExpressApplication): void {
  const isProduction = process.env.NODE_ENV === 'production';

  // 1. Prefijo global
  app.setGlobalPrefix('api');

  // 2. ValidationPipe global estricto
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );

  // 3. Cookie parser
  app.use(cookieParser());

  // 4. Trust proxy
  const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
  app.set('trust proxy', trustProxy);

  // 5. CORS con allowlist exacta
  const allowedOrigins = parseCorsOrigins(
    process.env.CORS_ORIGIN,
    isProduction,
  );
  const allowedOriginsSet = new Set(allowedOrigins);

  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      // Peticiones sin encabezado Origin (curl, tests, server-to-server) se permiten
      if (!origin) {
        return callback(null, true);
      }
      if (allowedOriginsSet.has(origin)) {
        return callback(null, true);
      }
      // Origen no permitido: resolver con false sin lanzar 500
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Protection'],
    maxAge: 600,
  });

  // 6. Shutdown hooks
  app.enableShutdownHooks();

  // 7. Swagger en /api/docs
  const config = new DocumentBuilder()
    .setTitle('NexoIT API')
    .setDescription(
      'API REST multi-tenant para proveedores de servicios gestionados (MSP).',
    )
    .setVersion('0.1.0')
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      'bearerAuth',
    )
    .addCookieAuth(
      'nexo_rt',
      {
        type: 'apiKey',
        in: 'cookie',
        description: 'Refresh token de sesión',
      },
      'cookieAuth',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);
}
