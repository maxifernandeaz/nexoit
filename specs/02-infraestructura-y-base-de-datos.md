# SPEC 02 — Infraestructura y base de datos

> **Estado:** Aprobado
> **Depende de:** SPEC 01
> **Fecha:** 2026-11-15
> **Objetivo:** Dejar el monorepo operable de punta a punta con backend NestJS, frontend Vite, PostgreSQL en Docker Compose, Prisma con la migración inicial del modelo canónico y los cuatro `CHECK` SQL verificados, más `ValidationPipe` global, Swagger y un endpoint de salud.

## Por qué existe esta spec

La Spec 01 fijó la arquitectura, el modelo de dominio y los límites del MVP, pero no creó código. Esta spec materializa esa base: carpetas `backend/` y `frontend/`, PostgreSQL local, el esquema Prisma canónico, su primera migración y la verificación de las restricciones SQL que Prisma no modela.

Sin esta spec no existe un entorno ejecutable donde implementar `auth-y-sesion` ni los módulos funcionales. Todas las specs posteriores asumen que el backend levanta, migra y responde, y que el frontend puede consumir la API.

## Alcance

**Incluido:**

- Estructura del monorepo con `backend/` y `frontend/` planos, sin workspaces.
- `docker-compose.yml` con PostgreSQL 17 y volumen persistente.
- Scaffolding de `backend/` con NestJS 12 (ESM), TypeScript 6.0 en modo `strict`, ESLint 10 + `typescript-eslint`, Prettier y Vitest + Supertest.
- `ValidationPipe` global con validación estricta, prefijo global `/api` y Swagger en `/api/docs`.
- `@nestjs/config` con carga de `.env` del backend.
- Prisma 7 con generador `prisma-client`, driver adapter `@prisma/adapter-pg` y `prisma.config.ts`.
- `backend/prisma/schema.prisma` con el modelo canónico de la Spec 01 (6 modelos y 3 enums), sin cambios.
- Migración inicial versionada que crea el esquema y los cuatro `CHECK` SQL de la Spec 01.
- Test de integración que verifica los cuatro `CHECK` en `pg_constraint` y casos negativos con rollback.
- `PrismaModule` global con `PrismaService` y ciclo de vida conectado a Nest.
- Módulo `health` con `GET /api/health` y comprobación de base de datos.
- Scaffolding de `frontend/` con Vite 8, React 19, TypeScript 6.0, Tailwind CSS 4 y `shadcn/ui`.
- Alias `@/*`, `components.json`, cliente Axios con `withCredentials: true`, `QueryClientProvider` y proxy de Vite `/api` en desarrollo.
- Test smoke de frontend con Vitest y Testing Library.
- README raíz con requisitos, setup, comandos, URLs y verificación.
- Variables de entorno de ejemplo versionadas para raíz, backend y frontend.

**Fuera del alcance (specs futuras):**

- Login, refresh, logout, guards, sesiones, selección de organización, CORS y CSRF (Spec 03).
- `stores/auth-store.ts` y cualquier lógica de autenticación en el cliente (Spec 03).
- DTOs, controladores y reglas de negocio de organizaciones, usuarios, inventario, tickets, mantenimiento, dashboard y auditoría.
- Integración de páginas generadas con Lovable; esta spec solo prepara el terreno y los componentes base.
- Datos iniciales o `PLATFORM_ADMIN` de seed.
- Migraciones posteriores a `init` y cambios futuros del esquema.
- Generación de tipos del frontend desde OpenAPI.
- CI/CD, Husky, lint-staged, hooks de git, cobertura mínima y análisis de seguridad automatizado.
- Despliegue en producción, Docker de backend/frontend, backups, alta disponibilidad, métricas y observabilidad.
- pgAdmin, Redis, colas y cualquier servicio adicional en Compose.

## Versiones fijadas

Versiones verificadas contra el registro público de npm el 2026-11-15 con `npm view <paquete> version` y `npm view <paquete>@<versión> version`. Cada versión exacta de la tabla existe como release estable publicado; no se usan versiones inexistentes ni rangos. Las dependencias clave se fijan con versión exacta (sin `^` ni `~`), se instalan con `--save-exact` y `package-lock.json` se versiona en cada app.

Líneas estables vigentes confirmadas:

