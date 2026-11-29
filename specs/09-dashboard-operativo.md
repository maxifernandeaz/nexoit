# SPEC 09 — Dashboard operativo

> **Estado:** Implemented
> **Depende de:** SPEC 01, SPEC 02, SPEC 03, SPEC 04, SPEC 05, SPEC 06, SPEC 07, SPEC 08
> **Fecha:** 2026-11-29
> **Objetivo:** Implementar en el backend el módulo de Dashboard Operativo (`/api/dashboard`) de solo lectura con agregaciones SQL consistentes sobre organizaciones, activos, tickets y mantenimiento preventivo, respetando el aislamiento multi-tenant y los permisos de los cinco roles.

## Historial de cambios

- **v1 (2026-11-29):** Versión inicial en estado `Draft`.
- **v2 (2026-11-29):** Mueve la validación en BD de `?organizationId` (sesión `MSP`) al interior del mismo snapshot `REPEATABLE READ READ ONLY` manteniendo la auditoría `auth.cross_tenant_denied` fuera de la transacción; exige ejecución secuencial con `await` sobre el `EntityManager` transaccional; agrega filtros explícitos `msp_id` y `organization_id` en tablas hijas para defensa en profundidad e índices; elimina `::int` en SQL mediante conversión estricta `toNonNegativeInt` con `Number.isSafeInteger()`; incorpora `dashboard.service.spec.ts` para verificar las garantías transaccionales; documenta invariantes matemáticas del contrato, la definición exacta de `assets.unassigned`, clases DTO concretas para Swagger/OpenAPI y elimina la mención residual a `GROUP BY`. Aprobación explícita de la spec (`Approved`).

## Por qué existe esta spec

La Spec 01 delimitó el módulo `dashboard` como "KPIs básicos de tickets abiertos, activos e intervenciones de mantenimiento en el ámbito activo, sin reportes avanzados", y fijó que los agregados MSP solo pueden ejecutarse desde una sesión con organización activa `MSP` y rol efectivo `MSP_*`. Las Specs 04, 06, 07 y 08 materializaron respectivamente las entidades `Organization`, `Asset`, `Ticket` y `MaintenanceTask` junto con sus reglas de ciclo de vida, visibilidad por rol y aislamiento multi-tenant.

Sin esta spec el frontend no dispone de un resumen operativo consolidado en una sola petición y tendría que disparar múltiples listados paginados o cargar colecciones para calcular contadores en cliente. Esta spec define el contrato HTTP único `GET /api/dashboard`, las definiciones exactas de sus KPIs mediante agregaciones SQL, la resolución de ámbito y visibilidad por rol y las garantías de consistencia de lectura sin bloqueos ni transacciones de escritura.

## Alcance

**Incluido:**

- Módulo `dashboard` en `backend/src/modules/dashboard/` registrado en `AppModule` con un único endpoint de solo lectura:
  - `GET /api/dashboard` (con parámetro de consulta opcional `?organizationId=<uuid>`).
- Agregaciones SQL directas en una única pasada por tabla mediante `COUNT(*)` y `COUNT(*) FILTER (WHERE ...)` (devolviendo 1 fila por tabla consultada) sobre `organizations`, `assets`, `tickets` y `maintenance_tasks`, evitando cargar colecciones completas de entidades en memoria.
- Exclusión obligatoria de registros con `deleted_at IS NOT NULL` en todas las tablas consultadas (incluido el `INNER JOIN` sobre `organizations` al agregar `assets`, `tickets` y `maintenance_tasks`).
- Aislamiento multi-tenant y autorización estricta de los cinco roles:
  - `PLATFORM_ADMIN`: `403 Forbidden` en `/api/dashboard`.
  - `MSP_ADMIN` y `MSP_TECHNICIAN` en sesión `MSP` (`auth.orgId === auth.mspId`): agregación de todas las `CLIENT` no eliminadas de su MSP (incluidas `SUSPENDED`) cuando no se envía `organizationId`; o alcance acotado a una `CLIENT` perteneciente a `auth.mspId` cuando se filtra por `?organizationId`.
  - `MSP_ADMIN` y `MSP_TECHNICIAN` en sesión `CLIENT` (`auth.orgId !== auth.mspId`): alcance estrictamente acotado a `auth.orgId` (el claim `mspId` nunca amplía ámbito).
  - `CLIENT_ADMIN`: alcance acotado a `auth.orgId` sobre activos, tickets y mantenimiento de su `CLIENT`.
  - `CLIENT_USER`: alcance acotado a `auth.orgId`, con métricas de `assets` y `maintenance` sobre su `CLIENT` y métricas de `tickets` filtradas obligatoriamente por `ticket.requester_id = auth.userId` (coherente con SPEC 07).
- Respuesta `404 Not Found` y registro de `auth.cross_tenant_denied` en `AuditLog` **fuera** de la transacción `READ ONLY` ante intentos de consultar un `organizationId` fuera del ámbito autorizado.
- Captura de un único `now` UTC por request (`generatedAt`) para evaluar `maintenance.overdue` y `maintenance.upcoming7d` de forma determinística.
- Ejecución secuencial con `await` de la validación opcional de `Organization` (en sesión `MSP` con `?organizationId`) y de las consultas agregadas dentro de una única transacción `REPEATABLE READ` con `SET TRANSACTION READ ONLY`, sin advisory locks ni transacciones de escritura.
- DTOs con `class-validator`, `class-transformer` y clases DTO concretas anotadas con `@ApiProperty` / `@ApiPropertyOptional` de `@nestjs/swagger` (`GetDashboardQueryDto`, `DashboardResponseDto` y todas las clases DTO anidadas).
- Actualización de `README.md` y pruebas siguiendo la política del repositorio: sin archivos `*.controller.spec.ts` ni `*.dto.spec.ts`; unitarias críticas de mapeo/reglas puras (`dashboard-rules.spec.ts`), resolución de ámbito (`dashboard-scope.spec.ts`) y garantías transaccionales del servicio (`dashboard.service.spec.ts`), más suite E2E consolidada en `backend/test/dashboard.e2e-spec.ts` contra `nexoit_test`.

**Fuera del alcance (specs futuras):**

