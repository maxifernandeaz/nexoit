# SPEC 10 — Consulta de auditoría y política de retención

> **Estado:** Implemented
> **Depende de:** SPEC 01, SPEC 02, SPEC 03, SPEC 04, SPEC 05, SPEC 06, SPEC 07, SPEC 08, SPEC 09
> **Fecha:** 2026-11-29
> **Objetivo:** Implementar en el backend el módulo de consulta de auditoría de solo lectura (`/api/audit-logs`), sus índices SQL optimizados y la política de retención MVP de `AuditLog`, respetando el aislamiento multi-tenant, la inmutabilidad append-only y la matriz de permisos de los cinco roles.

## Historial de cambios

- **v1 (2026-11-29):** Versión inicial en estado `Draft`.
- **v2 (2026-11-29):** Oculta eventos `ticket.comment_added` con `metadata.isInternal === true` a `CLIENT_ADMIN` (`404` sin `auth.cross_tenant_denied` en `:id` y exclusión en listado/`COUNT(*)`), exige timestamps ISO 8601 estrictos con hora y zona horaria (`Z` o `±HH:MM`) en `from`/`to`, aplica `trim` estricto sin conversión a `undefined` en `action`/`entityType`/`entityId`, precisa detección case-insensitive de `email` en `sanitizeAuditMetadata`, explicita `COUNT(*)` sin `::int` validado con `toSafeTotalInt`, corrige `audit.service.spec.ts` y agrega verificación de `database-constraints.e2e-spec.ts` en el Paso 1. Se mantiene en estado `Draft`.
- **v3 (2026-11-29):** Aclara retención indefinida en el MVP con mínimo operativo garantizado de `365 días` sin purga automática y `AUDIT_RETENTION_DAYS` como constante interna/documental (no expuesta en Swagger), exige `Number.isSafeInteger(offset)` en `ListAuditLogsQueryDto`, explicita inmutabilidad de `sanitizeAuditMetadata` y casos borde de `maskEmail` devolviendo `'[REDACTED]'`. Aprobación explícita de la spec (`Approved`).
- **v4 (2026-11-29):** Cierre de implementación (`Implemented`): migración `AddAuditLogsQueryIndexes`, módulo de consulta `audit` (`/api/audit-logs`), sanitización y control de ámbito, pruebas unitarias y E2E (`audit.e2e-spec.ts`), documentación en `README.md` y auditoría de verificación aprobada para merge a `main`.

## Por qué existe esta spec

La Spec 01 definió la entidad append-only `AuditLog` (`audit_logs`) y reservó la Spec 10 (`auditoria`) para exponer la consulta de registros de auditoría, sus filtros y su política de retención. Desde la Spec 02 hasta la Spec 09 se implementó la escritura transaccional mediante `AuditService.record(...)` en los módulos `auth`, `organizations`, `users`, `inventory`, `tickets`, `maintenance` y `dashboard`, alcanzando **59 puntos de registro** distribuidos en **43 acciones** y **8 tipos de entidad**, pero actualmente no existe ningún endpoint HTTP para consultar `audit_logs`, los índices existentes de la migración inicial no cubren los patrones de filtrado y ordenamiento determinístico, y falta formalizar la política de exposición por rol y retención en el MVP.

### Hallazgos verificados en el código real (`main`)

El diseño de esta spec se apoya en el estado exacto observado en el código fuente vigente:

1. **Esquema real de `audit_logs` (`backend/src/database/entities/audit-log.entity.ts` y `1794962942375-Init.ts`):**
   - Columnas: `id` (`uuid`, PK, `gen_random_uuid()`), `actor_user_id` (`uuid`, nullable), `organization_id` (`uuid`, nullable), `action` (`text`, `NOT NULL`), `entity_type` (`text`, `NOT NULL`), `entity_id` (`text`, nullable), `metadata` (`jsonb`, nullable), `ip_address` (`text`, nullable), `user_agent` (`text`, nullable) y `created_at` (`timestamptz(3)`, `NOT NULL`, `default now()`).
   - **No existe columna `msp_id`** en `audit_logs`; el aislamiento por MSP depende de resolver el conjunto `{ auth.mspId } ∪ { CLIENTs donde msp_id = auth.mspId }`.
   - Claves foráneas: `actor_user_id -> users(id)` y `organization_id -> organizations(id)`, ambas con `ON DELETE RESTRICT ON UPDATE NO ACTION`.
   - Índices actuales (solo 2 además de la PK): `idx_audit_logs_actor_user_id_created_at (actor_user_id, created_at)` e `idx_audit_logs_organization_id_created_at (organization_id, created_at)`. No existen índices para `(created_at DESC, id DESC)`, `action` ni `(entity_type, entity_id)`.
2. **Eventos realmente emitidos (`AuditService.record` en SPECs 03–09):**
   - `auth` (6 acciones): `auth.login_failed`, `auth.login_succeeded`, `auth.refresh_reused`, `auth.cross_tenant_denied`, `auth.organization_selected`, `auth.logout`.
   - `organizations` (5 acciones): `organization.created`, `organization.updated`, `organization.suspended`, `organization.reactivated`, `organization.deleted`.
   - `users` / `invitations` (11 acciones + 3 desasignaciones en cascada): `invitation.created`, `invitation.revoked`, `invitation.accepted`, `membership.created`, `membership.role_changed`, `membership.deactivated`, `membership.reactivated`, `user.deleted`, `user.profile_updated`, `user.password_change_failed`, `user.password_changed`, además de `asset.unassigned`, `ticket.unassigned` y `maintenance.unassigned` al eliminar usuario.
   - `inventory` (6 acciones): `asset.created`, `asset.updated`, `asset.status_changed`, `asset.assigned`, `asset.unassigned`, `asset.deleted`.
   - `tickets` (7 acciones): `ticket.created`, `ticket.updated`, `ticket.status_changed`, `ticket.assigned`, `ticket.unassigned`, `ticket.deleted`, `ticket.comment_added`.
   - `maintenance` (8 acciones): `maintenance.created`, `maintenance.updated`, `maintenance.status_changed`, `maintenance.assigned`, `maintenance.unassigned`, `maintenance.completed`, `maintenance.recurred`, `maintenance.deleted`.
   - `entityType` reales (8 valores): `'User'`, `'RefreshToken'`, `'Organization'`, `'Invitation'`, `'Membership'`, `'Asset'`, `'Ticket'`, `'MaintenanceTask'`.
3. **Eventos con `organization_id IS NULL` en producción:**
   - `auth.login_failed` y `auth.login_succeeded` siempre graban `organization_id = null` (previos a la selección de organización, incluidos usuarios de otros tenants o `PLATFORM_ADMIN`).
   - `auth.refresh_reused` y `auth.logout` graban `organization_id = null` cuando provienen de una sesión pendiente de selección o de `PLATFORM_ADMIN`.
   - `user.profile_updated`, `user.password_change_failed` y `user.password_changed` graban `organization_id = null` cuando `auth.orgId` es `null`.
   - `auth.cross_tenant_denied` graba `organization_id = null` en `auth.service.ts` (`selectOrganization`), en `organizations.service.ts` (`resolveTarget`, incluso en modo `MSP`) y en `user-scope.service.ts` para `PLATFORM_ADMIN`; mientras que en `user-scope.service.ts` (tenant), `inventory-scope.service.ts`, `tickets-scope.service.ts`, `maintenance-scope.service.ts` y `dashboard-scope.service.ts` graba `organization_id = auth.orgId` (la organización activa del actor).