- NestJS `12.5.0` (coincide con la dist-tag `latest` de `@nestjs/core`).
- TypeScript `6.0.3` (línea 6.x; la dist-tag `latest` es `7.0.2`, excluida por incompatibilidad con `typescript-eslint` 8.72.2, que soporta `>=4.8.4 <6.1.0`).
- Prisma `7.10.1` (la dist-tag `latest` es `8.0.0-rc.33`, un release candidate que no se instala).
- Vite `8.3.8`, React `19.3.1`, `dotenv` `18.0.10`, `shadcn` `4.23.0`, ESLint `10.15.0` y Vitest `5.1.0`.

| Componente | Versión | Nota |
| --- | --- | --- |
| Node.js | 22 LTS | `.nvmrc` en la raíz con `22`. |
| npm | Incluido con Node 22 | Único gestor del monorepo. |
| NestJS | 12.5.0 | `@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express` y `@nestjs/testing`. |
| Nest CLI | 12.0.13 | Se ejecuta con `npx`, sin instalación global. |
| `@nestjs/swagger` | 12.1.2 | Swagger en `/api/docs`. |
| `@nestjs/config` | 12.1.1 | `ConfigModule` global. |
| Prisma CLI y Client | 7.10.1 | `prisma`, `@prisma/client` y `@prisma/adapter-pg`. No usar la dist-tag `latest`, que apunta a 8.0.0-rc. |
| `pg` | 8.23.1 | Driver de `@prisma/adapter-pg`. |
| `dotenv` | 18.0.10 | Requerido por `prisma.config.ts`; Prisma 7 no carga `.env` solo. |
| TypeScript | 6.0.3 | Exacta. TypeScript 7 no es compatible con `typescript-eslint` 8.72.2 (soporta `>=4.8.4 <6.1.0`). |
| `class-validator` | 0.15.1 | Requerido por `ValidationPipe`. |
| `class-transformer` | 0.5.1 | Requerido por `ValidationPipe`. |
| Vitest / Supertest / `@types/supertest` | 5.1.0 / 7.3.2 / 7.2.1 | Tests de backend (unitarios y e2e) sobre ESM. |
| React / React DOM | 19.3.1 | Frontend. |
| Vite / `@vitejs/plugin-react` | 8.3.8 / 6.3.0 | Frontend. |
| Tailwind CSS / `@tailwindcss/vite` | 4.3.5 / 4.3.5 | Tailwind v4 sin `tailwind.config.js`. |
| `shadcn` CLI | 4.23.0 | Inicialización y componente `button`. |
| `@tanstack/react-query` | 5.107.1 | Estado remoto. |
| Axios | 1.21.1 | Cliente HTTP. |
| Vitest / Testing Library | 5.1.0 / 16.3.3 | Tests de frontend. |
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
├─ backend/
│  ├─ prisma/
│  │  ├─ schema.prisma
│  │  └─ migrations/
│  │     └─ <timestamp>_init/migration.sql
│  ├─ prisma.config.ts
│  ├─ .env.example
│  ├─ eslint.config.mjs
│  ├─ package.json
│  ├─ src/
│  │  ├─ app.module.ts
│  │  ├─ main.ts
│  │  ├─ common/
│  │  │  └─ prisma/
│  │  │     ├─ prisma.module.ts
│  │  │     └─ prisma.service.ts
│  │  ├─ modules/
│  │  │  └─ health/
│  │  │     ├─ dto/health-response.dto.ts
│  │  │     ├─ health.controller.ts
│  │  │     ├─ health.module.ts
│  │  │     └─ health.service.ts
│  │  └─ generated/prisma/        # generado por Prisma, gitignored
│  ├─ test/
│  │  └─ database-constraints.e2e-spec.ts
│  ├─ tsconfig.json
│  ├─ vitest.config.ts
│  └─ vitest.config.e2e.ts
└─ frontend/
   ├─ .env.example
   ├─ components.json
   ├─ package.json
   ├─ vite.config.ts
   ├─ vitest.config.ts
   ├─ tsconfig.app.json
   └─ src/
      ├─ App.tsx
      ├─ App.test.tsx
      ├─ main.tsx
      ├─ index.css
      ├─ setupTests.ts
      ├─ components/
      │  ├─ ui/button.tsx
      │  └─ layout/.gitkeep
      ├─ features/.gitkeep
      ├─ hooks/use-health.ts
      ├─ lib/
      │  ├─ api/client.ts
      │  ├─ api/client.test.ts
      │  ├─ api/health.ts
      │  └─ utils.ts
      ├─ pages/.gitkeep
      └─ types/.gitkeep