- Nuevas entidades, tablas, columnas, enums, vistas materializadas, índices o migraciones SQL.
- Endpoints adicionales por dominio (`/api/dashboard/tickets`, `/api/dashboard/msp`, etc.) o listas detalladas Top-N de tickets, activos o tareas.
- Desgloses por cada empresa cliente en la respuesta MSP, series temporales, gráficos históricos o comparativas entre períodos.
- Filtros adicionales en `GET /api/dashboard` (rango de fechas, técnico asignado, categoría, prioridad o búsqueda textual).
- Métricas o consultas sobre `AuditLog` (SPEC 10), SLAs, notificaciones, exportación CSV/PDF, caché distribuida (Redis) o streaming (SSE/WebSockets).
- Advisory locks o transacciones de escritura en el módulo `dashboard`.
- Frontend en `frontend/`.

## Decisiones heredadas que no se reabren

- `AuthContext` (`orgId`, `mspId`, `role`, `platformRole`, `sessionVersion`) se obtiene exclusivamente de `TenantContextGuard` tras revalidar usuario, membership, organización y MSP dueña contra PostgreSQL en cada request; nunca se confía en headers, body o claims sin revalidar.
- Una sesión con organización activa `CLIENT` (`auth.orgId !== auth.mspId`) jamás puede utilizar su claim `mspId` para consultar agregados de la MSP ni de otras `CLIENT` del mismo grupo.
- `PLATFORM_ADMIN` no accede a datos operativos de tenants (`403 Forbidden`).
- Recurso u organización existente fuera del ámbito autorizado del actor responde `404 Not Found` (no `403`) y registra `auth.cross_tenant_denied`.
- Los controladores nunca inyectan `DataSource`, `EntityManager` ni repositorios de TypeORM; toda lógica de negocio y consulta vive en servicios.
- Prohibido `any`, `throw new Error()` para errores HTTP/negocio y exposición de detalles internos de PostgreSQL o TypeORM.
- Prohibido crear archivos `*.controller.spec.ts` o `*.dto.spec.ts`.

## Coherencia y tensiones resueltas con SPECs 01–08

Durante el análisis de las especificaciones previas se identificaron dos puntos de coherencia que esta spec resuelve explícitamente:

1. **Tratamiento de `CLIENT` en estado `SUSPENDED` desde una sesión `MSP`:**
   - La SPEC 01 (sección *Organizaciones suspendidas*) indicaba que administrar una `CLIENT` suspendida desde contexto `MSP` no habilitaba acceso operativo a inventario, tickets, mantenimiento ni dashboard mientras siguiera suspendida.
   - Sin embargo, las SPECs aprobadas e implementadas 06 (`/api/assets`), 07 (`/api/tickets`) y 08 (`/api/maintenance`) adoptaron el criterio uniforme de **permitir lectura (`GET`)** a `MSP_ADMIN` y `MSP_TECHNICIAN` en sesión `MSP` tanto en el agregado multi-cliente (incluyendo `CLIENT` `SUSPENDED`) como al filtrar por `?organizationId` de una `CLIENT` `SUSPENDED` de su MSP, reservando `409 Conflict` exclusivamente para mutaciones.
   - **Resolución en SPEC 09:** El dashboard sigue exactamente el contrato de lectura vigente en SPECs 06–08. En sesión `MSP`, las `CLIENT` `SUSPENDED` se contabilizan en `organizations.suspended` y se incluyen en las métricas agregadas y al filtrar por `?organizationId=<suspendedClientId>`, garantizando coherencia 1:1 entre los KPIs del dashboard y los totales devueltos por `GET /api/assets`, `GET /api/tickets` y `GET /api/maintenance`. Desde una sesión `CLIENT`, una organización `SUSPENDED` continúa bloqueada por `TenantContextGuard`.
2. **Visibilidad asimétrica de `CLIENT_USER` entre módulos (SPECs 06, 07 y 08):**
   - En SPEC 06 (`assets`) y SPEC 08 (`maintenance`), `CLIENT_USER` tiene acceso de lectura sobre todos los activos y todas las tareas de mantenimiento de su `CLIENT`.
   - En SPEC 07 (`tickets`), `CLIENT_USER` solo puede visualizar tickets de su `CLIENT` donde `requesterId === auth.userId`, sin acceso a tickets de otros solicitantes ni tickets con `requesterId = null`.
   - **Resolución en SPEC 09:** `CLIENT_USER` puede consultar `GET /api/dashboard`, pero sus KPIs de `tickets` filtran obligatoriamente `ticket.requester_id = auth.userId` para impedir fuga de volumen o prioridades de tickets ajenos dentro de la empresa cliente, mientras `assets` y `maintenance` reflejan la totalidad no eliminada de su `CLIENT`.

## Modelo de datos y contratos HTTP

### 1. Modelo de datos

Esta spec **no introduce entidades, columnas, enums, tablas, vistas, índices ni migraciones SQL**. Reutiliza exclusivamente las tablas existentes:

- `organizations` (`Organization`: `id`, `type`, `status`, `msp_id`, `deleted_at`)
- `assets` (`Asset`: `id`, `organization_id`, `assigned_user_id`, `category`, `status`, `deleted_at`)
- `tickets` (`Ticket`: `id`, `msp_id`, `organization_id`, `status`, `priority`, `requester_id`, `assigned_to_id`, `deleted_at`)
- `maintenance_tasks` (`MaintenanceTask`: `id`, `msp_id`, `organization_id`, `status`, `priority`, `scheduled_at`, `assigned_to_id`, `deleted_at`)

### 2. DTO de entrada (`GetDashboardQueryDto`)

En `backend/src/modules/dashboard/dto/get-dashboard-query.dto.ts`:

```ts
class GetDashboardQueryDto {
  organizationId?: string; // UUID v4 opcional
}
```

Reglas de validación:
- `organizationId` es opcional (`@IsOptional()`). Si se envía, debe ser UUID v4 válido (`@IsUUID('4', { message: 'El organizationId debe ser un UUID v4 válido' })`); en caso contrario, `ValidationPipe` global responde `400 Bad Request`.
- Cualquier query param no declarado es rechazado con `400 Bad Request` por `forbidNonWhitelisted: true`.

### 3. Contrato de respuesta (`DashboardResponseDto`)

En `backend/src/modules/dashboard/dto/dashboard-response.dto.ts` se deben implementar **clases DTO concretas** (no únicamente `type` aliases) con `@ApiProperty` y `@ApiPropertyOptional` explícitos para cada propiedad escalar y cada objeto anidado (`type: () => ...`, `nullable: true` cuando corresponda), de modo que `@nestjs/swagger` genere el esquema OpenAPI completo de toda la jerarquía:

- `DashboardOrganizationsSummaryDto`
- `DashboardAssetsByStatusDto`
- `DashboardAssetsByCategoryDto`
- `DashboardAssetsSummaryDto`
- `DashboardTicketsByStatusDto`
- `DashboardTicketsByPriorityDto`
- `DashboardTicketsSummaryDto`
- `DashboardMaintenanceByStatusDto`
- `DashboardMaintenanceByPriorityDto`
- `DashboardMaintenanceSummaryDto`
- `DashboardResponseDto`

Forma del contrato JSON resultante:

```ts
type DashboardScope = 'MSP' | 'CLIENT';

type DashboardOrganizationsSummary = {
  total: number;
  active: number;
  suspended: number;
};

type DashboardAssetsByStatus = {
  ACTIVE: number;
  IN_STOCK: number;
  IN_MAINTENANCE: number;
  RETIRED: number;
};

type DashboardAssetsByCategory = {
  WORKSTATION: number;
  LAPTOP: number;
  SERVER: number;
  NETWORK: number;
  PRINTER: number;
  PERIPHERAL: number;
  MOBILE: number;
  OTHER: number;
};

type DashboardAssetsSummary = {
  total: number;
  unassigned: number;
  byStatus: DashboardAssetsByStatus;
  byCategory: DashboardAssetsByCategory;
};

type DashboardTicketsByStatus = {
  OPEN: number;
  IN_PROGRESS: number;
  WAITING_CLIENT: number;
  RESOLVED: number;
  CLOSED: number;
};

type DashboardTicketsByPriority = {
  LOW: number;
  MEDIUM: number;
  HIGH: number;
  URGENT: number;
};

type DashboardTicketsSummary = {
  total: number;
  open: number;
  unassigned: number;
  byStatus: DashboardTicketsByStatus;
  byPriority: DashboardTicketsByPriority;
};

type DashboardMaintenanceByStatus = {
  SCHEDULED: number;
  IN_PROGRESS: number;
  COMPLETED: number;
  CANCELLED: number;
};

type DashboardMaintenanceByPriority = {
  LOW: number;
  MEDIUM: number;
  HIGH: number;
  URGENT: number;
};

type DashboardMaintenanceSummary = {
  total: number;
  overdue: number;
  upcoming7d: number;
  unassigned: number;
  byStatus: DashboardMaintenanceByStatus;
  byPriority: DashboardMaintenanceByPriority;
};

type DashboardResponse = {
  scope: DashboardScope;
  organizationId: string | null;
  generatedAt: string; // ISO 8601 UTC
  organizations: DashboardOrganizationsSummary | null;
  assets: DashboardAssetsSummary;
  tickets: DashboardTicketsSummary;
  maintenance: DashboardMaintenanceSummary;
};
```

Convenciones e invariantes matemáticas del contrato:
- Todos los contadores son enteros no negativos (`number`, `Number.isSafeInteger(value) && value >= 0`). Todas las claves de `byStatus`, `byCategory` y `byPriority` están siempre presentes, inicializadas en `0` cuando no existan registros coincidentes.
- Nunca se exponen `mspId`, `deletedAt`, listados de entidades ni identificadores de usuarios o activos individuales.
- `organizations` es una instancia de `DashboardOrganizationsSummaryDto` (`{ total, active, suspended }`) únicamente cuando `scope === 'MSP'` (sesión `MSP` sin `?organizationId`), y es `null` cuando `scope === 'CLIENT'` (sesión `MSP` filtrada por `?organizationId` o cualquier sesión `CLIENT`).
- `organizationId` en la respuesta es `null` cuando `scope === 'MSP'` y el UUID de la `CLIENT` evaluada cuando `scope === 'CLIENT'`.
- `generatedAt` contiene `now.toISOString()` correspondiente al instante UTC único capturado al inicio de la operación.
- **Invariantes matemáticas obligatorias del payload:**
  - Si `organizations !== null`: `organizations.total === organizations.active + organizations.suspended`.
  - `assets.total === assets.byStatus.ACTIVE + assets.byStatus.IN_STOCK + assets.byStatus.IN_MAINTENANCE + assets.byStatus.RETIRED`.
  - `assets.total === assets.byCategory.WORKSTATION + assets.byCategory.LAPTOP + assets.byCategory.SERVER + assets.byCategory.NETWORK + assets.byCategory.PRINTER + assets.byCategory.PERIPHERAL + assets.byCategory.MOBILE + assets.byCategory.OTHER`.
  - `tickets.total === tickets.byStatus.OPEN + tickets.byStatus.IN_PROGRESS + tickets.byStatus.WAITING_CLIENT + tickets.byStatus.RESOLVED + tickets.byStatus.CLOSED`.
  - `tickets.open === tickets.byPriority.LOW + tickets.byPriority.MEDIUM + tickets.byPriority.HIGH + tickets.byPriority.URGENT`.
  - `maintenance.total === maintenance.byStatus.SCHEDULED + maintenance.byStatus.IN_PROGRESS + maintenance.byStatus.COMPLETED + maintenance.byStatus.CANCELLED`.
  - `maintenance.byStatus.SCHEDULED + maintenance.byStatus.IN_PROGRESS === maintenance.byPriority.LOW + maintenance.byPriority.MEDIUM + maintenance.byPriority.HIGH + maintenance.byPriority.URGENT`.

### 4. Definición exacta de KPIs, filtros SQL y conversión segura

Sea `CLIENT_SCOPE` el conjunto de organizaciones elegibles dentro de la transacción `REPEATABLE READ READ ONLY` (`deleted_at IS NULL` en todas las tablas):
- Si `scope === 'MSP'`: `o.type = 'CLIENT' AND o.msp_id = :mspId AND o.deleted_at IS NULL`.
- Si `scope === 'CLIENT'`: `o.id = :organizationId AND o.type = 'CLIENT' AND o.msp_id = :mspId AND o.deleted_at IS NULL`.

Todas las consultas excluyen filas con `deleted_at IS NOT NULL`, devuelven exactamente 1 fila mediante `COUNT(*)` / `COUNT(*) FILTER (WHERE ...)` **sin cast `::int` en SQL** y se convierten en `dashboard-rules.ts` mediante `toNonNegativeInt(rawValue)` validando `Number.isSafeInteger(...)` y `>= 0` (rechazando valores negativos, decimales, strings no numéricos o fuera del rango entero seguro de JavaScript):

