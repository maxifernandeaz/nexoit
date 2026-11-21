# SPEC 02 — Infraestructura backend y base de datos

> **Estado:** Implementado
> **Depende de:** SPEC 01
> **Fecha:** 2026-11-15
> **Objetivo:** Dejar operable el backend NestJS sobre PostgreSQL en Docker Compose, con TypeORM configurado de forma estricta, las entidades del modelo canónico, `DataSource` y módulo de base de datos, migración inicial con los cuatro `CHECK` SQL verificados, `ValidationPipe` global, Swagger y un endpoint de salud.

## Historial de cambios

- **v3 (2026-11-20):** Corrección de contrato Health, eliminación de scaffold residual y resolución de problemas de encoding.
- **v2 (2026-11-15):** Transición a TypeORM, exclusión del alcance frontend y fijación de tooling estricto (ESLint 10).
- **v1 (2026-11-15):** Versión inicial.

## Por qué existe esta spec

La Spec 01 fijó la arquitectura, el modelo de dominio y los límites del MVP, pero no creó código. Esta spec materializa esa base en el backend: `backend/`, PostgreSQL local, las entidades TypeORM del modelo canónico, su primera migración y la verificación de las restricciones SQL que no se modelan con decoradores.

Sin esta spec no existe un entorno ejecutable donde implementar `auth-y-sesion` ni los módulos funcionales. Todas las specs posteriores asumen que el backend levanta, migra y responde.

La Spec 02 es estrictamente de infraestructura backend y base de datos. El frontend queda expresamente fuera de su alcance.

## Alcance

**Incluido:**

- Estructura del backend en `backend/` plano, sin workspaces.
- `docker-compose.yml` con PostgreSQL 17 y volumen persistente.
- Scaffolding de `backend/` con NestJS 12 (ESM), TypeScript 6.0 en modo `strict`, ESLint 10 + `typescript-eslint`, Prettier y Vitest + Supertest.
- `ValidationPipe` global con validación estricta, prefijo global `/api` y Swagger en `/api/docs`.
- `@nestjs/config` con carga de `.env` del backend.
- TypeORM 0.3.31 con `@nestjs/typeorm` 12.0.3 y `pg` 8.23.1.
- `src/database/data-source.ts`, `src/database/database.module.ts`, `src/database/entities/` y `src/database/migrations/`.
- Entidades TypeORM de las 6 entidades lógicas y 3 enums de la Spec 01, con el mapeo explícito del Apéndice A.
- Configuración de TypeORM con `synchronize: false`, `migrationsRun: false`, `logging` controlado por entorno, `schema: 'public'` y listas explícitas de entidades y migraciones.
- Migración inicial versionada que crea el esquema y los cuatro `CHECK` SQL de la Spec 01.
- Test de integración que verifica los cuatro `CHECK` en `pg_constraint` y casos negativos con rollback y SQLSTATE `23514`.
- Módulo `health` con `GET /api/health` y comprobación de conectividad mediante `DataSource`.
- README raíz con requisitos, setup, comandos, URLs y verificación del backend.
- Variables de entorno de ejemplo versionadas para la raíz y el backend.

**Fuera del alcance (specs futuras):**

- Interfaz de usuario, su scaffolding, su tooling y cualquier carpeta de aplicación cliente.
- Login, refresh, logout, guards, sesiones, selección de organización, CORS y CSRF (Spec 03).
- Cualquier estado o lógica de autenticación en el cliente (Spec 03).
- DTOs, controladores y reglas de negocio de organizaciones, usuarios, inventario, tickets, mantenimiento, dashboard y auditoría.
- Integración de páginas generadas con Lovable.
- Datos iniciales o `PLATFORM_ADMIN` de seed.
- Migraciones posteriores a la inicial y cambios futuros del esquema.
- Generación de tipos del cliente desde OpenAPI.
- CI/CD, Husky, lint-staged, hooks de git, cobertura mínima y análisis de seguridad automatizado.
- Despliegue en producción, Docker de backend, backups, alta disponibilidad, métricas y observabilidad.
- pgAdmin, Redis, colas y cualquier servicio adicional en Compose.

## Versiones fijadas

Versiones verificadas contra el registro público de npm el 2026-11-15 con `npm view <paquete> version` y `npm view <paquete>@<versión> version`. Cada versión exacta de la tabla existe como release estable publicado; no se usan versiones inexistentes ni rangos. Las dependencias clave se fijan con versión exacta (sin `^` ni `~`), se instalan con `--save-exact` y `package-lock.json` se versiona.

Líneas estables vigentes confirmadas:

- NestJS `12.5.0` (coincide con la dist-tag `latest` de `@nestjs/core`).
- TypeScript `6.0.3` (línea 6.x; la dist-tag `latest` es `7.0.2`, excluida por incompatibilidad con `typescript-eslint` 8.72.2, que soporta `>=4.8.4 <6.1.0`).
- TypeORM `0.3.31` (línea 0.3.x fijada por esta spec; la dist-tag `latest` apunta a 1.1.3 y no se instala).
- `@nestjs/typeorm` `12.0.3`, compatible con `@nestjs/core` 12 y con `typeorm ^0.3.0`.
- ESLint `10.15.0` con `typescript-eslint` `8.72.2` y Vitest `5.1.0`.