```

No se crean subcarpetas de `features/` por dominio ni `stores/`: pertenecen a las specs funcionales y de auth.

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
| `backend/.env` | `DATABASE_URL` | `postgresql://nexoit:nexoit_dev@localhost:5432/nexoit?schema=public` | Conexión de Prisma y del adapter. |
| `backend/.env` | `CORS_ORIGIN` | `http://localhost:5173` | Reservada; CORS se habilita en la Spec 03. No se usa todavía. |
| `frontend/.env` | `VITE_API_URL` | vacío en desarrollo | Base de Axios. Vacío usa `/api` con el proxy de Vite; en producción se define la URL absoluta. |

Reglas:

- `ConfigModule.forRoot({ isGlobal: true, cache: true })` carga `backend/.env` porque los comandos y procesos del backend se ejecutan desde `backend/`.
- `prisma.config.ts` importa `dotenv/config` y obtiene `DATABASE_URL` con `env('DATABASE_URL')`.
- Las variables obligatorias del backend son `DATABASE_URL` y `PORT`. Si faltan, el arranque falla con un mensaje claro y sin exponer valores.
- El backend no habilita CORS en esta spec. En desarrollo, el proxy de Vite evita la necesidad.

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

## Backend: bootstrap, Prisma y salud

### Bootstrap

`backend/src/main.ts`:

- El proyecto es ESM (`"type": "module"`); los imports relativos terminan en `.js`.
- `NestFactory.create(AppModule)`.
- `app.setGlobalPrefix('api')`.
- `app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: false } }))`.
- `app.enableShutdownHooks()` para que `PrismaService` cierre la conexión.
- Swagger con `DocumentBuilder` (título `NexoIT API`, descripción breve, versión `0.1.0`) y `SwaggerModule.setup('api/docs', app, document)`.
- `app.listen(process.env.PORT ?? 3000)` sin CORS.
- `AppModule` importa `ConfigModule` global, `PrismaModule` y `HealthModule`.

### Prisma 7

`backend/prisma/schema.prisma` contiene solo los bloques de infraestructura y el modelo canónico copiado literalmente de la Spec 01:

```prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

datasource db {
  provider = "postgresql"
}
```

- La URL no vive en `schema.prisma`: Prisma 7 la toma de `prisma.config.ts`.
- El cliente generado se importa desde `src/generated/prisma` y se agrega a `.gitignore`.
- `backend/prisma.config.ts` define `schema`, `migrations.path` y `datasource.url` con `env('DATABASE_URL')`, e importa `dotenv/config`.
- `PrismaService` extiende `PrismaClient`, recibe `ConfigService`, construye `new PrismaPg({ connectionString })` y pasa `{ adapter }` a `super`. Implementa `onModuleInit` con `$connect` y `onModuleDestroy` con `$disconnect`.
- `PrismaModule` es `@Global()` y exporta `PrismaService`. Los controladores de dominio siguen sin inyectar Prisma; solo los servicios lo usan.
- Los errores de Prisma no se mapean en esta spec: el mapeo centralizado pertenece a las specs funcionales.
- Scripts: `prisma:generate`, `prisma:migrate`, `prisma:deploy`, `typecheck` (`tsc --noEmit`), `prebuild`, `prestart:dev`, `pretest` y `pretest:e2e` ejecutan `prisma generate` para que un clon limpio compile sin pasos manuales.

### Health

- `GET /api/health` es público, sin guards ni autenticación.
- `HealthService` ejecuta `SELECT 1` con `PrismaService.$queryRaw` y devuelve `{ status: 'ok', database: 'up' }`.
- Si la consulta falla, registra el error con `Logger` y lanza `ServiceUnavailableException` con un mensaje genérico; nunca expone detalles de Prisma ni de la conexión.
- `HealthController` documenta la operación en Swagger con `@ApiTags('health')`, `@ApiOperation` y el DTO `HealthResponseDto` anotado con `@ApiProperty`.
- El controlador solo delega en el servicio; no inyecta `PrismaService`.

## Frontend: Vite, Tailwind, shadcn/ui y cliente API