1. **Bloque `organizations`** (solo ejecutado cuando `scope === 'MSP'`; `null` cuando `scope === 'CLIENT'`):
   - Sobre `organizations o` con `o.msp_id = :mspId AND o.type = 'CLIENT' AND o.deleted_at IS NULL`:
   - `total`: `COUNT(*)`.
   - `active`: `COUNT(*) FILTER (WHERE o.status = 'ACTIVE')`.
   - `suspended`: `COUNT(*) FILTER (WHERE o.status = 'SUSPENDED')`.

2. **Bloque `assets`** (sobre `assets a INNER JOIN organizations o ON o.id = a.organization_id` con `a.deleted_at IS NULL` y `CLIENT_SCOPE` sobre `o`; además, cuando `scope === 'CLIENT'`, agrega explícitamente `AND a.organization_id = :organizationId` como defensa en profundidad y uso de `idx_assets_organization_id` / `idx_assets_organization_id_status`):
   - `total`: `COUNT(*)`.
   - `unassigned`: `COUNT(*) FILTER (WHERE a.assigned_user_id IS NULL AND a.status <> 'RETIRED')`. Significa exclusivamente **activos no retirados sin usuario asignado** (incluye activos con `assigned_user_id IS NULL` en estado `ACTIVE`, `IN_STOCK` o `IN_MAINTENANCE`, excluyendo únicamente `RETIRED`).
   - `byStatus`: conteo por cada valor de `AssetStatus` (`ACTIVE`, `IN_STOCK`, `IN_MAINTENANCE`, `RETIRED`).
   - `byCategory`: conteo por cada valor de `AssetCategory` (`WORKSTATION`, `LAPTOP`, `SERVER`, `NETWORK`, `PRINTER`, `PERIPHERAL`, `MOBILE`, `OTHER`).

3. **Bloque `tickets`** (sobre `tickets t INNER JOIN organizations o ON o.id = t.organization_id` con `t.deleted_at IS NULL`, `t.msp_id = :mspId` explícito para defensa en profundidad y uso de `idx_tickets_msp_id_status`, `CLIENT_SCOPE` sobre `o`, cuando `scope === 'CLIENT'` agrega explícitamente `AND t.organization_id = :organizationId` para aprovechar `idx_tickets_organization_id_status`, y cuando `actorRole === Role.CLIENT_USER` agrega obligatoriamente `AND t.requester_id = :actorUserId` aprovechando `idx_tickets_requester_id`):
   - Estados operativos abiertos: `OPEN_STATUSES = ('OPEN', 'IN_PROGRESS', 'WAITING_CLIENT')`.
   - `total`: `COUNT(*)` (incluye los 5 estados `OPEN`, `IN_PROGRESS`, `WAITING_CLIENT`, `RESOLVED`, `CLOSED` dentro del ámbito visible del actor).
   - `open`: `COUNT(*) FILTER (WHERE t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING_CLIENT'))`.
   - `unassigned`: `COUNT(*) FILTER (WHERE t.assigned_to_id IS NULL AND t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING_CLIENT'))`.
   - `byStatus`: conteo por cada valor de `TicketStatus` (`OPEN`, `IN_PROGRESS`, `WAITING_CLIENT`, `RESOLVED`, `CLOSED`) sobre los tickets visibles del ámbito.
   - `byPriority`: conteo por cada valor de `TicketPriority` (`LOW`, `MEDIUM`, `HIGH`, `URGENT`) evaluado **exclusivamente sobre los tickets abiertos operativos** (`t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING_CLIENT')`). De este modo `SUM(byPriority) === tickets.open`.

4. **Bloque `maintenance`** (sobre `maintenance_tasks m INNER JOIN organizations o ON o.id = m.organization_id` con `m.deleted_at IS NULL`, `m.msp_id = :mspId` explícito para defensa en profundidad y uso de `idx_maintenance_tasks_msp_id_status`, `CLIENT_SCOPE` sobre `o`, cuando `scope === 'CLIENT'` agrega explícitamente `AND m.organization_id = :organizationId` para aprovechar `idx_maintenance_tasks_organization_id_status` / `idx_maintenance_tasks_organization_id_scheduled_at`, utilizando el `now` único UTC y `upcomingEnd = now + 7 días` exactos (`now.getTime() + 7 * 24 * 60 * 60 * 1000`)):
   - Estados activos de mantenimiento: `ACTIVE_MAINTENANCE_STATUSES = ('SCHEDULED', 'IN_PROGRESS')`.
   - `total`: `COUNT(*)`.
   - `overdue`: `COUNT(*) FILTER (WHERE m.status IN ('SCHEDULED', 'IN_PROGRESS') AND m.scheduled_at < :now)` *(estrictamente `< now`, idéntico a `isOverdue` en SPEC 08)*.
   - `upcoming7d`: `COUNT(*) FILTER (WHERE m.status = 'SCHEDULED' AND m.scheduled_at >= :now AND m.scheduled_at <= :upcomingEnd)` *(disjunto respecto de `overdue`; incluye el borde `>= now` hasta `<= now + 7d`)*.
   - `unassigned`: `COUNT(*) FILTER (WHERE m.assigned_to_id IS NULL AND m.status IN ('SCHEDULED', 'IN_PROGRESS'))`.
   - `byStatus`: conteo por cada valor de `MaintenanceStatus` (`SCHEDULED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`).
   - `byPriority`: conteo por cada valor de `MaintenancePriority` (`LOW`, `MEDIUM`, `HIGH`, `URGENT`) evaluado **exclusivamente sobre tareas no terminales** (`m.status IN ('SCHEDULED', 'IN_PROGRESS')`). De este modo `SUM(byPriority) === byStatus.SCHEDULED + byStatus.IN_PROGRESS`.

## Contrato y reglas de negocio

### 1. Matriz de autorización y resolución de ámbito (`GET /api/dashboard`)

El endpoint `GET /api/dashboard` exige JWT válido (`JwtAuthGuard`, `TenantContextGuard`, `RolesGuard`).