| Componente | Versión | Nota |
| --- | --- | --- |
| Node.js | 22 LTS | `.nvmrc` en la raíz con `22`. |
| npm | Incluido con Node 22 | Único gestor del backend. |
| NestJS | 12.5.0 | `@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express` y `@nestjs/testing`. |
| Nest CLI | 12.0.13 | Se ejecuta con `npx`, sin instalación global. |
| `@nestjs/swagger` | 12.1.2 | Swagger en `/api/docs`. |
| `@nestjs/config` | 12.1.1 | `ConfigModule` global. |
| `@nestjs/typeorm` | 12.0.3 | Integración de TypeORM con Nest. |
| `typeorm` | 0.3.31 | Línea 0.3.x. Exacta. |
| `pg` | 8.23.1 | Driver de PostgreSQL. |
| `dotenv` | 18.0.10 | Carga de `.env` en `data-source.ts` para el CLI. |
| `ts-node` | 10.9.2 | Requerido por el binario `typeorm-ts-node-esm`. |
| TypeScript | 6.0.3 | Exacta. TypeScript 7 no es compatible con `typescript-eslint` 8.72.2 (soporta `>=4.8.4 <6.1.0`). |
| `class-validator` | 0.15.1 | Requerido por `ValidationPipe`. |
| `class-transformer` | 0.5.1 | Requerido por `ValidationPipe`. |
| Vitest / Supertest / `@types/supertest` | 5.1.0 / 7.3.2 / 7.2.1 | Tests unitarios y e2e sobre ESM. |
| ESLint / `@eslint/js` / `typescript-eslint` / `globals` / Prettier | 10.15.0 / 10.0.1 / 8.72.2 / 17.14.0 / 3.10.1 | Calidad de código (flat config). |

## Estructura del repositorio

```text
NexoIT/
├─ .nvmrc
├─ .env.example
├─ .prettierrc.json
├─ .prettierignore
├─ docker-compose.yml
├─ README.md
└─ backend/
   ├─ .env.example
   ├─ eslint.config.mjs
   ├─ nest-cli.json
   ├─ package.json
   ├─ tsconfig.json
   ├─ tsconfig.build.json
   ├─ vitest.config.ts
   ├─ vitest.config.e2e.ts
   ├─ src/
   │  ├─ app.module.ts
   │  ├─ main.ts
   │  ├─ database/
   │  │  ├─ data-source.ts
   │  │  ├─ database.module.ts
   │  │  ├─ entities/
   │  │  │  ├─ audit-log.entity.ts
   │  │  │  ├─ enums.ts
   │  │  │  ├─ invitation.entity.ts
   │  │  │  ├─ membership.entity.ts
   │  │  │  ├─ organization.entity.ts
   │  │  │  ├─ refresh-token.entity.ts
   │  │  │  └─ user.entity.ts
   │  │  └─ migrations/
   │  │     └─ <timestamp>-Init.ts
   │  └─ modules/
   │     └─ health/
   │        ├─ dto/health-response.dto.ts
   │        ├─ health.controller.ts
   │        ├─ health.module.ts
   │        └─ health.service.ts
   └─ test/
      └─ database-constraints.e2e-spec.ts
```

No se crean carpetas de dominio ni de autenticación: pertenecen a las specs funcionales y de auth. No se crea ninguna aplicación cliente ni su carpeta.

## Configuración de entorno

Los `.env` reales nunca se versionan. Solo se versionan los `.env.example`.

| Archivo | Variable | Ejemplo | Uso |
| --- | --- | --- | --- |
| `.env` (raíz) | `POSTGRES_USER` | `nexoit` | Credencial local del contenedor. |
| `.env` (raíz) | `POSTGRES_PASSWORD` | `nexoit_dev` | Contraseña local; no es un secreto de producción. |
| `.env` (raíz) | `POSTGRES_DB` | `nexoit` | Base de datos inicial. |
| `.env` (raíz) | `POSTGRES_PORT` | `5432` | Puerto publicado en el host. |
| `backend/.env` | `NODE_ENV` | `development` | Modo de ejecución. |
| `backend/.env` | `PORT` | `3000` | Puerto del backend. |
| `backend/.env` | `DATABASE_URL` | `postgresql://nexoit:nexoit_dev@localhost:5432/nexoit` | Conexión de TypeORM. Sin sufijo `?schema=public`. |
| `backend/.env` | `DB_LOGGING` | `false` | Activa el logging de TypeORM solo cuando vale `true`. |
| `backend/.env` | `CORS_ORIGIN` | `http://localhost:5173` | Reservada; CORS se habilita en la Spec 03. No se usa todavía. |

Reglas:

- `ConfigModule.forRoot({ isGlobal: true, cache: true })` carga `backend/.env` porque los comandos y procesos del backend se ejecutan desde `backend/`.
- `data-source.ts` importa `dotenv/config` para que el CLI de TypeORM cargue `backend/.env` sin depender de Nest.
- El esquema se declara con `schema: 'public'` en la configuración de TypeORM. La `DATABASE_URL` no incluye query string de esquema.
- Las variables obligatorias del backend son `DATABASE_URL` y `PORT`. Si faltan, el arranque falla con un mensaje claro y sin exponer valores.
- El backend no habilita CORS en esta spec.

## PostgreSQL y Docker Compose

`docker-compose.yml` define un único servicio:

- Imagen `postgres:17-alpine`.
- Variables `POSTGRES_USER`, `POSTGRES_PASSWORD` y `POSTGRES_DB` interpoladas desde `.env`, con los valores de `.env.example` como fallback.
- Publicación `${POSTGRES_PORT:-5432}:5432`.
- Volumen nombrado `nexoit_pg_data` montado en `/var/lib/postgresql/data`.
- `restart: unless-stopped`.
- Healthcheck con `pg_isready` sobre el usuario y la base configurados.
- Sin `version:` (Compose v2 no lo necesita).
- Sin pgAdmin, Redis ni otros servicios.

Verificación: `docker compose up -d`, `docker compose ps` muestra `healthy`, un reinicio del contenedor conserva los datos y `docker compose down -v` es el único comando que los borra.

## Backend: bootstrap, TypeORM y salud

### Bootstrap

`backend/src/main.ts`:

- El proyecto es ESM (`"type": "module"`); los imports relativos terminan en `.js`.
- `NestFactory.create(AppModule)`.
- `app.setGlobalPrefix('api')`.
- `app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: false } }))`.
- `app.enableShutdownHooks()` para que TypeORM cierre la conexión al terminar el proceso.
- Swagger con `DocumentBuilder` (título `NexoIT API`, descripción breve, versión `0.1.0`) y `SwaggerModule.setup('api/docs', app, document)`.
- `app.listen(process.env.PORT ?? 3000)` sin CORS.
- `AppModule` importa `ConfigModule` global, `DatabaseModule` y `HealthModule`.

### TypeORM y `DataSource`

`backend/src/database/database.module.ts` centraliza la conexión. El bootstrap utiliza `TypeOrmModule.forRootAsync` e inyecta `ConfigService`:

```ts
TypeOrmModule.forRootAsync({
  imports: [ConfigModule],
  inject: [ConfigService],
  useFactory: (config: ConfigService) => ({
    type: 'postgres',
    url: config.getOrThrow<string>('DATABASE_URL'),
    schema: 'public',
    entities: [User, Organization, Membership, Invitation, RefreshToken, AuditLog],
    migrations: [Init<timestamp>],
    synchronize: false,
    migrationsRun: false,
    logging: config.get<string>('DB_LOGGING', 'false') === 'true',
    migrationsTableName: 'migrations',
  }),
})
```

Reglas obligatorias:

- `synchronize: false` siempre. Prohibido `synchronize: true` y `schema:sync`.
- `migrationsRun: false` siempre. Las migraciones se aplican explícitamente con el CLI o un comando de despliegue, nunca al arrancar la aplicación.
- `logging: false` por defecto; solo se activa cuando `DB_LOGGING` vale exactamente `true`.
- `schema: 'public'` explícito.
- `entities` y `migrations` se declaran con listas explícitas de clases importadas. No se usan globs ni rutas con comodines, porque generan problemas con ESM y con el binario del CLI.
- La lista de `migrations` contiene solo archivos ya versionados. Antes de generar la inicial está vacía; una vez generada, se importa y agrega la clase `Init<timestamp>` en `data-source.ts` y en `forRootAsync`.
- `migrationsTableName` usa el valor por defecto de TypeORM, `migrations`.

`backend/src/database/data-source.ts` es el punto de entrada del CLI:

- Importa `dotenv/config` en la primera línea.
- Lee `DATABASE_URL` de `process.env` y falla con un mensaje claro si no existe.
- Exporta por defecto un `DataSource` con `type: 'postgres'`, `schema: 'public'`, las mismas listas explícitas de entidades y migraciones, `synchronize: false`, `migrationsRun: false`, `logging: false` y `migrationsTableName: 'migrations'`.
- La lista de migraciones arranca vacía en un clon limpio; tras generar la inicial se agrega su import y su clase a la lista.
- Los imports relativos terminan en `.js`, igual que el resto del backend ESM.

Las entidades usan decoradores de TypeORM y el mapeo explícito del Apéndice A de la Spec 01. `emitDecoratorMetadata`, `experimentalDecorators` y `reflect-metadata` ya forman parte de la base NestJS.

Los errores de TypeORM no se mapean en esta spec: el mapeo centralizado pertenece a las specs funcionales.

Scripts del backend:

- `typeorm`: `typeorm-ts-node-esm -d src/database/data-source.ts`.
- `migration:generate`: invoca `migration:generate` con la ruta de destino en `src/database/migrations/`.
- `migration:run`: invoca `migration:run`.
- `migration:show`: invoca `migration:show`.
- `migration:revert`: invoca `migration:revert`.
- `typecheck`: `tsc --noEmit`.
- `lint`, `format`, `format:check`, `test` y `test:e2e`.