4. **Particularidades reales en `metadata`:**
   - `AuditService.validateMetadata` bloquea recursivamente claves sensibles (`password`, `passwd`, `token`, `secret`, `cookie`, `authorization`, `credential`, `apikey`, `bearer`), con allowlist para `emailHash`, `reason`, `familyId`, `platform`, `fromOrganizationId`, `attemptedOrganizationId`.
   - `user.deleted` (`users.service.ts`) persiste `email` en claro (`targetUser.email`) y `sessionVersion` dentro de `metadata`.
   - `user.password_changed` persiste `sessionVersion`; `ticket.comment_added` persiste `{ code, commentId, isInternal }` (sin cuerpo del comentario).
5. **Restricción de `RolesGuard` (`backend/src/common/guards/roles.guard.ts`):**
   - `@Roles(...)` y `@PlatformRoles(...)` tienen semántica conjuntiva (`AND`), por lo que el uso exclusivo de `@Roles(Role.MSP_ADMIN, Role.CLIENT_ADMIN)` en el controlador rechaza automáticamente con `403` a `PLATFORM_ADMIN`, `MSP_TECHNICIAN` y `CLIENT_USER`.

## Alcance

**Incluido:**

- Extensión del módulo `audit` existente (`backend/src/modules/audit/`) con consulta HTTP de solo lectura sin alterar `AuditService.record(...)` ni los 59 puntos de escritura ya implementados:
  - `GET /api/audit-logs`: listado paginado y filtrable de registros de auditoría en el ámbito autorizado, con ordenamiento determinístico `createdAt DESC, id DESC`.
  - `GET /api/audit-logs/:id`: detalle de un registro individual de auditoría por UUID v4 dentro del ámbito autorizado.
- Matriz de autorización estricta para los cinco roles:
  - `MSP_ADMIN` en sesión `MSP` (`auth.orgId === auth.mspId`): acceso agregado a eventos cuya `organization_id` corresponda a su propia organización `MSP` o a cualquiera de sus `CLIENT` (incluidas `ACTIVE`, `SUSPENDED` y eliminadas lógicamente con `deleted_at IS NOT NULL`), o acotado mediante `?organizationId` a una de esas organizaciones.
  - `MSP_ADMIN` en sesión `CLIENT` (`auth.orgId !== auth.mspId`): acceso estrictamente acotado a `auth.orgId` (el claim `mspId` jamás amplía el ámbito).
  - `CLIENT_ADMIN`: acceso estrictamente acotado a `auth.orgId`.
  - `PLATFORM_ADMIN`, `MSP_TECHNICIAN` y `CLIENT_USER`: `403 Forbidden` en todos los endpoints de `/api/audit-logs`.
- Exclusión absoluta de eventos con `organization_id IS NULL` en todos los endpoints de `/api/audit-logs` (`GET /api/audit-logs` nunca los retorna y `GET /api/audit-logs/:id` sobre un registro existente con `organization_id IS NULL` responde `404` y registra `auth.cross_tenant_denied`), y exclusión para `CLIENT_ADMIN` de eventos `ticket.comment_added` internos (`metadata.isInternal === true`, respondiendo `404` sin `auth.cross_tenant_denied` en `:id`, coherente con SPEC 07).
- Filtros de consulta en `GET /api/audit-logs`: `action`, `actorUserId`, `entityType`, `entityId`, `organizationId`, `from`, `to` (ISO 8601 completo con hora y zona horaria `Z` o `±HH:MM`), `page` (`default = 1`, `min = 1`) y `limit` (`default = 20`, `min = 1`, `max = 100`), con rango máximo de **90 días** cuando se envían `from` y `to`.
- Filtrado pasivo por `actorUserId` dentro del ámbito autorizado (soporta actores históricos, desactivados o con `deleted_at IS NOT NULL` sin crear oráculo de enumeración de usuarios) y respuesta `404` + registro `auth.cross_tenant_denied` ante `?organizationId` o `:id` existente fuera de ámbito.
- Preservación histórica en respuestas mediante `LEFT JOIN` con `withDeleted()` sobre `actor` (`User`) y `organization` (`Organization`), proyectando resúmenes mínimos (`actor: { id, fullName } | null`, `organization: { id, name, slug, type, status } | null`).
- Sanitización defensiva recursiva de `metadata` en lectura (eliminación de claves prohibidas + ocultamiento case-insensitive de `email` para `CLIENT_ADMIN` y enmascaramiento para `MSP_ADMIN`, preservando `emailHash`) y control de visibilidad de `ipAddress` / `userAgent` por rol (visibles para `MSP_ADMIN`; siempre `null` para `CLIENT_ADMIN`).
- Consistencia de lectura dentro de una transacción `REPEATABLE READ` con `SET TRANSACTION READ ONLY` ejecutando las consultas secuencialmente con `await` sobre el mismo `EntityManager` (registrando `auth.cross_tenant_denied` fuera de la transacción `READ ONLY`), sin que las lecturas autorizadas generen eventos en `AuditLog`.
- Nueva migración SQL versionada (`AddAuditLogsQueryIndexes`) para añadir índices compuestos con `DESC` adaptados a los patrones reales de consulta y paginación determinística sobre `audit_logs`, junto con `@Index` documentales en `AuditLog`.
- Definición formal de la **política de retención MVP** (conservación indefinida durante el MVP sin purga automática, con `365 días` como retención operativa mínima garantizada y `AUDIT_RETENTION_DAYS` como constante interna/documental, manteniendo `audit_logs` estrictamente append-only sin `UPDATE`/`DELETE` en la aplicación ni cron/workers/Redis/colas).
- Clases DTO concretas con `@ApiProperty` / `@ApiPropertyOptional` para OpenAPI/Swagger, actualización de `README.md` y pruebas siguiendo la política del repositorio (sin `*.controller.spec.ts` ni `*.dto.spec.ts`; unitarias críticas de reglas/sanitización, ámbito y comportamiento transaccional del servicio, más E2E consolidada en `backend/test/audit.e2e-spec.ts` contra `nexoit_test`).

**Fuera del alcance (specs futuras):**

- Modificar `AuditService.record(...)`, agregar nuevos eventos de auditoría en otros módulos o alterar columnas de la tabla `audit_logs`.
- Endpoints de plataforma (`/api/platform/audit-logs`) para que `PLATFORM_ADMIN` consulte eventos con `organization_id IS NULL` o de alcance global.
- Endpoints `POST`, `PATCH`, `PUT` o `DELETE` sobre `/api/audit-logs` (la auditoría permanece estrictamente append-only).
- Jobs en background, cron jobs, workers, Redis, colas de mensajes o purga/archivado automático de registros vencidos.
- Exportación CSV/JSON/PDF, búsqueda full-text sobre `metadata`, agregaciones/gráficos de auditoría o alertas SIEM en tiempo real.
- Frontend en `frontend/`.

## Decisiones heredadas que no se reabren

- `AuthContext` (`userId`, `orgId`, `mspId`, `role`, `platformRole`, `sessionVersion`) se obtiene exclusivamente de `TenantContextGuard` tras revalidar usuario, membership, organización y MSP contra PostgreSQL en cada request.
- Una sesión con organización activa `CLIENT` (`auth.orgId !== auth.mspId`) jamás puede ampliar su ámbito usando su claim `mspId`.
- `AuditLog` es estrictamente append-only: sin `UPDATE` ni `DELETE` desde la aplicación; `User` y `Organization` usan baja lógica (`deletedAt`) con `ON DELETE RESTRICT` en sus FKs hacia `audit_logs`.
- Recurso u organización existente fuera del ámbito autorizado del actor responde `404 Not Found` (no `403`) y registra `auth.cross_tenant_denied`.
- Los controladores nunca inyectan `DataSource`, `EntityManager` ni repositorios de TypeORM; toda lógica de consulta y autorización de datos vive en servicios.
- Prohibido `any`, `throw new Error()` para errores HTTP/negocio y exposición de detalles internos de PostgreSQL o TypeORM.
- Prohibido crear archivos `*.controller.spec.ts` o `*.dto.spec.ts`.

## Modelo de datos, índices y política de retención