- **`PLATFORM_ADMIN`:** acceso denegado (`403 Forbidden`, sin auditoría cross-tenant), validado síncronamente antes de abrir transacción.
- **Roles autorizados en el controlador (`@Roles`):** `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER`.
- **Validaciones previas fuera de transacción (síncronas/inmediatas):**
  - Rechazar `PLATFORM_ADMIN` o contextos sin `(orgId, mspId, role)` válidos con `403 Forbidden`.
  - Si es sesión `CLIENT` (`auth.orgId !== auth.mspId`) y `query.organizationId` está presente y difiere de `auth.orgId` (incluyendo si intenta enviar el UUID de su MSP dueña, otra `CLIENT` del mismo MSP o cualquier UUID ajeno): registrar `auth.cross_tenant_denied` (`entityType: 'Organization'`, `entityId: query.organizationId`, `metadata: { attemptedOrganizationId: query.organizationId, method: 'GET' }`) **fuera de la transacción `READ ONLY`** y responder `404 Not Found`.
- **Sesión `MSP` (`auth.orgId === auth.mspId`, roles `MSP_ADMIN` | `MSP_TECHNICIAN`):**
  - Si `query.organizationId` está **ausente**:
    - Resuelve `scope = 'MSP'`, `organizationId = null`, `mspId = auth.mspId`.
    - Agrega todas las `CLIENT` no eliminadas pertenecientes a `auth.mspId` (incluidas `SUSPENDED`). Si la MSP aún no tiene clientes, devuelve ceros en todos los contadores sin error.
  - Si `query.organizationId` está **presente**:
    - La búsqueda de `Organization` por `id = query.organizationId` (`withDeleted: false`) se ejecuta **dentro** de la misma transacción `REPEATABLE READ` con `SET TRANSACTION READ ONLY` usando el mismo `EntityManager`, de forma que la existencia/pertenencia de la `CLIENT` y todas las agregaciones compartan exactamente el mismo snapshot MVCC.
    - Si en ese snapshot `Organization` no existe o tiene `deleted_at IS NOT NULL`: la transacción `READ ONLY` finaliza sin escrituras y el servicio responde `404 Not Found` (`"Organización no encontrada"`) sin registrar `auth.cross_tenant_denied`.
    - Si en ese snapshot `Organization` existe (`deleted_at IS NULL`) pero `org.type !== OrganizationType.CLIENT` (por ejemplo el UUID de su propia MSP o de otra MSP) o `org.mspId !== auth.mspId` (CLIENT de otra MSP): la transacción `READ ONLY` finaliza sin escrituras, **después** de salir de ella el servicio registra `auth.cross_tenant_denied` (`entityType: 'Organization'`, `entityId: query.organizationId`, `metadata: { attemptedOrganizationId: query.organizationId, method: 'GET' }`) **fuera de transacción**, y responde `404 Not Found`.
    - Si pertenece a `auth.mspId` (sea `ACTIVE` o `SUSPENDED`): resuelve `scope = 'CLIENT'`, `organizationId = org.id`, `mspId = auth.mspId`, `organizations = null` y ejecuta secuencialmente en el mismo snapshot las agregaciones de `assets`, `tickets` y `maintenance_tasks`.
- **Sesión `CLIENT` (`auth.orgId !== auth.mspId`, roles `MSP_ADMIN` | `MSP_TECHNICIAN` | `CLIENT_ADMIN` | `CLIENT_USER`):**
  - Una sesión `CLIENT` **nunca** puede ampliar su ámbito al de la MSP aunque `auth.mspId` tenga valor en el contexto.
  - Cuando `query.organizationId` se omite o coincide con `auth.orgId`: resuelve `scope = 'CLIENT'`, `organizationId = auth.orgId`, `mspId = auth.mspId`, `organizations = null`.
  - Si `auth.role === Role.CLIENT_USER`: restringe el filtro de `tickets` a `t.requester_id = auth.userId` (además de `t.msp_id = auth.mspId` y `t.organization_id = auth.orgId`). `CLIENT_ADMIN`, `MSP_ADMIN` y `MSP_TECHNICIAN` ven los tickets completos de la `CLIENT`.

### 2. Consistencia temporal, snapshot de lectura y rendimiento

- **Único `now` UTC por request:** al inicio de `DashboardService.getSummary`, se instancia `const now = new Date()` y `const upcomingEnd = computeUpcomingWindowEnd(now)` (`now + 7 días` en UTC). Tanto `maintenance.overdue` como `maintenance.upcoming7d` y `generatedAt` utilizan exactamente esa pareja `(now, upcomingEnd)`, garantizando consistencia matemática entre `generatedAt` y los contadores temporales.
- **Transacción `READ ONLY` con aislamiento `REPEATABLE READ` y ejecución secuencial:**
  - Tras superar las validaciones síncronas/inmediatas previas, `DashboardService.getSummary` abre `dataSource.transaction('REPEATABLE READ', async (manager) => { ... })` y ejecuta como **primera sentencia** `await manager.query('SET TRANSACTION READ ONLY')`.
  - Todas las operaciones posteriores dentro de ese callback sobre `manager` (la búsqueda de `Organization` cuando es sesión `MSP` con `?organizationId` y las consultas agregadas sobre `organizations`, `assets`, `tickets` y `maintenance_tasks`) se ejecutan **secuencialmente con `await`**, nunca mediante `Promise.all` sobre el mismo `EntityManager`/`QueryRunner`, evitando contención o errores de estado en el driver `pg`/TypeORM.
  - Garantiza que validación de ámbito y agregaciones lean exactamente el mismo snapshot MVCC de PostgreSQL sin advisory locks (`pg_advisory_xact_lock`), sin bloqueos sobre escrituras concurrentes y sin operaciones de escritura dentro de la transacción.
  - Si alguna consulta o la conversión de contadores falla, el error se propaga y nunca se devuelve un dashboard parcial.
- **Eficiencia SQL:**
  - Máximo 4 consultas agregadas ligeras en vista `MSP` (`organizations`, `assets`, `tickets`, `maintenance_tasks`) y 3 agregadas (más 1 lookup de `Organization` cuando la sesión `MSP` filtra por `?organizationId`) en vista `CLIENT`; cada consulta agregada devuelve exactamente **1 fila** mediante `COUNT(*)` / `COUNT(*) FILTER (WHERE ...)` sin `SELECT *`, sin relaciones hidratadas y sin `getMany()`.
  - Aprovecha los índices existentes (`idx_organizations_msp_id`, `idx_organizations_type_status`, `idx_assets_organization_id`, `idx_assets_organization_id_status`, `idx_tickets_msp_id_status`, `idx_tickets_organization_id_status`, `idx_tickets_requester_id`, `idx_maintenance_tasks_msp_id_status`, `idx_maintenance_tasks_organization_id_status`, `idx_maintenance_tasks_organization_id_scheduled_at`).