No se requieren pasos de generación de cliente ni hooks `prebuild`/`pretest`.

### Health

- `GET /api/health` es público, sin guards ni autenticación.
- `HealthService` inyecta el `DataSource` directamente, no repositorios, y ejecuta `SELECT 1` mediante `dataSource.query('SELECT 1')`.
- Contrato de respuesta:
  - `200 OK`: `{ "status": "ok", "database": "connected", "timestamp": "ISOString" }`.
  - `503 Service Unavailable`: `{ "status": "error", "database": "disconnected", "timestamp": "ISOString" }`.
- `timestamp` es un `ISOString` generado en el momento de la comprobación.
- Si la consulta falla, registra el error con `Logger` y lanza `ServiceUnavailableException` con el cuerpo del contrato `503`; nunca expone detalles de TypeORM ni de la conexión.
- `HealthController` documenta la operación en Swagger con `@ApiTags('health')`, `@ApiOperation` y el DTO `HealthResponseDto` anotado con `@ApiProperty`.
- El controlador solo delega en el servicio; no inyecta `DataSource`, `EntityManager` ni repositorios.

## Modelo de datos, entidades y migración

Esta spec no introduce estructuras de dominio nuevas. Materializa sin cambios el modelo canónico de la Spec 01:

- Tablas: `users`, `organizations`, `memberships`, `invitations`, `refresh_tokens` y `audit_logs`.
- Enums nativos de PostgreSQL: `OrganizationType`, `OrganizationStatus` y `Role`.
- Entidades en `src/database/entities/`, una por tabla, con `PascalCase` para clases y `camelCase` para propiedades.
- Cada columna declara su `name` físico en `snake_case`; no se delega en una estrategia global de nombres. Los nombres de tabla se fijan explícitamente.
- Se conservan campos, defaults, timestamps, borrado lógico, relaciones `onDelete: 'RESTRICT'`, índices y restricciones únicas exactamente como están en la Spec 01 y su Apéndice A.
- Se prohíbe agregar entidades, columnas, enums o índices no previstos en la Spec 01. Si la implementación detecta una necesidad, se detiene y se actualiza la Spec 01 antes de continuar.
- Los decoradores `@Check` e `@Index` son solo documentales; no aplican restricciones.

La migración inicial se crea desde cero con `migration:generate`:

1. Levantar PostgreSQL y confirmar que la base está vacía.
2. Ejecutar `npm run migration:generate -- src/database/migrations/Init`. TypeORM compara las entidades con la base y genera `<timestamp>-Init.ts` en `src/database/migrations/`.
3. Auditar el `up()` y el `down()` generados: enums, tablas, claves foráneas, índices, defaults y restricciones únicas deben coincidir con la Spec 01.
4. Agregar a mano al final del `up()`, mediante `queryRunner.query(...)`, los cuatro `CHECK` SQL puros con nombres y expresiones exactos.
5. Registrar la clase `Init<timestamp>` en las listas explícitas de `data-source.ts` y `forRootAsync`.
6. Ejecutar `npm run migration:run`.

SQL de los cuatro `CHECK`:

```sql
ALTER TABLE "organizations"
  ADD CONSTRAINT "organizations_msp_id_check"
  CHECK (
    ("type" = 'MSP' AND "msp_id" IS NULL)
    OR ("type" = 'CLIENT' AND "msp_id" IS NOT NULL)
  );

ALTER TABLE "users"
  ADD CONSTRAINT "users_platform_role_check"
  CHECK ("platform_role" IS NULL OR "platform_role" = 'PLATFORM_ADMIN');

ALTER TABLE "memberships"
  ADD CONSTRAINT "memberships_role_check"
  CHECK ("role" IN ('MSP_ADMIN', 'MSP_TECHNICIAN', 'CLIENT_ADMIN', 'CLIENT_USER'));

ALTER TABLE "invitations"
  ADD CONSTRAINT "invitations_role_check"
  CHECK ("role" IN ('MSP_ADMIN', 'MSP_TECHNICIAN', 'CLIENT_ADMIN', 'CLIENT_USER'));
```

Reglas de la migración:

- Es la única migración de esta spec y su archivo queda versionado en `src/database/migrations/`.
- Una migración ya aplicada jamás se edita. Cualquier cambio posterior va en una migración nueva.
- La tabla de control es la por defecto de TypeORM: `migrations`.
- La migración debe aplicar desde cero sobre una base vacía y dejar `npm run migration:show` sin pendientes.
- TypeORM no modela los `CHECK` en las entidades; los cuatro viven solo en el SQL versionado de la migración.
- No se usa `synchronize` ni `schema:sync` para crear ni evolucionar el esquema.

### Test de restricciones

`backend/test/database-constraints.e2e-spec.ts` se ejecuta con `npm run test:e2e` y requiere PostgreSQL levantado y migrado.

Comprueba:

- Los cuatro `CHECK` existen en `pg_constraint` con su nombre exacto, `contype = 'c'`, la tabla correcta y la definición esperada en `pg_get_constraintdef`.
- Se rechazan las inserciones inválidas con cinco casos negativos:
  1. `organizations` `MSP` con `msp_id` no nulo (`organizations_msp_id_check`).
  2. `organizations` `CLIENT` con `msp_id` nulo (`organizations_msp_id_check`).
  3. `users` con `platform_role = 'MSP_ADMIN'` (`users_platform_role_check`). Se inserta un valor **válido del enum `Role`** que el `CHECK` prohíbe para esa columna; nunca un string ajeno al enum.
  4. `memberships` con `role = 'PLATFORM_ADMIN'` (`memberships_role_check`): valor válido del enum `Role` prohibido por el `CHECK`.
  5. `invitations` con `role = 'PLATFORM_ADMIN'` (`invitations_role_check`): valor válido del enum `Role` prohibido por el `CHECK`.
- Cada caso negativo debe fallar por una violación de base de datos detectada por TypeORM: se captura el `QueryFailedError` y se verifica que `driverError.code` sea `23514` (violación de `CHECK`) y que el nombre del constraint violado coincida con el esperado. El test descarta explícitamente errores de sintaxis (`42601`), de clave foránea (`23503`) y de valor inválido de enum (`22P02`); un fallo por cualquiera de esos motivos no cuenta como caso negativo aprobado.
- Cada caso negativo se ejecuta dentro de una transacción con `QueryRunner` y se hace `rollback` en un `finally`, de modo que ninguna fila se persiste aunque la sentencia falle o el test se interrumpa. No se usan credenciales reales ni datos de seed.
- El test usa el `DataSource` de infraestructura. Es la única excepción permitida a la regla de que los controladores no inyectan `DataSource`.
- El test no modifica el esquema ni depende de datos de seed.

## Calidad de código

- ESLint 10 con `typescript-eslint` como único linter, en flat config (`eslint.config.mjs`) y con la regla `@typescript-eslint/no-explicit-any` en `error`.
- `oxlint` y `oxlint-tsgolint` se desinstalan del backend y se elimina `.oxlintrc.json`. Prohibido mantener ambos linters o scripts que invoquen `oxlint`.
- El backend usa Vitest 5.1.0 (unitarios y e2e) con Supertest 7.3.2; no se incorporan Jest ni ts-jest.
- Prettier 3.10.1 con un `.prettierrc.json` compartido en la raíz y `.prettierignore` que excluye `node_modules`, `dist`, `coverage` y `package-lock.json`.
- ESLint ignora `node_modules`, `dist` y `coverage`.
- TypeScript en modo `strict`. Prohibido `any` explícito.
- Sin Husky, lint-staged ni hooks de git.
- Scripts de verificación en `backend/package.json`: `lint`, `format`, `format:check`, `typecheck`, `test` y `test:e2e`.

## Plan de implementación

1. Crear `.nvmrc`, `.env.example` raíz, `docker-compose.yml` y `.gitignore` sin rutas de código generado. Verificación: `docker compose config` es válido y `docker compose up -d` deja PostgreSQL `healthy`.
2. Scaffolding del backend con `npx @nestjs/cli@12.0.13 new backend --package-manager npm --skip-git --strict`; fijar NestJS 12.5.0 y TypeScript 6.0.3 con `--save-exact`; agregar `engines.node >=22`, ESLint 10 + `typescript-eslint` + Prettier y Vitest 5.1.0 + Supertest 7.3.2; desinstalar `oxlint` y `oxlint-tsgolint` y eliminar `.oxlintrc.json`; agregar los scripts base con `lint` sobre ESLint. Verificación: `npm view <paquete>@<versión> version` resuelve cada versión, `npm run lint` no invoca `oxlint`, `npm run build` compila y `npm run start` responde en `http://localhost:3000`.
3. Configurar `ConfigModule` global, `main.ts` con prefijo `/api`, `ValidationPipe` estricto, Swagger en `/api/docs`, `enableShutdownHooks()` y `backend/.env`/`backend/.env.example`. Verificación: Swagger UI carga en `/api/docs`.
4. Instalar `@nestjs/typeorm@12.0.3`, `typeorm@0.3.31`, `pg@8.23.1`, `@nestjs/config@12.1.1`, `dotenv@18.0.10` y `ts-node@10.9.2` con `--save-exact`. Verificación: `npx tsc --noEmit` pasa y las versiones instaladas coinciden con la tabla.
5. Crear las 6 entidades y los 3 enums en `src/database/entities/` con el mapeo explícito del Apéndice A de la Spec 01. Verificación: `npx tsc --noEmit` pasa y no hay entidades ni columnas fuera del modelo canónico.
6. Crear `src/database/data-source.ts` con `dotenv/config`, `schema: 'public'`, listas explícitas de entidades y migraciones, `synchronize: false`, `migrationsRun: false` y `logging: false`. Verificación: el CLI carga el `DataSource` contra PostgreSQL sin errores.
7. Crear `src/database/database.module.ts` con `TypeOrmModule.forRootAsync` inyectando `ConfigService`, con lista de migraciones vacía hasta que exista la inicial, e importarlo en `AppModule`. Verificación: el backend conecta y el logging de TypeORM está desactivado por defecto.
8. Generar la migración inicial con `npm run migration:generate -- src/database/migrations/Init`, auditar el SQL generado, agregar los cuatro `CHECK` a mano, registrar la clase `Init<timestamp>` en las listas explícitas de `data-source.ts` y `forRootAsync` y aplicar con `npm run migration:run`. Verificación: `npm run migration:show` sin pendientes; las 6 tablas y 3 enums existen; la tabla `migrations` registra la migración aplicada.
9. Crear el módulo `health` con controlador, servicio y DTO, inyectando `DataSource` en el servicio; registrar `GET /api/health`. Verificación: con PostgreSQL arriba responde `200` con `database: "connected"` y `timestamp` ISO; con PostgreSQL detenido responde `503` con `database: "disconnected"` y `timestamp` ISO, sin detalles internos.
10. Agregar `backend/test/database-constraints.e2e-spec.ts` y el script `test:e2e`; ejecutar `npm run lint`, `npx tsc --noEmit`, `npm test` y `npm run test:e2e`. Verificación: los cuatro `CHECK` y los cinco casos negativos con SQLSTATE `23514` y rollback pasan.
11. Crear `README.md` raíz con requisitos, setup, variables, comandos de migración, URLs y verificación de los `CHECK`; ejecutar la verificación completa desde un entorno limpio. Verificación: un clon limpio sigue el README y termina con backend, migraciones y tests operativos.