- Scaffold con `create-vite` usando el template `react-ts` y dependencias fijadas a las versiones de la tabla.
- Tailwind CSS 4 mediante `@tailwindcss/vite`; `src/index.css` importa `tailwindcss` y define las variables del tema de `shadcn/ui`. Sin `tailwind.config.js`.
- `npx shadcn@4.23.0 init` genera `components.json`, `src/lib/utils.ts` y las variables CSS; se agrega el componente `button` como validación del pipeline.
- Alias `@/*` → `src/*` en `tsconfig.app.json` y en `resolve.alias` de `vite.config.ts`. `components.json` usa `@/components`, `@/components/ui`, `@/lib/utils` y `@/hooks`.
- `src/lib/api/client.ts` crea una instancia Axios con `baseURL: import.meta.env.VITE_API_URL || '/api'` y `withCredentials: true`.
- `src/lib/api/health.ts` expone `getHealth()` tipado contra la respuesta del backend.
- `src/hooks/use-health.ts` usa `useQuery` con la key `['health']`.
- `src/main.tsx` monta `QueryClientProvider` con un `QueryClient` único y renderiza `App`.
- `App.tsx` es un placeholder mínimo: título, un `Button` de `shadcn/ui` y un panel de estado con `data-testid="health-status"` que muestra `ok` o `unavailable` según `useHealth`.
- `vite.config.ts` define `server.proxy['/api'] = 'http://localhost:3000'` en desarrollo. En producción se usa `VITE_API_URL`.
- Sin lógica de negocio, sin permisos y sin persistencia de tokens.
- Vitest con `jsdom` y `@testing-library/jest-dom`:
  - `src/App.test.tsx` mockea `getHealth`, renderiza `App` dentro de `QueryClientProvider` y verifica el estado mostrado.
  - `src/lib/api/client.test.ts` verifica `withCredentials === true` y el `baseURL` por defecto `/api`.
- Scripts: `dev`, `build`, `preview`, `lint`, `format`, `format:check`, `typecheck` (`tsc -b`), `test` (`vitest run`) y `test:watch`.

## Modelo de datos y migración

Esta spec no introduce estructuras de dominio nuevas. Materializa sin cambios el modelo canónico de la Spec 01:

- Tablas: `users`, `organizations`, `memberships`, `invitations`, `refresh_tokens` y `audit_logs`.
- Enums: `OrganizationType`, `OrganizationStatus` y `Role`.
- Se conservan nombres de modelos, campos, `@map`/`@@map`, `@default`, `@updatedAt`, relaciones `onDelete: Restrict`, índices y restricciones únicas exactamente como están en la Spec 01.
- Se prohíbe agregar modelos, columnas, enums o índices no previstos en la Spec 01. Si la implementación detecta una necesidad, se detiene y se actualiza la Spec 01 antes de continuar.

La migración inicial se crea con `npx prisma migrate dev --create-only --name init`, se edita una sola vez antes de aplicarla y se aplica con `npx prisma migrate dev`. El SQL generado por Prisma debe contener los enums, tablas, claves foráneas, índices y restricciones únicas; luego se agregan al final los cuatro `CHECK` de la Spec 01, con nombres y expresiones exactos:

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

- Es la única migración de esta spec y su carpeta queda versionada con `migration_lock.toml` con `provider = "postgresql"`.
- No se usa `prisma db push` para crear ni evolucionar el esquema.
- Una migración ya aplicada no se edita: su checksum es inmutable. Cualquier cambio posterior va en una migración nueva.
- La migración debe aplicar desde cero sobre una base vacía y dejar `prisma migrate status` sin pendientes.
- Prisma no modela `CHECK` en `schema.prisma`; los cuatro viven solo en el SQL versionado.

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
- Cada caso negativo debe fallar específicamente por violación de `CHECK`: el error debe exponer SQLSTATE `23514` y el nombre del constraint violado. El test descarta explícitamente errores de sintaxis (`42601`), de clave foránea (`23503`) y de valor inválido de enum (`22P02`); un fallo por cualquiera de esos motivos no cuenta como caso negativo aprobado.
- Cada caso negativo se ejecuta dentro de una transacción con rollback y con datos ficticios mínimos. No se persisten filas ni se usan credenciales reales.
- El test no modifica el esquema ni depende de datos de seed.

## Calidad de código

