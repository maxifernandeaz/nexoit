# backend/AGENTS.md — API REST NexoIT

## Rol de esta carpeta

`backend/` es una API REST pura levantada con `npm run start:dev`, consumida por el futuro frontend SPA en `frontend/`. No sirve páginas, no ejecuta SSR ni expone sockets; solo endpoints JSON bajo el prefijo `/api`.

## Jerarquía de autoridad

1. **Propietario** (usuario) — máxima autoridad.
2. **SPEC aprobada** — fuente de verdad del comportamiento esperado.
3. **`AGENTS.md` raíz** (`NexoIT/AGENTS.md`) — reglas globales del proyecto.
4. **Este archivo** (`backend/AGENTS.md`) — reglas específicas del backend.

Ante conflicto, el nivel superior prevalece. Ningún agente modifica una spec aprobada por su cuenta.

## Stack cerrado

| Componente | Versión | Notas |
| --- | --- | --- |
| NestJS | 12.5.0 | `@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express`, `@nestjs/testing`. |
| TypeScript | 6.0.3 | `strict` obligatorio. Cero `any`. |
| TypeORM | 0.3.31 | `synchronize: false`, listas explícitas de entidades y migraciones (sin globs), migraciones manuales con `CHECK` SQL y `onDelete: 'RESTRICT'`. |
| `@nestjs/typeorm` | 12.0.3 | Integración oficial con NestJS 12. |
| PostgreSQL | 17 | Alpine en Docker Compose para desarrollo. |
| `class-validator` | 0.15.1 | Validación de DTOs de entrada. |
| `class-transformer` | 0.5.1 | Transformación de DTOs. |
| `@nestjs/swagger` | 12.1.2 | Documentación OpenAPI en `/api/docs`. |
| `@nestjs/config` | 12.1.1 | Configuración centralizada desde `.env`. |
| Vitest | 5.1.0 | Tests unitarios y e2e con `vi.fn()`. |
| Supertest | 7.3.2 | Tests de endpoints HTTP. |
| ESLint | 10.15.0 | Con `typescript-eslint` 8.72.2. `@typescript-eslint/no-explicit-any: error`. |
| Prettier | 3.10.1 | Formateo consistente. |

Instalar cualquier dependencia fuera de esta tabla requiere aprobación explícita del propietario.

## Prohibiciones explícitas

- **ORMs/query builders alternativos:** Prisma, Drizzle, Mongoose, Sequelize.
- **BaaS/servicios externos:** Supabase, Firebase.
- **Validación alternativa en backend:** Zod (reservado para el frontend).
- **Telemetría no aprobada:** `@nestjs/observe`.
- **Mapped types incorrectos:** `@nestjs/mapped-types` — usar `PartialType`, `PickType`, `OmitType` e `IntersectionType` de `@nestjs/swagger`.
- **Lógica de persistencia en controllers:** Prohibido inyectar `DataSource`, `EntityManager` o repositorios (`@InjectRepository`) en controladores. Los controllers delegan en servicios.
- **`synchronize: true`:** Jamás. El esquema evoluciona exclusivamente por migraciones versionadas.
- **Globs en entidades/migraciones:** Solo listas explícitas de clases importadas.
- **`any` explícito:** Prohibido. TypeScript `strict` sin excepciones.
- **`throw new Error()` para errores HTTP/negocio:** Usar excepciones HTTP nativas de NestJS.

## Estructura de módulos

```text
backend/src/
├── app.module.ts
├── main.ts
├── database/
│   ├── data-source.ts
│   ├── database.module.ts
│   ├── entities/
│   └── migrations/
└── modules/
    └── <modulo>/
        ├── <modulo>.module.ts
        ├── <modulo>.controller.ts
        ├── <modulo>.service.ts
        └── dto/
            ├── create-<modulo>.dto.ts
            └── update-<modulo>.dto.ts
```

Cada dominio funcional vive en `src/modules/<modulo>/`. Los DTOs van dentro de cada módulo en `dto/`.

## Diseño de endpoints

### Controllers

- Gestionan rutas HTTP, documentación Swagger y delegación a servicios.
- No contienen lógica de negocio.
- Usan decoradores `@ApiTags`, `@ApiOperation`, `@ApiResponse` para documentación.
- Aplican códigos HTTP semánticos: `201` para creación, `200` para lectura/actualización, `204` para eliminación, `400`/`422` para validación, `401`/`403` para auth, `404` para recurso no encontrado, `409` para conflicto.

### DTOs y validación

- Todo DTO de entrada usa `class-validator` y `class-transformer`.
- Documentar cada propiedad con `@ApiProperty()` o `@ApiPropertyOptional()`.
- `@IsOptional()` NO debe usarse solo: siempre acompañar con validadores de tipo y, cuando corresponda, con `@IsNotEmpty()` o `@ValidateIf()` para evitar que `null` pase sin control.
- Para actualizaciones parciales: `PartialType` de `@nestjs/swagger`.
- `ValidationPipe` global con `whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`, `enableImplicitConversion: false`.

### Servicios

- Contienen toda la lógica de negocio.
- Inyectan repositorios TypeORM o `DataSource` según necesidad.
- Procesan errores de TypeORM de forma centralizada.
- Registran errores relevantes con `Logger`.
- No exponen información interna ni datos sensibles en las respuestas.

### Fronteras entre módulos

- Los módulos exportan únicamente sus servicios.
- Un módulo que depende de otro importa el módulo completo, no inyecta repositorios ajenos.
- Las relaciones entre entidades de distintos módulos se manejan por ID, no por inyección cruzada de repositorios.

## Multi-tenancy

- El `tenantId` se obtiene del contexto de autenticación validado en el backend.
- Nunca confiar en un `tenantId` enviado por el frontend sin validación.
- Toda consulta verifica pertenencia y autorización.
- Permisos se comprueban en el backend, no solo en el frontend