### 1. Entidad `AuditLog` y nueva migración de índices

Esta spec **no agrega ni modifica tablas, columnas, enums ni claves foráneas** sobre `audit_logs`. Reutiliza la entidad existente `AuditLog` (`backend/src/database/entities/audit-log.entity.ts`).

Para evitar escaneos secuenciales y ordenamientos en disco (`filesort`) bajo el patrón de consulta real (`organization_id IN (...)` o `= ...`, filtros opcionales por `action`, `actor_user_id`, `(entity_type, entity_id)`, rango de `created_at` y ordenamiento `created_at DESC, id DESC`), se incorpora una nueva migración SQL pura versionada (`AddAuditLogsQueryIndexes`) en `backend/src/database/migrations/`:

```sql
CREATE INDEX "idx_audit_logs_org_created_id"
  ON "audit_logs" ("organization_id", "created_at" DESC, "id" DESC);

CREATE INDEX "idx_audit_logs_created_id"
  ON "audit_logs" ("created_at" DESC, "id" DESC);

CREATE INDEX "idx_audit_logs_action_created_id"
  ON "audit_logs" ("action", "created_at" DESC, "id" DESC);

CREATE INDEX "idx_audit_logs_entity_created_id"
  ON "audit_logs" ("entity_type", "entity_id", "created_at" DESC, "id" DESC);

CREATE INDEX "idx_audit_logs_actor_created_id"
  ON "audit_logs" ("actor_user_id", "created_at" DESC, "id" DESC);
```

Y se reemplazan en la misma migración (o se limpian en `up`/`down` de forma reversible) los dos índices iniciales redundantes que no incluían `id DESC`:
- En `up`: crear los 5 índices nuevos y eliminar `idx_audit_logs_organization_id_created_at` e `idx_audit_logs_actor_user_id_created_at` (cubiertos por el prefijo de `idx_audit_logs_org_created_id` e `idx_audit_logs_actor_created_id`).
- En `down`: eliminar los 5 índices nuevos y recrear `idx_audit_logs_organization_id_created_at` e `idx_audit_logs_actor_user_id_created_at`.

En `backend/src/database/entities/audit-log.entity.ts` se actualizan los decoradores `@Index(...)` documentales para mantener coherencia con `pg_indexes` (recordando que la migración SQL versionada es la única fuente de verdad).

### 2. Política de retención de `AuditLog` (MVP)

- **Conservación en el MVP y retención mínima garantizada:** durante el MVP los registros de `audit_logs` se conservan **indefinidamente** (sin purga automática), fijando **365 días** como retención operativa mínima garantizada (`AUDIT_RETENTION_DAYS = 365`, constante puramente interna y documental en `audit.constants.ts` y `README.md`, **no expuesta** en esquemas ni respuestas Swagger/OpenAPI).
- **Inmutabilidad en aplicación:** mientras el registro permanezca en `audit_logs`, la aplicación **no** ejecuta `DELETE` ni `UPDATE` sobre `AuditLog` (ni por endpoint HTTP, ni por cron, ni por worker, ni por TTL automático).
- **Mecanismo fuera del MVP:** una vez superados los 365 días, cualquier futuro archivado a almacenamiento frío o purga por lotes se realizará mediante procedimiento administrativo controlado fuera de la API operativa (o en una spec posterior aprobada expresamente con infraestructura dedicada), preservando las garantías `ON DELETE RESTRICT` y la trazabilidad de cumplimiento.

## Contratos HTTP y DTOs

### 1. DTO de consulta (`ListAuditLogsQueryDto`)

Ubicación: `backend/src/modules/audit/dto/list-audit-logs-query.dto.ts`.

```ts
class ListAuditLogsQueryDto {
  organizationId?: string; // UUID v4 opcional
  actorUserId?: string;    // UUID v4 opcional
  action?: string;         // texto exacto opcional (1..100 caracteres tras trim)
  entityType?: string;     // texto exacto opcional (1..64 caracteres tras trim)
  entityId?: string;       // texto exacto opcional (1..128 caracteres tras trim)
  from?: string;           // timestamp ISO 8601 completo con hora y zona horaria (Z o ±HH:MM, inclusive)
  to?: string;             // timestamp ISO 8601 completo con hora y zona horaria (Z o ±HH:MM, inclusive)
  page?: number;           // entero >= 1, default 1
  limit?: number;          // entero entre 1 y 100, default 20
}
```

Reglas de validación estrictas (`ValidationPipe` global + `validateListAuditLogsQuery` en `list-audit-logs-query.dto.ts`):

- `organizationId`: `@IsOptional()`, `@IsUUID('4', { message: 'El organizationId debe ser un UUID v4 válido' })`.
- `actorUserId`: `@IsOptional()`, `@IsUUID('4', { message: 'El actorUserId debe ser un UUID v4 válido' })`.
- `action`: `@IsOptional()`, transformado con `trimIfString` (**sin** convertir cadenas vacías a `undefined`), `@IsString`, `@MinLength(1)`, `@MaxLength(100)`, `@Matches(/^[a-z0-9._-]+$/i)` para evitar caracteres de control o espacios internos; enviar `?action=` o `?action=%20%20%20` responde siempre `400 Bad Request` por `@MinLength(1)`.
- `entityType`: `@IsOptional()`, transformado con `trimIfString` (**sin** convertir a `undefined`), `@IsString`, `@MinLength(1)`, `@MaxLength(64)`, `@Matches(/^[A-Za-z0-9_.-]+$/)`; enviar valores vacíos o solo espacios responde siempre `400 Bad Request`.
- `entityId`: `@IsOptional()`, transformado con `trimIfString` (**sin** convertir a `undefined`), `@IsString`, `@MinLength(1)`, `@MaxLength(128)`, sin caracteres de control (`NO_CONTROL_CHARACTERS_REGEX`); enviar valores vacíos o solo espacios responde siempre `400 Bad Request`. Se valida como `string` y no únicamente `uuid` porque la columna física `entity_id` en `audit_logs` es `text`.
- `from` y `to`: `@IsOptional()`, `@IsString`, `@IsISO8601({ strict: true, strictSeparator: true })` y `@Matches(ISO_8601_WITH_TIMEZONE_REGEX)` exigiendo timestamp ISO 8601 completo con componente de hora y zona horaria explícita (`Z` o `±HH:MM`, coherente con `scheduledAt` de SPEC 08); fechas sin hora (ej. `2026-11-29`) o sin zona horaria (ej. `2026-11-29T10:00:00`) se rechazan con `400 Bad Request` para que el rango no dependa del timezone del servidor.
  - Se evalúan como `createdAt >= fromDate` y `createdAt <= toDate` (límites inclusivos).
  - Si `from` y `to` están ambos presentes:
    - Si `fromDate.getTime() > toDate.getTime()` → `400 Bad Request` (`"La fecha inicial 'from' no puede ser posterior a 'to'"`).
    - Si `toDate.getTime() - fromDate.getTime() > MAX_DATE_RANGE_MS` (`90 días = 90 * 24 * 60 * 60 * 1000` ms) → `400 Bad Request` (`"El rango entre 'from' y 'to' no puede superar los 90 días"`).
- `page`: `@IsOptional()`, `@Type(() => Number)`, `@IsInt`, `@Min(1)`, default `1`.
- `limit`: `@IsOptional()`, `@Type(() => Number)`, `@IsInt`, `@Min(1)`, `@Max(100)`, default `20`.
- Validación de `offset`: `validateListAuditLogsQuery` calcula `offset = (effectivePage - 1) * effectiveLimit` y exige `Number.isSafeInteger(offset)` (respondiendo `400 Bad Request` si excede el rango seguro de enteros).
- Parámetros desconocidos: rechazados con `400 Bad Request` por `forbidNonWhitelisted: true`.

### 2. DTOs concretos de respuesta (`audit-log-response.dto.ts`)