- ESLint flat config en backend y frontend, con `typescript-eslint` y la regla `@typescript-eslint/no-explicit-any` en `error`.
- El backend usa Vitest 5.1.0 (unitarios y e2e) con Supertest 7.3.2; no se incorporan Jest, ts-jest ni oxlint.
- Prettier 3.10.1 con un `.prettierrc.json` compartido en la raíz y `.prettierignore` que excluye `node_modules`, `dist`, `coverage`, `package-lock.json` y `backend/src/generated`.
- ESLint ignora `backend/src/generated/**`.
- TypeScript en modo `strict` en ambas apps. Prohibido `any` explícito.
- Sin Husky, lint-staged ni hooks de git.
- Scripts de verificación disponibles en cada `package.json`: `lint`, `format`, `format:check`, `typecheck`, `test` y, en el backend, `test:e2e`.

## Plan de implementación

1. Crear `.nvmrc`, `.env.example` raíz, `docker-compose.yml` y actualizar `.gitignore` con `backend/src/generated/`. Verificación: `docker compose config` es válido, `docker compose up -d` deja PostgreSQL `healthy`.
2. Scaffolding del backend con `npx @nestjs/cli@12.0.13 new backend --package-manager npm --skip-git --strict`; fijar NestJS 12.5.0 y TypeScript 6.0.3 con `--save-exact`; agregar `engines.node >=22`, ESLint 10 + `typescript-eslint` + Prettier y Vitest 5.1.0 + Supertest 7.3.2, sustituyendo oxlint y la versión de Vitest del scaffold, más los scripts base. Verificación: cada versión fijada resuelve con `npm view <paquete>@<versión> version`, `npm run build` y `npm run start` responden en `http://localhost:3000`.
3. Configurar `ConfigModule` global, `main.ts` con prefijo `/api`, `ValidationPipe` estricto, Swagger en `/api/docs`, `enableShutdownHooks()` y `backend/.env`/`backend/.env.example`. Verificación: Swagger UI carga en `/api/docs`.
4. Instalar Prisma 7.10.1, `@prisma/client`, `@prisma/adapter-pg`, `pg` y `dotenv` con `--save-exact`; crear `backend/prisma/schema.prisma` con los bloques de infraestructura y el modelo canónico de la Spec 01, y `backend/prisma.config.ts`. Verificación: `npx prisma validate` y `npm run prisma:generate` terminan sin errores.
5. Crear la migración inicial con `npx prisma migrate dev --create-only --name init`, agregar los cuatro `CHECK` al SQL generado y aplicarla con `npx prisma migrate dev`. Verificación: `npx prisma migrate status` sin pendientes y las 6 tablas y 3 enums presentes.
6. Crear `PrismaModule` global y `PrismaService` con `PrismaPg`, `$connect` y `$disconnect`; importarlo en `AppModule`. Verificación: el backend arranca y conecta sin errores de adaptador.
7. Crear el módulo `health` con controlador, servicio y DTO; registrar `GET /api/health`. Verificación: con PostgreSQL arriba responde `200` con `database: "up"`; con PostgreSQL detenido responde `503` sin detalles internos.
8. Agregar `backend/test/database-constraints.e2e-spec.ts` y el script `test:e2e`; ejecutar `npm run lint`, `npx tsc --noEmit`, `npm test` y `npm run test:e2e`. Verificación: los cuatro `CHECK` y los casos negativos pasan.
9. Scaffolding del frontend con `create-vite` template `react-ts`; fijar React 19.3.1, Vite 8.3.8 y TypeScript 6.0.3 con `--save-exact`; instalar Tailwind 4 y `@tailwindcss/vite`, configurar `@/*`, `shadcn@4.23.0 init` y agregar `button`. Verificación: `npm run dev` renderiza un `Button` con estilos de Tailwind.
10. Crear cliente Axios, `getHealth`, `useHealth`, `QueryClientProvider`, `App` placeholder, `frontend/.env.example` y el proxy `/api` en Vite. Verificación: con backend y frontend arriba, el panel muestra `ok`.
11. Configurar ESLint, Prettier, Vitest, `jsdom` y Testing Library; agregar los dos tests smoke y los scripts de calidad. Verificación: `npm run lint`, `npm run typecheck`, `npm run test` y `npm run build` pasan.
12. Crear `README.md` raíz con requisitos, setup, variables, comandos, URLs y verificación de los `CHECK`; ejecutar la verificación completa desde un entorno limpio. Verificación: un clon limpio sigue el README y termina con backend, frontend y tests operativos.