### 3. Auditoría

- El acceso normal a `GET /api/dashboard` es de solo lectura y **no** genera eventos en `AuditLog`.
- Únicamente los intentos de consultar un `organizationId` fuera del ámbito autorizado registran `auth.cross_tenant_denied` mediante `AuditService.record` **fuera de la transacción `READ ONLY`** (antes de abrirla en sesión `CLIENT`, o después de cerrarla sin escrituras en sesión `MSP`), siguiendo el mismo patrón y manejo defensivo de errores de `InventoryScopeService`, `TicketsScopeService` y `MaintenanceScopeService`.

## Plan de implementación

> **Nota de política del repositorio:** No se crean archivos `*.controller.spec.ts` ni `*.dto.spec.ts`. Las pruebas unitarias cubren únicamente reglas/mapeo puro, resolución de ámbito y garantías transaccionales del servicio; la cobertura HTTP, SQL, aislamiento multi-tenant e invariantes se consolida en pruebas E2E contra `nexoit_test`.

1. **Esqueleto del módulo `dashboard`, constantes y reglas puras:** Crear `backend/src/modules/dashboard/dashboard.constants.ts` (ventana `UPCOMING_WINDOW_DAYS = 7`, mensajes de error coherentes con SPECs 06–08) y `backend/src/modules/dashboard/dashboard-rules.ts` (tipos de filas agregadas crudas, `computeUpcomingWindowEnd` en UTC, conversión estricta `toNonNegativeInt` sin `::int` validando `Number.isSafeInteger()` y `>= 0`, y mappers puros hacia `DashboardOrganizationsSummaryDto`, `DashboardAssetsSummaryDto`, `DashboardTicketsSummaryDto` y `DashboardMaintenanceSummaryDto` con todos los enums en `0` por defecto); crear `backend/src/modules/dashboard/dashboard.module.ts` importando `TypeOrmModule.forFeature([Organization, Asset, Ticket, MaintenanceTask])` y `AuditModule`, y registrar `DashboardModule` en `backend/src/app.module.ts`.
2. **DTOs de consulta y respuesta:** Crear `backend/src/modules/dashboard/dto/get-dashboard-query.dto.ts` (validación UUID v4 opcional de `organizationId`) y `backend/src/modules/dashboard/dto/dashboard-response.dto.ts` implementando **clases DTO concretas** con `@ApiProperty` / `@ApiPropertyOptional` para la raíz y todos los objetos anidados, garantizando generación completa del esquema OpenAPI/Swagger sin `any`.
3. **Resolución de ámbito (`DashboardScopeService`):** Crear `backend/src/modules/dashboard/dashboard-scope.service.ts` separando:
   - Validación previa síncrona/inmediata fuera de transacción (`PLATFORM_ADMIN` → `403`, falta de contexto → `403`, sesión `CLIENT` con `query.organizationId !== auth.orgId` → `recordCrossTenantDenied` + `404`, restricción `CLIENT_USER` con `requesterUserId = auth.userId`).
   - Validación en snapshot dentro de transacción (`resolveMspOrganizationInTransaction(auth, requestedOrgId, manager)`) que consulta `Organization` mediante el `EntityManager` transaccional y retorna un resultado discriminado (`resolved` | `not_found` | `cross_tenant_denied`) sin escribir ni auditar dentro de la transacción `READ ONLY`.
   - Helper `recordCrossTenantDenied` invocado siempre fuera de la transacción `READ ONLY`.