Ubicación: `backend/src/modules/audit/dto/audit-log-response.dto.ts`. Todas las clases utilizan `@ApiProperty` / `@ApiPropertyOptional` explícitos para generar el esquema OpenAPI completo sin `any`:

- `AuditLogActorSummaryDto`:
  - `id: string` (`format: 'uuid'`)
  - `fullName: string`
  - `isDeleted: boolean` (derivado de `actor.deletedAt !== null`, útil para que la UI identifique actores históricos dados de baja lógica sin exponer `email` ni `passwordHash`).
- `AuditLogOrganizationSummaryDto`:
  - `id: string` (`format: 'uuid'`)
  - `name: string`
  - `slug: string`
  - `type: OrganizationType`
  - `status: OrganizationStatus`
  - `isDeleted: boolean` (derivado de `organization.deletedAt !== null`).
- `AuditLogResponseDto`:
  - `id: string` (`format: 'uuid'`)
  - `action: string` (`example: 'ticket.status_changed'`)
  - `entityType: string` (`example: 'Ticket'`)
  - `entityId: string | null` (`nullable: true`, `type: String`)
  - `actorUserId: string | null` (`format: 'uuid'`, `nullable: true`, `type: String`)
  - `actor: AuditLogActorSummaryDto | null` (`nullable: true`, `type: () => AuditLogActorSummaryDto`)
  - `organizationId: string` (`format: 'uuid'`; nunca `null` en respuestas HTTP porque el módulo excluye `organization_id IS NULL`)
  - `organization: AuditLogOrganizationSummaryDto | null` (`nullable: true`, `type: () => AuditLogOrganizationSummaryDto`)
  - `metadata: Record<string, unknown> | null` (`nullable: true`, `type: 'object'`, `additionalProperties: true`, sanitizado según rol)
  - `ipAddress: string | null` (`nullable: true`, `type: String`; visible para `MSP_ADMIN`, siempre `null` para `CLIENT_ADMIN`)
  - `userAgent: string | null` (`nullable: true`, `type: String`; visible para `MSP_ADMIN`, siempre `null` para `CLIENT_ADMIN`)
  - `createdAt: string` (`format: 'date-time'`, ISO 8601 UTC)
- `AuditLogListMetaDto`:
  - `page: number`
  - `limit: number`
  - `total: number`
  - `totalPages: number` (`Math.ceil(total / limit)`)
- `AuditLogListResponseDto`:
  - `items: AuditLogResponseDto[]`
  - `meta: AuditLogListMetaDto`

## Reglas de autorización, aislamiento y consistencia

### 1. Matriz de permisos por rol y sesión

Todos los endpoints de `/api/audit-logs` exigen `JwtAuthGuard`, `TenantContextGuard` y `RolesGuard` con `@Roles(Role.MSP_ADMIN, Role.CLIENT_ADMIN)`:

| Rol | Sesión | `GET /api/audit-logs` | `GET /api/audit-logs/:id` | Visibilidad `ipAddress` / `userAgent` | `metadata.email` (`user.deleted`) | Eventos `ticket.comment_added` (`isInternal: true`) |
| --- | --- | --- | --- | --- | --- | --- |
| `PLATFORM_ADMIN` | Plataforma (`orgId = null`) | `403 Forbidden` | `403 Forbidden` | N/A | N/A | N/A |
| `MSP_ADMIN` | `MSP` (`orgId === mspId`) | `200 OK` (propia MSP + todas sus `CLIENT` activas, suspendidas y con `deleted_at IS NOT NULL`, o filtrada por `?organizationId`) | `200 OK` si el registro pertenece a su MSP o a una `CLIENT` de su MSP; `404` si no existe o está fuera de ámbito | Visible (`string \| null`) | Enmascarado (`j***@dominio.com`) | Visible |
| `MSP_ADMIN` | `CLIENT` (`orgId !== mspId`) | `200 OK` acotado estrictamente a `auth.orgId` (`?organizationId` distinto → `404` + `auth.cross_tenant_denied`) | `200 OK` si `log.organizationId === auth.orgId`; `404` si no | Visible (`string \| null`) | Enmascarado (`j***@dominio.com`) | Visible |
| `MSP_TECHNICIAN` | `MSP` o `CLIENT` | `403 Forbidden` | `403 Forbidden` | N/A | N/A | N/A |
| `CLIENT_ADMIN` | `CLIENT` | `200 OK` acotado estrictamente a `auth.orgId` (`?organizationId` distinto → `404` + `auth.cross_tenant_denied`) | `200 OK` si `log.organizationId === auth.orgId`; `404` si no | Oculto (`null` siempre) | Omitido de `metadata` | Excluido del listado (`items`/`COUNT(*)`) y `404` sin `auth.cross_tenant_denied` en `:id` |
| `CLIENT_USER` | `CLIENT` | `403 Forbidden` | `403 Forbidden` | N/A | N/A | N/A |

### 2. Resolución de ámbito y manejo de `cross_tenant_denied`

1. **Validaciones previas síncronas (fuera de transacción):**
   - Si `auth.platformRole === Role.PLATFORM_ADMIN`, o falta `(auth.orgId, auth.mspId, auth.role)`, o `auth.role` no es `MSP_ADMIN` ni `CLIENT_ADMIN` → `403 Forbidden` (`"Acceso denegado"`), sin auditoría cross-tenant.
   - Si es sesión `CLIENT` (`auth.orgId !== auth.mspId`) y `query.organizationId !== undefined && query.organizationId !== auth.orgId` (incluye enviar `auth.mspId`, otra `CLIENT` del mismo MSP o cualquier UUID ajeno) → registrar `auth.cross_tenant_denied` (`entityType: 'Organization'`, `entityId: query.organizationId`, `organizationId: auth.orgId`, `metadata: { attemptedOrganizationId: query.organizationId, method: 'GET' }`) **fuera** de la transacción `READ ONLY` y responder `404 Not Found` (`"Organización no encontrada"`).
   - En `GET /api/audit-logs`: validar `validateListAuditLogsQuery(query)` (`400 Bad Request` si `from > to` o rango > 90 días) antes de abrir transacción.