## Criterios de aceptación

- [ ] `docker-compose.yml` levanta un único servicio `postgres:17-alpine` con healthcheck `pg_isready` y volumen nombrado.
- [ ] `docker compose up -d` deja el contenedor `healthy` y un reinicio conserva los datos.
- [ ] `backend/` está scaffolded con NestJS 12.5.0 y TypeScript 6.0.3 exactos, y `npm run build` termina sin errores.
- [ ] `backend/package.json` y `frontend/package.json` fijan las versiones clave de la tabla y sus `package-lock.json` están versionados.
- [ ] Cada versión exacta de la tabla resuelve en el registry con `npm view <paquete>@<versión> version` y se instaló con `--save-exact`.
- [ ] `npx tsc --noEmit` en `backend/` pasa sin errores.
- [ ] `npm run lint` en `backend/` y en `frontend/` pasa sin errores.
- [ ] El backend usa Vitest 5.1.0 + Supertest 7.3.2 para tests unitarios y e2e; no se introdujo Jest, ts-jest ni oxlint.
- [ ] `npm run typecheck`, `npm run test` y `npm run build` en `frontend/` pasan.
- [ ] El backend usa prefijo global `/api` y Swagger responde en `/api/docs` con el título `NexoIT API`.
- [ ] `main.ts` configura `ValidationPipe` global con `whitelist`, `forbidNonWhitelisted`, `transform` y `enableImplicitConversion: false`.
- [ ] El backend no llama a `enableCors()` en esta spec.
- [ ] `backend/prisma/schema.prisma` contiene exactamente los 6 modelos y 3 enums de la Spec 01, sin campos, índices ni relaciones adicionales, y `npx prisma validate` pasa.
- [ ] El generador es `prisma-client` con salida en `src/generated/prisma`, y esa carpeta está en `.gitignore`.
- [ ] `prisma.config.ts` carga `DATABASE_URL` con `dotenv/config` y `env('DATABASE_URL')`.
- [ ] `PrismaService` usa `PrismaPg` como adapter y `PrismaModule` es global.
- [ ] La migración `<timestamp>_init` aplica desde cero sobre una base vacía y `npx prisma migrate status` no reporta pendientes.
- [ ] La migración contiene `organizations_msp_id_check`, `users_platform_role_check`, `memberships_role_check` e `invitations_role_check` con las expresiones de la Spec 01.
- [ ] `npm run test:e2e` verifica los cuatro `CHECK` en `pg_constraint`.
- [ ] `npm run test:e2e` confirma que los cinco casos negativos de inserción son rechazados por violación de `CHECK` (SQLSTATE `23514` y nombre del constraint), no por errores de sintaxis, FK o enum inválido.
- [ ] El test de restricciones usa transacciones con rollback y no deja datos persistidos.
- [ ] No se ejecutó `prisma db push` en ningún paso.
- [ ] `GET /api/health` responde `200` con `{ "status": "ok", "database": "up" }` cuando PostgreSQL está disponible.
- [ ] `GET /api/health` responde `503` con un mensaje genérico cuando PostgreSQL no está disponible.
- [ ] `GET /api/health` es público y su controlador no inyecta `PrismaService`.
- [ ] El frontend usa Tailwind CSS 4 mediante `@tailwindcss/vite`, sin `tailwind.config.js`.
- [ ] `components.json` existe y el alias `@/` resuelve en `vite.config.ts` y `tsconfig.app.json`.
- [ ] Un componente `button` de `shadcn/ui` se renderiza con estilos de Tailwind en `App.tsx`.
- [ ] Axios usa `withCredentials: true` y `baseURL` `/api` cuando `VITE_API_URL` está vacío.
- [ ] El proxy de Vite reenvía `/api` a `http://localhost:3000` en desarrollo.
- [ ] El panel de estado de `App.tsx` muestra `ok` con el backend disponible y `unavailable` cuando falla la consulta.
- [ ] Los dos tests smoke de Vitest pasan.
- [ ] No existe ningún `.env` versionado; solo `.env.example` en raíz, backend y frontend.
- [ ] No se creó `stores/auth-store.ts`, ningún guard, módulo de negocio, seed ni página generada por Lovable.
- [ ] No se agregó Husky, lint-staged, CI ni Docker para backend o frontend.
- [ ] `README.md` documenta requisitos, setup, variables, migraciones, comandos, URLs y verificación de los `CHECK`.
- [ ] La spec no introduce decisiones de negocio ni de autorización nuevas; todo eso sigue en las specs 03–10.