4. **Servicio de agregación (`DashboardService`):** Crear `backend/src/modules/dashboard/dashboard.service.ts` inyectando `DataSource` y `DashboardScopeService`; ejecutar primero la validación previa fuera de transacción; capturar un único `now` UTC y `upcomingEnd`; abrir `dataSource.transaction('REPEATABLE READ', async (manager) => { ... })` ejecutando `await manager.query('SET TRANSACTION READ ONLY')` como primera sentencia y ejecutando **secuencialmente con `await`** (sin `Promise.all`) la validación opcional de `Organization` (cuando es sesión `MSP` con `?organizationId`) y las consultas agregadas SQL (`COUNT(*)`, `COUNT(*) FILTER (WHERE ...)`, `deleted_at IS NULL`, `INNER JOIN organizations`, `msp_id` y `organization_id` explícitos cuando aplique, sin `::int`); al salir de la transacción `READ ONLY`, si el resultado fue `cross_tenant_denied`, registrar `auth.cross_tenant_denied` fuera de transacción y lanzar `404` (o `404` sin auditoría si `not_found`); y normalizar/ensamblar `DashboardResponseDto` con `dashboard-rules.ts`.
5. **Controlador `/api/dashboard`:** Crear `backend/src/modules/dashboard/dashboard.controller.ts` exponiendo `GET /api/dashboard` con `@Roles(Role.MSP_ADMIN, Role.MSP_TECHNICIAN, Role.CLIENT_ADMIN, Role.CLIENT_USER)`, `@CurrentAuth()`, `@Query()`, `@Req()` y documentación Swagger completa (`200`, `400`, `401`, `403`, `404`, `429`, `503`), sin acceso a `DataSource`, `EntityManager` ni repositorios.
6. **Pruebas unitarias críticas y E2E consolidadas:**
   - Unitarias críticas:
     - `backend/src/modules/dashboard/dashboard-rules.spec.ts`: cálculo exacto de `upcomingEnd` (`now + 7 días` UTC), conversión `toNonNegativeInt` (strings válidos `'0'`/`'42'`, enteros válidos, rechazo de negativos `'-1'`/`-1`, decimales `'1.5'`, no numéricos `'abc'`/`''` y valores fuera de `Number.isSafeInteger()`), y mapeo completo de `byStatus`, `byCategory` y `byPriority` garantizando claves en `0` ante resultados vacíos.
     - `backend/src/modules/dashboard/dashboard-scope.spec.ts`: denegación `403` de `PLATFORM_ADMIN`, sesión `MSP` agregada vs `?organizationId` validada en transacción, inclusión de `CLIENT` `SUSPENDED` en sesión `MSP`, bloqueo de ampliación de ámbito desde sesión `CLIENT` usando `mspId`, filtro obligatorio de `requesterUserId` para `CLIENT_USER`, y distinción `404` con vs sin `auth.cross_tenant_denied`.
     - `backend/src/modules/dashboard/dashboard.service.spec.ts`: verificación de que `DashboardService.getSummary` abre `dataSource.transaction('REPEATABLE READ', ...)`, ejecuta `SET TRANSACTION READ ONLY` como primera sentencia, corre todas las consultas secuencialmente con `await` sobre el mismo `EntityManager` (nunca concurrentemente), registra `auth.cross_tenant_denied` únicamente **después** de que la transacción `READ ONLY` haya finalizado cuando la `Organization` existe fuera de ámbito, y propaga el error sin devolver un dashboard parcial ante fallo de consulta o de normalización.
   - E2E funcional y de aislamiento: crear `backend/test/dashboard.e2e-spec.ts` cubriendo:
     - `401` sin token y `403` para `PLATFORM_ADMIN`.
     - Escenario `MSP` sin clientes (todos los contadores en `0`, `organizations: { total: 0, active: 0, suspended: 0 }`).
     - Escenario `MSP` multi-cliente con datos reales en `assets`, `tickets` y `maintenance_tasks`: verificación exacta de agregados globales (`scope: 'MSP'`, `organizationId: null`, `organizations` incluyendo `ACTIVE` y `SUSPENDED`), exclusión de registros con `deletedAt !== null` (organizaciones, activos, tickets y tareas eliminadas lógicamente no suman), verificación de `assets.unassigned` excluyendo únicamente `RETIRED` (incluyendo `ACTIVE`, `IN_STOCK` e `IN_MAINTENANCE` sin usuario), `tickets.open`/`unassigned`/`byPriority` solo sobre `OPEN`/`IN_PROGRESS`/`WAITING_CLIENT`, `maintenance.overdue`/`upcoming7d`/`unassigned`/`byPriority` con frontera exacta alrededor de `now` y `now + 7d`, y comprobación explícita de todas las **invariantes matemáticas** del contrato en cada respuesta.
     - Filtro `?organizationId` en sesión `MSP` sobre `CLIENT` `ACTIVE` y `CLIENT` `SUSPENDED` (`scope: 'CLIENT'`, `organizations: null`), más `?organizationId` inválido (`400`), inexistente o eliminado (`404` sin `auth.cross_tenant_denied`), UUID de otra MSP o de su propia MSP (`404` + `auth.cross_tenant_denied`).
     - Sesión `CLIENT` para `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER`: verificación de que `scope` es `'CLIENT'`, no incluye métricas de otras `CLIENT` del mismo MSP, rechaza `?organizationId` distinto de `auth.orgId` (incluyendo el `mspId` propio o una `CLIENT` hermana) con `404` + `auth.cross_tenant_denied`, verifica que `CLIENT_USER` solo contabiliza en `tickets` aquellos con `requesterId === auth.userId` (excluyendo tickets de otros usuarios y `requesterId = null`) mientras ve el total de `assets` y `maintenance` de su `CLIENT`, y verifica las invariantes matemáticas también en respuestas `CLIENT`.
     - Verificación de ausencia de `*.controller.spec.ts` y `*.dto.spec.ts` en `backend/src/modules/dashboard/`.
7. **Documentación final:** Actualizar `README.md` documentando `GET /api/dashboard`, sus parámetros, contrato de respuesta, invariantes, matriz de permisos y reglas de ámbito.

## Criterios de aceptación

- [x] Existe el módulo `backend/src/modules/dashboard/` registrado en `AppModule` con el endpoint de solo lectura `GET /api/dashboard`, sin nuevas entidades, tablas ni migraciones SQL.
- [x] `GET /api/dashboard` calcula todos los KPIs mediante agregaciones SQL (`COUNT(*)`, `COUNT(*) FILTER (WHERE ...)`) sin `::int` y sin cargar colecciones de entidades en memoria; las consultas (incluida la búsqueda opcional de `Organization` en sesión `MSP`) se ejecutan secuencialmente con `await` sobre el mismo `EntityManager` dentro de una transacción `REPEATABLE READ` con `SET TRANSACTION READ ONLY` como primera sentencia, sin advisory locks ni escrituras.
- [x] `dashboard-rules.ts` valida y convierte todos los contadores con `Number.isSafeInteger()` (`>= 0`), y `dashboard-response.dto.ts` define clases DTO concretas con `@ApiProperty` para la raíz y todos los objetos anidados.
- [x] Todos los registros con `deleted_at IS NOT NULL` en `organizations`, `assets`, `tickets` y `maintenance_tasks` quedan excluidos de los conteos, y las tablas hijas incluyen los filtros explícitos `msp_id` y `organization_id` correspondientes además del `INNER JOIN organizations`.
- [x] `PLATFORM_ADMIN` recibe `403 Forbidden`; `MSP_ADMIN` y `MSP_TECHNICIAN` en sesión `MSP` obtienen `scope: 'MSP'` y `organizations: { total, active, suspended }` (incluyendo `CLIENT` `SUSPENDED`) o `scope: 'CLIENT'` y `organizations: null` al filtrar por `?organizationId`.
- [x] En sesión `CLIENT`, ningún rol (`MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER`) puede ampliar su ámbito mediante `mspId`; cualquier `?organizationId` distinto de `auth.orgId` responde `404 Not Found` y registra `auth.cross_tenant_denied` fuera de la transacción `READ ONLY`.
- [x] En sesión `MSP`, consultar `?organizationId` perteneciente a otra MSP o a una organización de tipo `MSP` responde `404 Not Found` y registra `auth.cross_tenant_denied` únicamente tras finalizar la transacción `READ ONLY`; si el UUID no existe o corresponde a una organización eliminada lógicamente, responde `404` sin registrar `auth.cross_tenant_denied`.
- [x] `CLIENT_USER` obtiene `assets` y `maintenance` de su `CLIENT`, pero sus KPIs de `tickets` (`total`, `open`, `unassigned`, `byStatus`, `byPriority`) contabilizan exclusivamente tickets donde `requesterId === auth.userId`.
- [x] `assets.unassigned` contabiliza activos no retirados (`status <> 'RETIRED'`, es decir `ACTIVE`, `IN_STOCK` o `IN_MAINTENANCE`) con `assignedUserId IS NULL`; `tickets.open`, `tickets.unassigned` y `tickets.byPriority` operan sobre `status IN ('OPEN', 'IN_PROGRESS', 'WAITING_CLIENT')`; `maintenance.overdue`, `maintenance.upcoming7d`, `maintenance.unassigned` y `maintenance.byPriority` se evalúan contra el mismo `now` UTC reflejado en `generatedAt`; todas las invariantes matemáticas del contrato se cumplen en E2E.
- [x] `DashboardController` no inyecta ni utiliza `DataSource`, `EntityManager` ni repositorios TypeORM directamente.
- [x] Existen `dashboard-rules.spec.ts`, `dashboard-scope.spec.ts` y `dashboard.service.spec.ts`, y no existen archivos `*.controller.spec.ts` ni `*.dto.spec.ts` en `backend/src/modules/dashboard/`.
- [x] `npx tsc --noEmit`, `npm run lint`, `npm test` y `npm run test:e2e` (incluyendo `backend/test/dashboard.e2e-spec.ts`) pasan sin errores contra `nexoit_test`, y `README.md` queda actualizado.