2. **Resolución dentro del snapshot `REPEATABLE READ READ ONLY`:**
   - **Listado en sesión `MSP` (`auth.orgId === auth.mspId`) sin `?organizationId`:**
     - Filtra por `audit_log.organization_id IS NOT NULL` y pertenencia verificada en `organizations` (`withDeleted: true`, es decir, incluyendo `ACTIVE`, `SUSPENDED` y `deleted_at IS NOT NULL`): `(org.id = auth.mspId OR (org.type = 'CLIENT' AND org.msp_id = auth.mspId))`.
   - **Listado en sesión `MSP` con `?organizationId`:**
     - Busca `Organization` por `id = query.organizationId` con `withDeleted: true` dentro de la misma transacción `READ ONLY`.
     - Si no existe ninguna fila con ese `id` → finaliza la transacción `READ ONLY` sin escrituras y responde `404 Not Found` (`"Organización no encontrada"`) **sin** registrar `auth.cross_tenant_denied`.
     - Si existe, pero `org.id !== auth.mspId && !(org.type === OrganizationType.CLIENT && org.mspId === auth.mspId)` (es otra MSP o una `CLIENT` de otra MSP) → finaliza la transacción `READ ONLY`, registra `auth.cross_tenant_denied` (`entityType: 'Organization'`, `entityId: query.organizationId`, `organizationId: auth.orgId`, `metadata: { attemptedOrganizationId: query.organizationId, method: 'GET' }`) **fuera** de la transacción y responde `404 Not Found`.
     - Si pertenece al ámbito (incluida la propia MSP, una `CLIENT` `SUSPENDED` o una `CLIENT` con `deletedAt !== null`) → filtra por `audit_log.organization_id = org.id`.
   - **Listado en sesión `CLIENT` (`MSP_ADMIN` en sesión `CLIENT` o `CLIENT_ADMIN`):**
     - Filtra estrictamente por `audit_log.organization_id = auth.orgId`.
     - Cuando `auth.role === Role.CLIENT_ADMIN`, excluye explícitamente tanto en `items` como en `COUNT(*)` los eventos de comentarios internos de tickets: `NOT (audit_log.action = 'ticket.comment_added' AND audit_log.metadata->>'isInternal' = 'true')` (para `MSP_ADMIN` en sesión `CLIENT` permanecen visibles).
   - **Detalle `GET /api/audit-logs/:id`:**
     - Consulta `AuditLog` por `id` junto con `LEFT JOIN organizations` (`withDeleted: true`) dentro de la transacción `READ ONLY`.
     - Si no existe → responde `404 Not Found` (`"Registro de auditoría no encontrado"`) sin registrar `auth.cross_tenant_denied`.
     - Si existe pero `auditLog.organizationId === null` o su organización no pertenece al ámbito efectivo del actor (en sesión `CLIENT`: `auditLog.organizationId !== auth.orgId`; en sesión `MSP`: `org.id !== auth.mspId && !(org.type === 'CLIENT' && org.mspId === auth.mspId)`) → finaliza la transacción `READ ONLY`, registra `auth.cross_tenant_denied` (`entityType: 'AuditLog'`, `entityId: id`, `organizationId: auth.orgId`, `metadata: { attemptedAuditLogId: id, method: 'GET' }`) **fuera** de la transacción y responde `404 Not Found`.
     - Si pertenece a `auth.orgId`, `auth.role === Role.CLIENT_ADMIN`, `auditLog.action === 'ticket.comment_added'` y `auditLog.metadata?.isInternal === true` → finaliza la transacción `READ ONLY` y responde `404 Not Found` (`"Registro de auditoría no encontrado"`) **sin** registrar `auth.cross_tenant_denied`, para no filtrar la existencia de notas internas del MSP (coherente con SPEC 07). Para `MSP_ADMIN` permanece visible (`200 OK`).

3. **Filtro `actorUserId` pasivo (anti-enumeración e histórico):**
   - Si `query.actorUserId` está presente, agrega únicamente la condición `audit_log.actor_user_id = :actorUserId` combinada con el filtro obligatorio de ámbito organizacional.
   - No consulta previamente `users` ni `memberships` para rechazar con `404` si el usuario no existe o ya no pertenece a la organización: si tuvo eventos históricos en el ámbito los devuelve (aunque el usuario hoy esté desactivado, removido de la organización o dado de baja lógica), y si no tuvo eventos en el ámbito devuelve `items: []`, `total: 0` sin revelar si el `actorUserId` existe en otros tenants.

### 3. Sanitización defensiva de `metadata` y privacidad en lectura

Aunque `AuditService.record` ya valida claves prohibidas al escribir, el módulo de lectura implementa una capa pura `sanitizeAuditMetadata(metadata, actorRole)` en `audit-rules.ts`:

1. Recorre recursivamente objetos y arreglos de `metadata` devolviendo siempre una copia nueva **sin mutar nunca** el objeto original ni sus subestructuras recibidas de TypeORM (si `metadata === null` o no es un objeto plano, retorna `null`).
2. Omite cualquier clave en cualquier nivel de anidación que cumpla `isProhibitedMetadataKey(key)` (reutilizando la misma regla exportada por `audit.service.ts`).
3. Para la clave `email` detectada de forma **case-insensitive** (`key.toLowerCase() === 'email'`) en cualquier nivel de anidación de objetos o arreglos (como en el evento `user.deleted` de `users.service.ts`), preservando siempre `emailHash`:
   - Si `actorRole === Role.CLIENT_ADMIN`: **omite** la clave `email` (o `Email`, etc.) de `metadata`.
   - Si `actorRole === Role.MSP_ADMIN`: **enmascara** su valor string con `maskEmail(value)` (conservando el primer carácter del local-part + `***@` + dominio; `maskEmail` devuelve `'[REDACTED]'` ante valores no string, strings vacíos, solo espacios, múltiples `@`, ausencia de local-part o dominios malformados como sin punto o con etiquetas vacías).
4. `ipAddress` y `userAgent`:
   - Si `actorRole === Role.MSP_ADMIN`: se devuelven los valores persistidos (`string | null`).
   - Si `actorRole === Role.CLIENT_ADMIN`: se devuelven siempre `null`, manteniendo un contrato OpenAPI único sin fugas de metadatos de red de operadores MSP ni de usuarios finales.

### 4. Consistencia MVCC, ordenamiento y no recursión de auditoría

- **Transacción `REPEATABLE READ` + `SET TRANSACTION READ ONLY`:**
  - `AuditQueryService` (o los métodos de consulta en `AuditService` / servicio dedicado `AuditQueryService`) abre `dataSource.transaction('REPEATABLE READ', async (manager) => { ... })`, ejecuta `await manager.query('SET TRANSACTION READ ONLY')` como primera sentencia y corre **secuencialmente con `await`** (nunca `Promise.all` sobre el mismo `EntityManager`):
    1. Validación de `?organizationId` (en sesión `MSP`, si aplica).
    2. Consulta `items` paginada (`ORDER BY audit_log.created_at DESC, audit_log.id DESC LIMIT :limit OFFSET :offset`) con `LEFT JOIN` a `actor` y `organization` usando `withDeleted()`.
    3. Consulta `total` (`COUNT(*)`, sin cast `::int` en SQL, convertido estrictamente mediante `toSafeTotalInt` validando `Number.isSafeInteger()`) con exactamente los mismos predicados `WHERE` (incluida la exclusión de comentarios internos para `CLIENT_ADMIN` y sin los `LEFT JOIN` a `users`/`organizations` salvo el filtro de ámbito MSP sobre `organization` para no penalizar el `COUNT`).
  - Garantiza que `items` y `meta.total` correspondan exactamente al mismo snapshot MVCC sin advisory locks ni bloqueos sobre escrituras concurrentes de `AuditService.record`.
- **No recursión de auditoría:**
  - Las lecturas autorizadas (`200 OK`) y los `404` por recursos inexistentes sobre `/api/audit-logs` **NO** invocan `AuditService.record(...)`.
  - Únicamente los intentos cross-tenant verificados registran `auth.cross_tenant_denied` **fuera** de la transacción `READ ONLY` con manejo defensivo (`try/catch` + `Logger.error`) para no interrumpir el `404`.

## Plan de implementación

> **Nota de política del repositorio:** No se crean archivos `*.controller.spec.ts` ni `*.dto.spec.ts`. Las pruebas unitarias cubren únicamente reglas puras (`audit-rules.spec.ts`), resolución de ámbito (`audit-scope.spec.ts`) y garantías transaccionales del servicio (`audit-query.service.spec.ts`), manteniendo intacto `audit.service.spec.ts`; la cobertura HTTP, SQL, índices, aislamiento multi-tenant e invariantes se consolida en `backend/test/audit.e2e-spec.ts` contra `nexoit_test`.

1. **Migración SQL de índices (`AddAuditLogsQueryIndexes`) y entidad `AuditLog`:**
   - Crear la migración `backend/src/database/migrations/<timestamp>-AddAuditLogsQueryIndexes.ts` creando los 5 índices compuestos con `DESC` (`idx_audit_logs_org_created_id`, `idx_audit_logs_created_id`, `idx_audit_logs_action_created_id`, `idx_audit_logs_entity_created_id`, `idx_audit_logs_actor_created_id`) y eliminando los dos índices iniciales redundantes en `up` (con reversión exacta en `down`).
   - Registrar la migración en `backend/src/database/migrations/` (verificar carga en `data-source.ts` y `database.module.ts`) y actualizar los `@Index` documentales en `backend/src/database/entities/audit-log.entity.ts`.
   - Verificar y actualizar `backend/test/database-constraints.e2e-spec.ts` si referencia los dos índices originales reemplazados por `AddAuditLogsQueryIndexes` (`idx_audit_logs_organization_id_created_at` e `idx_audit_logs_actor_user_id_created_at`), además de validar en E2E la existencia en `pg_indexes` de los 5 índices nuevos.