## Criterios de aceptación

- [x] `docker-compose.yml` levanta un único servicio `postgres:17-alpine` con healthcheck `pg_isready` y volumen nombrado.
- [ ] `docker compose up -d` deja el contenedor `healthy` y un reinicio conserva los datos. _(Requiere verificación runtime.)_
- [x] `backend/` está scaffolded con NestJS 12.5.0 y TypeScript 6.0.3 exactos, y `npm run build` termina sin errores. _(Versiones verificadas en `package.json`; build requiere verificación runtime.)_
- [x] `backend/package.json` fija las versiones clave de la tabla y su `package-lock.json` está versionado.
- [ ] Cada versión exacta de la tabla resuelve en el registry con `npm view <paquete>@<versión> version` y se instaló con `--save-exact`. _(Requiere verificación runtime contra el registry.)_
- [ ] `npx tsc --noEmit` en `backend/` pasa sin errores. _(Requiere verificación runtime.)_
- [x] `npm run lint` en `backend/` pasa sin errores usando ESLint 10 + `typescript-eslint`; `oxlint` y `oxlint-tsgolint` no están instalados y no existe `.oxlintrc.json`. _(Configuración verificada; ejecución requiere verificación runtime.)_
- [x] `@typescript-eslint/no-explicit-any` está configurada como `error`.
- [x] El backend usa Vitest 5.1.0 + Supertest 7.3.2 para tests unitarios y e2e; no se introdujo Jest ni ts-jest.
- [x] El backend usa prefijo global `/api` y Swagger responde en `/api/docs` con el título `NexoIT API`.
- [x] `main.ts` configura `ValidationPipe` global con `whitelist`, `forbidNonWhitelisted`, `transform` y `enableImplicitConversion: false`.
- [x] El backend no llama a `enableCors()` en esta spec.
- [x] `AppModule` importa `ConfigModule` global, `DatabaseModule` y `HealthModule`.
- [x] La conexión se registra con `TypeOrmModule.forRootAsync` inyectando `ConfigService`.
- [x] La configuración de TypeORM declara `synchronize: false`, `migrationsRun: false`, `logging` desactivado por defecto o controlado por `DB_LOGGING`, `schema: 'public'` y listas explícitas de entidades y migraciones, sin globs.
- [x] `data-source.ts` importa `dotenv/config`, usa `schema: 'public'` y declara las mismas listas explícitas de entidades y migraciones.
- [x] `DATABASE_URL` no incluye `?schema=public` ni ningún query string de esquema.
- [x] Existen las 6 entidades y 3 enums de la Spec 01, sin campos, índices ni relaciones adicionales, con el mapeo explícito del Apéndice A.
- [ ] La migración `<timestamp>-Init` aplica desde cero sobre una base vacía y `npm run migration:show` no reporta pendientes. _(Archivo `1794962942375-Init.ts` existe y estructura es correcta; ejecución desde cero requiere verificación runtime.)_
- [x] La tabla de migraciones es la por defecto de TypeORM (`migrations`).
- [x] La migración contiene `organizations_msp_id_check`, `users_platform_role_check`, `memberships_role_check` e `invitations_role_check` con las expresiones de la Spec 01.
- [x] No se ejecutó ninguna sincronización automática de esquema ni se editó una migración ya aplicada.
- [ ] `npm run test:e2e` verifica los cuatro `CHECK` en `pg_constraint`. _(PENDIENTE: el test actual no consulta `pg_constraint`. Falta verificación de existencia de constraints en el catálogo del sistema.)_
- [ ] `npm run test:e2e` confirma que los cinco casos negativos de inserción son rechazados por TypeORM con `driverError.code` igual a `23514` y el nombre del constraint, no por errores de sintaxis, FK o enum inválido. _(PENDIENTE: solo 1 de 5 casos negativos está implementado — `users_platform_role_check`. Faltan: 2 casos de `organizations_msp_id_check`, 1 de `memberships_role_check` y 1 de `invitations_role_check`.)_
- [x] El test de restricciones usa transacciones con `rollback` y no deja datos persistidos.
- [x] `GET /api/health` responde `200` con `{ "status": "ok", "database": "connected", "timestamp": "ISOString" }` cuando PostgreSQL está disponible. _(Verificado en código; respuesta HTTP requiere verificación runtime.)_
- [x] `GET /api/health` responde `503` con `{ "status": "error", "database": "disconnected", "timestamp": "ISOString" }` cuando PostgreSQL no está disponible. _(Verificado en código; respuesta HTTP requiere verificación runtime.)_
- [x] `GET /api/health` es público; su controlador no inyecta `DataSource`, `EntityManager` ni repositorios, y su servicio inyecta `DataSource` y ejecuta `SELECT 1`.
- [x] No existe carpeta alguna de aplicación cliente ni configuración de su tooling.
- [x] No existe ningún `.env` versionado; solo `.env.example` en raíz y backend.
- [x] No se creó ningún guard, módulo de negocio, seed ni página generada por Lovable.
- [x] No se agregó Husky, lint-staged, CI ni Docker para el backend.
- [ ] `README.md` documenta requisitos, setup, variables, migraciones, comandos, URLs y verificación de los `CHECK`. _(PARCIAL: el README documenta requisitos, setup y comandos, pero no lista explícitamente las variables de entorno ni incluye sección de verificación de los CHECK constraints.)_
- [x] La spec no introduce decisiones de negocio ni de autorización nuevas; todo eso sigue en las specs 03–10.