## Decisiones tomadas y descartadas

- **Sí:** Endpoint único `GET /api/dashboard` con query opcional `?organizationId`. Reduce round-trips desde el frontend y garantiza consistencia temporal (`generatedAt`) y transaccional entre los cuatro dominios en una sola lectura.
- **No:** Múltiples endpoints separados (`/summary`, `/tickets`, `/assets`, `/maintenance`) o endpoints distintos `/msp` y `/client`. Duplicaría resolución de ámbito y permitiría lecturas con timestamps y snapshots distintos.
- **Sí:** Incluir `CLIENT` `SUSPENDED` en las lecturas agregadas y filtradas desde sesión `MSP`, alineado con `GET` de SPECs 06–08. Mantiene coherencia numérica exacta entre el dashboard y los listados operativos de inventario, tickets y mantenimiento.
- **No:** Excluir `CLIENT` `SUSPENDED` del dashboard MSP o devolver `409 Conflict` en lectura `GET`, dado que rompería la paridad con SPECs 06–08.
- **Sí:** Permitir `GET /api/dashboard` a `CLIENT_USER` acotando las métricas de `tickets` a `requesterId = auth.userId`. Respeta la regla de privacidad de SPEC 07 sin privar al usuario final de un resumen operativo de su cuenta y activos.
- **No:** Exponer conteos globales de tickets de toda la empresa a `CLIENT_USER` o bloquearle el dashboard con `403`.
- **Sí:** `organizations: { total, active, suspended }` solo cuando `scope === 'MSP'` y `null` cuando la vista está acotada a una única `CLIENT`. Evita métricas triviales (`total: 1`) en vista de cliente y señala explícitamente cuándo la respuesta representa un agregado multi-cliente.
- **No:** Devolver listas Top-N de entidades o resúmenes por cada `CLIENT`. Se difiere a futuras specs para mantener el alcance MVP ("KPIs básicos sin reportes avanzados") y evitar payloads pesados.
- **Sí:** Validar `?organizationId` (sesión `MSP`) y ejecutar secuencialmente las agregaciones de fila única (`COUNT(*) FILTER (WHERE ...)`) dentro de una transacción `REPEATABLE READ` con `SET TRANSACTION READ ONLY`, dejando `auth.cross_tenant_denied` fuera de la transacción y normalizando `bigint` con `Number.isSafeInteger()`. Garantiza snapshot único entre validación y métricas sin locks, sin riesgo de `Promise.all` sobre el mismo `EntityManager` y sin truncamientos silenciosos.
- **No:** Consultas en `READ COMMITTED`, `Promise.all` sobre el mismo `EntityManager`, cast `::int` en SQL, carga de entidades en memoria o advisory locks para lecturas.

## Riesgos identificados

| Riesgo | Mitigación |
| --- | --- |
| Ampliación accidental de ámbito en sesión `CLIENT` usando el claim `mspId` | `DashboardScopeService` distingue explícitamente `isMspSession = auth.orgId === auth.mspId` y acota toda sesión `CLIENT` a `auth.orgId`, rechazando cualquier `organizationId` distinto con `404` + `auth.cross_tenant_denied`. |
| Fuga de métricas de tickets ajenos hacia `CLIENT_USER` | Filtro obligatorio `t.requester_id = :actorUserId` en la consulta SQL de `tickets` cuando `actorRole === Role.CLIENT_USER`, validado en pruebas unitarias y E2E. |
| Desfase de snapshot entre la validación de `?organizationId` y las agregaciones o intento de auditar dentro de `READ ONLY` | En sesión `MSP` con `?organizationId`, `Organization` se valida dentro de la misma transacción `REPEATABLE READ READ ONLY`; si resulta cross-tenant, la transacción finaliza sin escribir y `AuditService.record` se ejecuta después, fuera de transacción. |
| Error de concurrencia en `pg`/TypeORM por consultas paralelas sobre un único `QueryRunner` | Todas las consultas dentro de `dataSource.transaction('REPEATABLE READ', ...)` se ejecutan secuencialmente con `await`, verificado explícitamente en `dashboard.service.spec.ts`. |
| Inconsistencia entre `overdue` y `upcoming7d` en cambio de milisegundo | Captura de un único `now` UTC al inicio de `getSummary` y cálculo de `upcomingEnd = now + 7 días` compartidos entre consultas y `generatedAt`. |
| Inclusión accidental de datos de organizaciones eliminadas o desbordamiento/string en `bigint` de `COUNT(*)` | `INNER JOIN organizations o` exigiendo `o.deleted_at IS NULL` junto a `deleted_at IS NULL` y filtros `msp_id`/`organization_id` en tablas hijas, más conversión estricta `toNonNegativeInt` con `Number.isSafeInteger()` en `dashboard-rules.ts`. |
| Degradación de rendimiento al crecer el volumen de registros | Uso exclusivo de agregaciones SQL en una sola pasada por tabla (`COUNT(*) FILTER (WHERE ...)`), aprovechando los índices existentes sin hidratación de entidades ni joins hacia `users`. |

## Lo que **no** está en esta spec

- Nuevas entidades, tablas, columnas, vistas materializadas, índices o migraciones SQL.
- Listados Top-N, desgloses por cada empresa cliente, series temporales o exportación de reportes.
- Filtros por fecha, técnico, prioridad o categoría en `/api/dashboard`.
- Consulta o métricas sobre `AuditLog` (Spec 10), caché distribuida, SLAs o jobs en background.
- Implementación en `frontend/`.