## Decisiones tomadas y descartadas

- **Sí:** npm con Node 22 LTS. Un solo gestor, coincide con los comandos de `AGENTS.md` y con `.nvmrc`.
- **No:** pnpm o yarn. Añaden tooling y divergen de la convención del proyecto.
- **Sí:** frontend con Vite + React + TypeScript + Tailwind 4 + `shadcn/ui` y componentes base. Deja el terreno listo sin adelantar funcionalidad.
- **No:** integrar ya un export de Lovable. Las páginas reales llegan con las specs funcionales; el scaffolding no debe contener datos simulados.
- **Sí:** PostgreSQL 17 Alpine, solo base de datos, con volumen nombrado y healthcheck.
- **No:** pgAdmin. Suma contenedor y credenciales sin valor para el MVP.
- **Sí:** Prisma 7.10.1 con `prisma-client`, `prisma.config.ts` y `@prisma/adapter-pg`. Es la línea estable actual; Prisma 7 ya no usa el motor Rust y exige driver adapter.
- **No:** Prisma 8.0.0-rc. La dist-tag `latest` apunta a un release candidate; no se instala por `latest` ni con `npx prisma@latest`.
- **Sí:** TypeScript 6.0.3 exacto. TypeScript 7 existe, pero `typescript-eslint` 8.72.2 soporta `>=4.8.4 <6.1.0`; 6.0 es la línea compatible con Nest 12, ESLint y Vitest.
- **Sí:** migración inicial generada con `migrate dev --create-only`, editada una vez para agregar los cuatro `CHECK` y luego aplicada.
- **No:** `prisma db push`. No versiona el esquema ni permite los `CHECK`; la Spec 01 lo prohíbe.
- **No:** SQL inicial escrito completamente a mano. Divergiría del `schema.prisma` y del cliente generado.
- **No:** una migración separada por cada `CHECK`. El esquema nace completo; separarlas no aporta valor.
- **Sí:** test de integración contra PostgreSQL real, con consulta a `pg_constraint` y casos negativos en transacciones con rollback.
- **No:** script único de verificación o comprobación manual. No prueban que las restricciones rechacen datos inválidos.
- **No:** base de datos de test separada en esta spec. El rollback evita persistencia y mantiene el alcance en una sola base; si el volumen de tests crece, se crea `nexoit_test` en una spec posterior.
- **Sí:** `PrismaModule` global en `src/common/prisma/`. Es infraestructura transversal, no un dominio, y respeta que los controladores no inyecten Prisma.
- **Sí:** módulo `health` en `src/modules/health/`. Es el único módulo de infraestructura y se documenta como excepción.
- **Sí:** `GET /api/health` con `SELECT 1` y respuesta `503` sin detalles internos.
- **No:** health sin comprobación de base de datos. No serviría para verificar esta spec.
- **Sí:** Swagger en `/api/docs` y prefijo global `/api`.
- **No:** versionado `/api/v1`. El MVP no lo necesita y agrega un segmento que habría que mantener.
- **Sí:** proxy de Vite `/api` en desarrollo y `VITE_API_URL` en producción.
- **No:** habilitar CORS en esta spec. La Spec 01 lo difiere a `auth-y-sesion`; el proxy evita el problema en desarrollo.
- **Sí:** `.env` por proceso (raíz para Compose, backend, frontend) con `.env.example` versionados.
- **No:** un único `.env` raíz compartido. Mezcla configuración de procesos distintos.
- **Sí:** `@nestjs/config` global con `.env` del backend y `dotenv/config` en `prisma.config.ts`.
- **No:** leer variables dispersas con `process.env` en cada servicio.
- **Sí:** sin seed funcional. Un `PLATFORM_ADMIN` inicial adelanta hash, política de contraseña, auditoría y autorización, que pertenecen a otras specs.
- **No:** seed con credenciales en `.env`. Expone un usuario privilegiado antes de que exista el flujo de auth.
- **Sí:** ESLint 10 + `typescript-eslint` + Prettier, reglas de `no-explicit-any`, sin hooks de git.
- **Sí:** Vitest 5.1.0 + Supertest 7.3.2 en el backend, con la misma versión de Vitest que el frontend y compatible con Vite 8.3.8 y el ESM de NestJS 12.
- **No:** Jest ni ts-jest en el backend. El scaffold de NestJS 12 propone Vitest y el proyecto es ESM-only; Jest no encaja y añade configuración frágil.
- **No:** oxlint. El scaffold lo propone, pero se adopta ESLint 10 + `typescript-eslint` como único linter para no duplicar tooling.
- **No:** Husky o lint-staged. Agregan dependencias y fricción en Windows; la verificación queda en scripts.
- **Sí:** Vitest con un par de tests smoke en frontend. Valida el pipeline sin duplicar la lógica que se testea en backend.
- **No:** cobertura mínima obligatoria. No aporta valor con dos tests de infraestructura.
- **Sí:** README raíz con setup completo. Es la puerta de entrada al monorepo.
- **No:** crear documentación adicional en `docs/`. El README y las specs alcanzan.
- **Sí:** versiones exactas para dependencias clave y lockfiles versionados.
- **No:** rangos `^` o `~` en las dependencias críticas. Facilitan drift entre entornos.
- **Sí:** `.prettierrc.json` compartido en la raíz y ESLint por app.
- **No:** duplicar configuración de Prettier en cada app.
- **Sí:** health público y sin guards. La Spec 03 deberá excluirlo de cualquier guard global.
- **No:** mapeo de errores Prisma en esta spec. Se centraliza cuando existan servicios de dominio.