2. **Constantes y reglas puras (`audit.constants.ts` y `audit-rules.ts`):**
   - Crear `backend/src/modules/audit/audit.constants.ts` (`DEFAULT_PAGE = 1`, `DEFAULT_LIMIT = 20`, `MAX_LIMIT = 100`, `MAX_DATE_RANGE_DAYS = 90`, constante interna/documental `AUDIT_RETENTION_DAYS = 365`, mensajes de error en español).
   - Crear `backend/src/modules/audit/audit-rules.ts` con:
     - `maskEmail(email: string): string` (devuelve `'[REDACTED]'` ante strings vacíos, espacios, múltiples `@` o dominios malformados)
     - `sanitizeAuditMetadata(metadata: Record<string, unknown> | null, actorRole: Role): Record<string, unknown> | null` reutilizando `isProhibitedMetadataKey` de `audit.service.ts`, sin mutar nunca el objeto recibido de TypeORM y aplicando detección case-insensitive de `email` en cualquier nivel de anidación preservando `emailHash`.
     - `toAuditLogResponseDto(row, actorRole): AuditLogResponseDto` aplicando visibilidad por rol de `ipAddress`/`userAgent` y proyección segura de `actor` y `organization` (incluyendo `isDeleted`).
     - `toSafeTotalInt(rawCount: unknown): number` validando `Number.isSafeInteger()` (`>= 0`).
3. **DTOs de consulta y respuesta:**
   - Crear `backend/src/modules/audit/dto/list-audit-logs-query.dto.ts` con `ListAuditLogsQueryDto`, validaciones estrictas de UUID v4, strings acotados con `trimIfString` sin conversión a `undefined` en `action`/`entityType`/`entityId`, timestamps ISO 8601 estrictos con hora y zona horaria (`Z` o `±HH:MM`) en `from`/`to`, paginación y helper `validateListAuditLogsQuery`.
   - Crear `backend/src/modules/audit/dto/audit-log-response.dto.ts` con las clases DTO concretas `AuditLogActorSummaryDto`, `AuditLogOrganizationSummaryDto`, `AuditLogResponseDto`, `AuditLogListMetaDto` y `AuditLogListResponseDto` anotadas con `@ApiProperty` / `@ApiPropertyOptional`.
4. **Servicio de ámbito (`AuditScopeService`):**
   - Crear `backend/src/modules/audit/audit-scope.service.ts` separando:
     - Validación previa síncrona fuera de transacción (`PLATFORM_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_USER` → `403`, sesión `CLIENT` con `query.organizationId !== auth.orgId` → `recordCrossTenantDenied` + `404`).
     - Resolución transaccional `resolveMspOrganizationInTransaction(auth, requestedOrgId, manager)` con `withDeleted: true` para sesión `MSP` filtrada por `?organizationId`.
     - Verificación `isOrganizationInMspScope(mspId, org)` (acepta `org.id === mspId` o `org.type === OrganizationType.CLIENT && org.mspId === mspId`, sin filtrar por `status` ni `deletedAt`).
     - Helper `recordCrossTenantDenied` (soporta `entityType: 'Organization' | 'AuditLog'`) invocado siempre fuera de la transacción `READ ONLY`.
5. **Servicio de consulta (`AuditQueryService`):**
   - Crear `backend/src/modules/audit/audit-query.service.ts` inyectando `DataSource` y `AuditScopeService` (sin modificar `AuditService.record`):
     - `list(auth, query, context)`: valida query y ámbito inicial, abre `dataSource.transaction('REPEATABLE READ', ...)` con `SET TRANSACTION READ ONLY`, ejecuta secuencialmente con `await` la validación opcional de `?organizationId`, la consulta paginada (`ORDER BY created_at DESC, id DESC`, `withDeleted()` en joins, excluyendo `ticket.comment_added` con `metadata->>'isInternal' = 'true'` cuando `auth.role === Role.CLIENT_ADMIN`) y el `COUNT(*)` sin `::int` convertido con `toSafeTotalInt` sobre el mismo `EntityManager`; fuera de la transacción maneja `cross_tenant_denied` + `404` o `not_found` + `404`, y mapea DTOs con `audit-rules.ts`.
     - `findOne(auth, id, context)`: valida ámbito inicial, abre `REPEATABLE READ READ ONLY`, busca el `AuditLog` por `id` con `LEFT JOIN` a `actor` y `organization` (`withDeleted: true`); si `organizationId === null` o fuera de ámbito, cierra la transacción y registra `auth.cross_tenant_denied` fuera de transacción antes de lanzar `404`; si pertenece a `auth.orgId` pero `auth.role === Role.CLIENT_ADMIN` y es `ticket.comment_added` con `metadata.isInternal === true`, cierra la transacción y responde `404` **sin** registrar `auth.cross_tenant_denied`.
6. **Controlador `/api/audit-logs` y registro en `AuditModule`:**
   - Crear `backend/src/modules/audit/audit.controller.ts` con `@ApiTags('Audit')`, `@ApiBearerAuth('bearerAuth')`, `@Controller('audit-logs')` y `@Roles(Role.MSP_ADMIN, Role.CLIENT_ADMIN)` exponiendo `GET /api/audit-logs` y `GET /api/audit-logs/:id` (`ParseUUIDPipe({ version: '4' })`), con documentación Swagger completa (`200`, `400`, `401`, `403`, `404`, `429`, `503`), sin inyectar `DataSource`, `EntityManager` ni repositorios.
   - Registrar `AuditScopeService`, `AuditQueryService` y `AuditController` en `backend/src/modules/audit/audit.module.ts` (manteniendo `AuditService` y `TypeOrmModule` exportados).