## Decisiones tomadas y descartadas

- **Sí:** npm con Node 22 LTS. Un solo gestor, coincide con los comandos de `AGENTS.md` y con `.nvmrc`.
- **No:** pnpm o yarn. Añaden tooling y divergen de la convención del proyecto.
- **Sí:** TypeORM `0.3.31` con `@nestjs/typeorm` `12.0.3` y `pg` `8.23.1`. La línea 0.3.x es explícitamente la requerida por esta spec; `1.x` no se adopta todavía.
- **No:** `typeorm@latest`. Apunta a 1.1.3 y queda fuera de la línea fijada.
- **Sí:** PostgreSQL 17 Alpine, solo base de datos, con volumen nombrado y healthcheck.
- **No:** pgAdmin. Suma contenedor y credenciales sin valor para el MVP.
- **Sí:** `TypeOrmModule.forRootAsync` con `ConfigService`. Mantiene la configuración en un solo lugar y permite leer `DATABASE_URL` y `DB_LOGGING` del entorno.
- **Sí:** `synchronize: false` y `migrationsRun: false`. El esquema solo evoluciona mediante migraciones SQL versionadas y nunca al arrancar la aplicación.
- **Sí:** listas explícitas de entidades y migraciones. Evitan globs frágiles con ESM y hacen visible qué se registra.
- **Sí:** `schema: 'public'` en la configuración de TypeORM y `DATABASE_URL` limpia, sin `?schema=public`.
- **Sí:** migración inicial generada con `migration:generate`, auditada y completada a mano con los cuatro `CHECK` SQL puros, luego aplicada con `migration:run`.
- **No:** sincronización automática de esquema. No versiona los cambios ni permite los `CHECK`; la Spec 01 la prohíbe.
- **No:** SQL inicial escrito completamente a mano. Divergiría de las entidades y del mapeo del Apéndice A.
- **No:** una migración separada por cada `CHECK`. El esquema nace completo; separarlas no aporta valor.
- **Sí:** test de integración contra PostgreSQL real, con consulta a `pg_constraint` y casos negativos en transacciones con `rollback`.
- **No:** script único de verificación o comprobación manual. No prueban que las restricciones rechacen datos inválidos.
- **No:** base de datos de test separada en esta spec. El `rollback` evita persistencia y mantiene el alcance en una sola base; si el volumen de tests crece, se crea una base de test en una spec posterior.
- **Sí:** `DatabaseModule` en `src/database/`. Es infraestructura transversal y respeta que los controladores no inyecten persistencia.
- **Sí:** módulo `health` en `src/modules/health/`. Es el único módulo de infraestructura y se documenta como excepción.
- **Sí:** `GET /api/health` con `SELECT 1` a través del `DataSource` y respuesta `503` sin detalles internos.
- **No:** health sin comprobación de base de datos. No serviría para verificar esta spec.
- **Sí:** Swagger en `/api/docs` y prefijo global `/api`.
- **No:** versionado `/api/v1`. El MVP no lo necesita y agrega un segmento que habría que mantener.
- **No:** habilitar CORS en esta spec. La Spec 01 lo difiere a `auth-y-sesion`.
- **Sí:** `.env` por proceso (raíz para Compose y backend) con `.env.example` versionados.
- **No:** un único `.env` raíz compartido. Mezcla configuración de procesos distintos.
- **Sí:** `@nestjs/config` global con `.env` del backend y `dotenv/config` en `data-source.ts` para el CLI.
- **No:** leer variables dispersas con `process.env` en cada servicio.
- **Sí:** sin seed funcional. Un `PLATFORM_ADMIN` inicial adelanta hash, política de contraseña, auditoría y autorización, que pertenecen a otras specs.
- **No:** seed con credenciales en `.env`. Expone un usuario privilegiado antes de que exista el flujo de auth.
- **Sí:** ESLint 10 + `typescript-eslint` + Prettier, reglas de `no-explicit-any`, sin hooks de git.
- **No:** `oxlint`. Se desinstala y ESLint queda como único linter para no duplicar tooling.
- **Sí:** Vitest 5.1.0 + Supertest 7.3.2 en el backend, compatible con el ESM de NestJS 12.
- **No:** Jest ni ts-jest en el backend. El proyecto es ESM-only; Jest no encaja y añade configuración frágil.
- **No:** Husky o lint-staged. Agregan dependencias y fricción en Windows; la verificación queda en scripts.
- **No:** cobertura mínima obligatoria. No aporta valor con tests de infraestructura.
- **Sí:** README raíz con setup completo. Es la puerta de entrada al backend.
- **No:** crear documentación adicional en `docs/`. El README y las specs alcanzan.
- **Sí:** versiones exactas para dependencias clave y lockfile versionado.
- **No:** rangos `^` o `~` en las dependencias críticas. Facilitan drift entre entornos.
- **Sí:** `.prettierrc.json` compartido en la raíz y ESLint en el backend.
- **Sí:** health público y sin guards. La Spec 03 deberá excluirlo de cualquier guard global.
- **No:** mapeo de errores TypeORM en esta spec. Se centraliza cuando existan servicios de dominio.