## Riesgos

| Riesgo | Mitigación |
| --- | --- |
| La dist-tag `latest` de Prisma apunta a 8.0.0-rc | Instalar exclusivamente `prisma@7.10.1`, `@prisma/client@7.10.1` y `@prisma/adapter-pg@7.10.1` con `--save-exact`; no usar `latest` ni `npx prisma@latest`. |
| TypeScript 7 rompe `typescript-eslint` | Fijar TypeScript 6.0.3 exacto y no actualizarlo hasta que el tooling soporte la 7. |
| El scaffold de NestJS 12 propone oxlint y Vitest 4, distintos del tooling de la spec | Sustituir oxlint por ESLint 10 + `typescript-eslint`, fijar Vitest 5.1.0 y verificar arranque y tests antes de cerrar el paso. |
| Editar una migración ya aplicada | Editar el SQL solo antes de la primera aplicación; después, crear una migración nueva. `migrate status` y los tests detectan drift. |
| El test e2e corre contra la base de desarrollo | Todas las escrituras van en transacciones con rollback; no se usan seeds ni credenciales reales. Si crece la suite, se define `nexoit_test`. |
| Puerto 5432 ocupado en la máquina | `POSTGRES_PORT` configurable en el `.env` raíz; `DATABASE_URL` debe reflejar el puerto elegido. |
| Sin CORS, el frontend falla si se saltea el proxy | `VITE_API_URL` vacío y proxy de Vite documentados; el build de producción exige definir la URL correcta cuando la Spec 03 habilite CORS. |
| El cliente Prisma generado no existe en un clon limpio | `prisma generate` en `prebuild`, `prestart:dev`, `pretest` y `pretest:e2e`, más el paso explícito en el README. |
| `docker compose down -v` borra los datos locales | Documentado en el README; el volumen solo se elimina con `-v`. |
| Divergencia entre `schema.prisma` y la Spec 01 | Copia literal, `prisma validate` y revisión de la Spec 01 antes de aprobar esta spec. |

## Lo que **no** está en esta spec

- Autenticación, sesiones, guards, CORS y CSRF.
- `auth-store.ts` y cualquier estado de autenticación en el frontend.
- Módulos y reglas de negocio de organizaciones, usuarios, inventario, tickets, mantenimiento, dashboard y auditoría.
- Invitaciones, seeds y creación de `PLATFORM_ADMIN`.
- Páginas, layouts y funcionalidad generados con Lovable.
- Migraciones posteriores a `init` y evolución del esquema.
- Generación automática de tipos desde OpenAPI.
- CI/CD, hooks de git, cobertura y análisis de seguridad.
- Docker de backend o frontend, despliegue, backups, métricas y observabilidad.

Cada uno de esos puntos, si se aborda, va en su propia spec.