7. **Pruebas unitarias críticas y E2E consolidadas:**
   - Unitarias críticas:
     - `backend/src/modules/audit/audit-rules.spec.ts`: `maskEmail` (emails válidos y devolución de `'[REDACTED]'` para vacíos, espacios, múltiples `@` y dominios malformados), `sanitizeAuditMetadata` (inmutabilidad garantizada sobre el objeto original de TypeORM, claves prohibidas anidadas en objetos/arrays, `email`/`Email` case-insensitive en cualquier nivel de anidación omitido para `CLIENT_ADMIN` y enmascarado para `MSP_ADMIN`, preservación de `emailHash`/`familyId`/`attemptedOrganizationId`), visibilidad de `ipAddress`/`userAgent` por rol, `isDeleted` en `actor` y `organization`, y `toSafeTotalInt`.
     - `backend/src/modules/audit/audit-scope.spec.ts`: denegación `403` de `PLATFORM_ADMIN`, `MSP_TECHNICIAN` y `CLIENT_USER`; sesión `MSP` agregada vs `?organizationId` (incluyendo propia MSP, `CLIENT` `SUSPENDED` y `CLIENT` eliminada lógicamente); sesión `CLIENT` rechazando `?organizationId` ajeno (incluido `mspId`) con `404` + `auth.cross_tenant_denied`; rechazo de `organization_id IS NULL`.
     - `backend/src/modules/audit/audit-query.service.spec.ts`: verificación de `REPEATABLE READ` + `SET TRANSACTION READ ONLY` como primera sentencia, ejecución estrictamente secuencial con `await` sobre el mismo `EntityManager`, uso de `toSafeTotalInt` sobre `COUNT(*)` sin `::int`, exclusión de `ticket.comment_added` con `isInternal: true` para `CLIENT_ADMIN` (`list` y `findOne` → `404` sin `auth.cross_tenant_denied`) mientras sigue visible para `MSP_ADMIN`, registro de `auth.cross_tenant_denied` siempre fuera de la transacción `READ ONLY`, y no invocación de `AuditService.record` en lecturas exitosas.
   - E2E en `backend/test/audit.e2e-spec.ts` contra `nexoit_test`:
     - `401` sin token y `403` para `PLATFORM_ADMIN`, `MSP_TECHNICIAN` y `CLIENT_USER`.
     - En sesión `MSP` (`MSP_ADMIN`): listado agregado incluyendo eventos de la propia `MSP` y de sus `CLIENT` (`ACTIVE`, `SUSPENDED` y `deleted_at IS NOT NULL`), exclusión estricta de eventos con `organization_id IS NULL` (`auth.login_failed`, `auth.login_succeeded`, `auth.refresh_reused` pendiente, `auth.cross_tenant_denied` con `orgId = null`), filtro por `?organizationId` válido (`MSP` o `CLIENT` propia) y rechazo con `404` + `auth.cross_tenant_denied` para `?organizationId` de otra MSP o `404` sin auditoría para UUID inexistente.
     - En sesión `CLIENT` (`MSP_ADMIN` en sesión `CLIENT` y `CLIENT_ADMIN`): acotación estricta a `auth.orgId`, rechazo con `404` + `auth.cross_tenant_denied` al enviar `?organizationId` distinto (incluido su `mspId` o una `CLIENT` hermana), validación de `ipAddress`/`userAgent` visibles para `MSP_ADMIN` y `null` para `CLIENT_ADMIN`, validación de `metadata.email` omitido para `CLIENT_ADMIN` y enmascarado para `MSP_ADMIN`, y verificación explícita de que `ticket.comment_added` con `isInternal: true` queda excluido en `GET /api/audit-logs` (items y `meta.total`) y responde `404` sin `auth.cross_tenant_denied` en `GET /api/audit-logs/:id` para `CLIENT_ADMIN` mientras sigue visible para `MSP_ADMIN` (y los comentarios públicos `isInternal: false` siguen visibles para ambos).
     - Filtros (`action`, `actorUserId` histórico/eliminado/no existente sin oráculo, `entityType`, `entityId`, `from`/`to` válidos y `400` con strings vacíos/espacios en `action`/`entityType`/`entityId`, fechas sin hora/timezone en `from`/`to`, `from > to` o rango > 90 días), paginación (`page`, `limit`, `meta.total`, `meta.totalPages`) y orden determinístico `createdAt DESC, id DESC` en eventos con mismo timestamp.
     - `GET /api/audit-logs/:id`: `200` dentro de ámbito (incluyendo cuando `actor` u `organization` tienen `deleted_at IS NOT NULL`), `400` con UUID inválido, `404` sin auditoría si no existe, `404` + `auth.cross_tenant_denied` si pertenece a otra organización o si tiene `organization_id IS NULL`.
     - Verificación de ausencia de eventos nuevos en `audit_logs` tras lecturas autorizadas (`200 OK`) y verificación en `pg_indexes` de los índices de la migración `AddAuditLogsQueryIndexes`.
     - Verificación de ausencia de `*.controller.spec.ts` y `*.dto.spec.ts` en `backend/src/modules/audit/`.
8. **Documentación final:**
   - Actualizar `README.md` documentando `GET /api/audit-logs`, `GET /api/audit-logs/:id`, sus filtros, matriz de permisos, política de exposición de `metadata`/`ipAddress`/`userAgent`, política de retención MVP (`365 días`) e índices agregados.

## Criterios de aceptación

- [x] Existe la migración SQL versionada `AddAuditLogsQueryIndexes` en `backend/src/database/migrations/` con los 5 índices compuestos con `DESC` sobre `audit_logs`, ejecutada y verificada contra `pg_indexes` en `nexoit_test` sin alterar `AuditService.record` ni el esquema de columnas de `audit_logs`.
- [x] `GET /api/audit-logs` y `GET /api/audit-logs/:id` están expuestos en `AuditController` sin inyectar `DataSource`, `EntityManager` ni repositorios, y todas las clases DTO (`ListAuditLogsQueryDto`, `AuditLogActorSummaryDto`, `AuditLogOrganizationSummaryDto`, `AuditLogResponseDto`, `AuditLogListMetaDto`, `AuditLogListResponseDto`) tienen anotaciones completas de `@nestjs/swagger`.
- [x] `PLATFORM_ADMIN`, `MSP_TECHNICIAN` y `CLIENT_USER` reciben `403 Forbidden` en todos los endpoints de `/api/audit-logs`.
- [x] En sesión `MSP`, `MSP_ADMIN` consulta eventos de su propia `MSP` y de todas sus `CLIENT` (`ACTIVE`, `SUSPENDED` y `deleted_at IS NOT NULL`), y en sesión `CLIENT` (`MSP_ADMIN` en contexto `CLIENT` o `CLIENT_ADMIN`) solo consulta eventos de `auth.orgId` sin poder ampliar el ámbito mediante `mspId` ni `?organizationId`.
- [x] Los eventos con `organization_id IS NULL` nunca aparecen en `GET /api/audit-logs`, y consultar uno por `GET /api/audit-logs/:id` responde `404 Not Found` y registra `auth.cross_tenant_denied` fuera de la transacción `READ ONLY`.
- [x] Para `CLIENT_ADMIN`, los eventos `ticket.comment_added` con `metadata.isInternal === true` quedan excluidos de `GET /api/audit-logs` (en `items` y en `meta.total`) y responden `404 Not Found` sin registrar `auth.cross_tenant_denied` en `GET /api/audit-logs/:id`, mientras permanecen visibles para `MSP_ADMIN`.
- [x] `actorUserId` filtra pasivamente dentro del ámbito (devolviendo eventos de actores históricos o eliminados lógicamente, y lista vacía sin error `404` para UUIDs sin eventos en el ámbito); `?organizationId` existente fuera de ámbito responde `404 Not Found` y registra `auth.cross_tenant_denied`.
- [x] `GET /api/audit-logs` exige `from` y `to` en formato ISO 8601 estricto con hora y zona horaria (`Z` o `±HH:MM`), valida `from <= to`, rango máximo de 90 días cuando ambos están presentes, rechaza strings vacíos o solo espacios en `action`/`entityType`/`entityId` con `400`, valida `page >= 1`, `1 <= limit <= 100` (default `20`), exige `Number.isSafeInteger((page - 1) * limit)` (`400` si excede rango seguro), y ordena determinísticamente por `createdAt DESC, id DESC`.
- [x] `ipAddress` y `userAgent` se exponen a `MSP_ADMIN` y se devuelven siempre `null` a `CLIENT_ADMIN`; `sanitizeAuditMetadata` nunca muta el objeto original de TypeORM, elimina recursivamente claves prohibidas, oculta `metadata.email` (case-insensitive) para `CLIENT_ADMIN` mientras lo enmascara para `MSP_ADMIN` (con `maskEmail` devolviendo `'[REDACTED]'` ante formatos inválidos/espacios/múltiples `@`), y preserva `emailHash`.
- [x] Las consultas de `AuditQueryService` se ejecutan secuencialmente con `await` dentro de una transacción `REPEATABLE READ` con `SET TRANSACTION READ ONLY` como primera sentencia, convierten `COUNT(*)` sin `::int` mediante `toSafeTotalInt` validando `Number.isSafeInteger()`, no generan nuevos registros en `audit_logs` ante lecturas autorizadas (`200 OK`) y registran `auth.cross_tenant_denied` únicamente fuera de la transacción.
- [x] La política de retención de `AuditLog` en el MVP (conservación indefinida sin purga automática, con `365 días` como retención operativa mínima garantizada y `AUDIT_RETENTION_DAYS` como constante interna/documental no expuesta en Swagger, append-only sin cron, workers, Redis, colas ni `DELETE`/`UPDATE` en aplicación) queda documentada en la spec, constantes y `README.md`.
- [x] Existen `audit.service.spec.ts`, `audit-rules.spec.ts`, `audit-scope.spec.ts` y `audit-query.service.spec.ts`, no existen `*.controller.spec.ts` ni `*.dto.spec.ts` en `backend/src/modules/audit/`, y pasan `npx tsc --noEmit`, `npm run lint`, `npm test` y `npm run test:e2e` (incluyendo `backend/test/audit.e2e-spec.ts`).