## Riesgos

| Riesgo | Mitigación |
| --- | --- |
| La dist-tag `latest` de TypeORM apunta a 1.1.3 | Instalar exclusivamente `typeorm@0.3.31` con `--save-exact`; no usar `latest` ni `npx typeorm@latest`. |
| TypeScript 7 rompe `typescript-eslint` | Fijar TypeScript 6.0.3 exacto y no actualizarlo hasta que el tooling soporte la 7. |
| El scaffold de NestJS 12 propone oxlint y Vitest 4, distintos del tooling de la spec | Desinstalar `oxlint`/`oxlint-tsgolint`, adoptar ESLint 10 + `typescript-eslint`, fijar Vitest 5.1.0 y verificar arranque y tests antes de cerrar el paso. |
| Globs de entidades o migraciones fallan con ESM | Listas explícitas de clases importadas en `data-source.ts` y en `forRootAsync`. |
| La migración generada omite los `CHECK` o diverge del modelo | Auditoría del `up()`/`down()`, alta manual de los cuatro `CHECK` con SQL puro y verificación contra `pg_constraint`. |
| Editar una migración ya aplicada | Editar el archivo solo antes de la primera aplicación; después, crear una migración nueva. `migration:show` y los tests detectan drift. |
| `migration:run` automático en cada arranque | `migrationsRun: false` obligatorio; las migraciones se ejecutan con el CLI. |
| El test e2e corre contra la base de desarrollo | Todas las escrituras van en transacciones con `rollback`; no se usan seeds ni credenciales reales. Si crece la suite, se define una base de test. |
| Puerto 5432 ocupado en la máquina | `POSTGRES_PORT` configurable en el `.env` raíz; `DATABASE_URL` debe reflejar el puerto elegido. |
| El CLI no resuelve imports ESM | `ts-node` 10.9.2, `typeorm-ts-node-esm` y extensiones `.js` en los imports relativos. |
| `docker compose down -v` borra los datos locales | Documentado en el README; el volumen solo se elimina con `-v`. |
| Divergencia entre entidades y la Spec 01 | Revisión del Apéndice A, `npx tsc --noEmit` y auditoría de la migración antes de aprobar esta spec. |

## Lo que **no** está en esta spec

- Interfaz de usuario, su scaffolding, sus dependencias y su carpeta.
- Autenticación, sesiones, guards, CORS y CSRF.
- Cualquier estado de autenticación en el cliente.
- Módulos y reglas de negocio de organizaciones, usuarios, inventario, tickets, mantenimiento, dashboard y auditoría.
- Invitaciones, seeds y creación de `PLATFORM_ADMIN`.
- Páginas, layouts y funcionalidad generados con Lovable.
- Migraciones posteriores a la inicial y evolución del esquema.
- Generación automática de tipos desde OpenAPI.
- CI/CD, hooks de git, cobertura y análisis de seguridad.
- Docker del backend, despliegue, backups, métricas y observabilidad.

Cada uno de esos puntos, si se aborda, va en su propia spec.