## Decisiones tomadas y descartadas

- **Sí:** Restringir `/api/audit-logs` a `MSP_ADMIN` y `CLIENT_ADMIN`, devolviendo `403` a `PLATFORM_ADMIN`, `MSP_TECHNICIAN` y `CLIENT_USER`. Respeta la separación estricta de `PLATFORM_ADMIN` fuera de datos de tenants (SPEC 01) y el perfil operativo sin gestión administrativa de `MSP_TECHNICIAN` y `CLIENT_USER`.
- **No:** Abrir `/api/audit-logs` a `PLATFORM_ADMIN` o `MSP_TECHNICIAN`. Mezclaría vistas de plataforma con datos multi-tenant o expondría trazas administrativas/IPs a personal técnico no administrador.
- **Sí:** Excluir eventos con `organization_id IS NULL` en `/api/audit-logs`. Evita filtrar eventos globales o previos a la selección de tenant (`auth.login_failed`, `auth.login_succeeded`, `auth.cross_tenant_denied` globales o acciones de `PLATFORM_ADMIN`) a tenants individuales.
- **No:** Exponer `organization_id IS NULL` en vista `MSP` filtrando por `actorUserId`. Podría filtrar eventos de identidad de usuarios compartidos o de otros tenants si un usuario tiene memberships en múltiples MSPs.
- **Sí:** Incluir eventos de la propia `MSP` y de sus `CLIENT` (`ACTIVE`, `SUSPENDED` y `deleted_at IS NOT NULL`) en sesión `MSP`, proyectando `actor` y `organization` con `LEFT JOIN` `withDeleted()`. Preserva la trazabilidad histórica exigida por `ON DELETE RESTRICT` sin ocultar evidencias tras bajas lógicas.
- **No:** Ocultar logs de organizaciones o actores con `deleted_at IS NOT NULL`. Rompería la auditoría forense de eventos como `organization.deleted` o `user.deleted`.
- **Sí:** Filtrado pasivo de `actorUserId` sin validación previa de pertenencia y uso de `LEFT JOIN` con `withDeleted()`. Soporta actores históricos y evita convertir el filtro en un oráculo de existencia global de usuarios.
- **No:** Validar previamente `actorUserId` contra `users`/`memberships` lanzando `404`. Impediría consultar logs de usuarios removidos y permitiría enumerar usuarios de otras organizaciones.
- **Sí:** Ocultar `ticket.comment_added` con `metadata.isInternal === true` a `CLIENT_ADMIN` (`WHERE` en listado/`COUNT(*)` y `404` sin `auth.cross_tenant_denied` en `:id`), manteniendo visibilidad para `MSP_ADMIN`. Evita filtrar la existencia de notas internas del MSP en coherencia con SPEC 07.
- **No:** Exponer eventos de comentarios internos a `CLIENT_ADMIN` o registrar `auth.cross_tenant_denied` cuando intenta consultar uno por ID.
- **Sí:** Sanitización defensiva recursiva de `metadata` en lectura (eliminación de claves prohibidas + ocultamiento/enmascaramiento case-insensitive de `email` en cualquier nivel preservando `emailHash`) y `ipAddress`/`userAgent` en `null` para `CLIENT_ADMIN`. Mitiga fugas de PII o metadatos de red sin alterar lo persistido en base de datos ni romper `AuditService.record`.
- **No:** Modificar `users.service.ts` para cambiar la escritura de `user.deleted` en esta spec o exponer IP/User-Agent a `CLIENT_ADMIN`. Alteraría el alcance de SPEC 05 y expondría datos de red innecesarios al cliente.
- **Sí:** Agregar `AddAuditLogsQueryIndexes` (migración SQL con índices compuestos `DESC`) y ejecutar lecturas en `REPEATABLE READ READ ONLY`. Garantiza paginación determinística (`createdAt DESC, id DESC`), consistencia exacta entre `items` y `total` sin locks y rendimiento predecible.
- **No:** Mantener solo los dos índices iniciales sin `id DESC` o usar `cron`/workers/Redis para retención en el MVP. Generaría ordenamientos costosos y añadiría infraestructura no aprobada para el MVP.

## Riesgos identificados

| Riesgo | Mitigación |
| --- | --- |
| Fuga de eventos globales o de otros tenants vía `organization_id IS NULL` | Filtro obligatorio `audit_log.organization_id IS NOT NULL` en `GET /api/audit-logs` y tratamiento de `organization_id IS NULL` en `GET /api/audit-logs/:id` como fuera de ámbito (`404` + `auth.cross_tenant_denied`). |
| Ampliación de ámbito desde sesión `CLIENT` usando `mspId` o `?organizationId` | `AuditScopeService` valida `isMspSession = auth.orgId === auth.mspId`; cualquier sesión `CLIENT` queda fijada a `auth.orgId` y rechaza `?organizationId !== auth.orgId` con `404` + `auth.cross_tenant_denied`. |
| Exposición de PII (`email` en `user.deleted`) o metadatos de red (`ipAddress`, `userAgent`) o existencia de notas internas a `CLIENT_ADMIN` | `sanitizeAuditMetadata` omite `email` (case-insensitive) para `CLIENT_ADMIN` y lo enmascara para `MSP_ADMIN`; `toAuditLogResponseDto` fuerza `ipAddress: null` y `userAgent: null` para `CLIENT_ADMIN`; `AuditQueryService` excluye `ticket.comment_added` con `isInternal: true` para `CLIENT_ADMIN` (`404` sin `auth.cross_tenant_denied` en `:id`). |
| Pérdida de trazabilidad o errores de join cuando `User` u `Organization` tienen `deleted_at IS NOT NULL` | Consultas con `LEFT JOIN` habilitando `withDeleted()` en `actor` y `organization` (nunca `INNER JOIN` excluyendo `deleted_at`) y proyección booleana `isDeleted`. |
| Degradación de rendimiento en listados paginados por falta de índices de `action`, `entity` o desempate `id DESC` | Migración SQL `AddAuditLogsQueryIndexes` con índices compuestos `(..., created_at DESC, id DESC)` más límite máximo de `limit = 100` y ventana máxima de `90 días` cuando se usa rango `from`/`to`. |
| Inconsistencia entre `items` y `meta.total` o intento de auditar dentro de transacción `READ ONLY` | Ejecución secuencial con `await` dentro de `REPEATABLE READ` + `SET TRANSACTION READ ONLY`; `auth.cross_tenant_denied` se registra siempre fuera de la transacción `READ ONLY`. |
| Crecimiento ilimitado de `audit_logs` a largo plazo | Política explícita de retención operativa mínima de `365 días` documentada e índices optimizados; purga/archivado controlado diferido fuera del MVP. |

## Lo que **no** está en esta spec

- Modificaciones a `AuditService.record(...)` ni nuevos eventos de auditoría en los módulos existentes.
- Endpoint `/api/platform/audit-logs` para `PLATFORM_ADMIN` o consulta de eventos con `organization_id IS NULL`.
- Mutaciones HTTP (`POST`, `PATCH`, `PUT`, `DELETE`) sobre `/api/audit-logs`.
- Cron jobs, workers en background, Redis, colas o purga automática de registros antiguos.
- Exportación CSV/PDF, reportes gráficos o interfaz en `frontend/`.
