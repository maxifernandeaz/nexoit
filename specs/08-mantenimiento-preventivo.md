# SPEC 08 — Mantenimiento preventivo por empresa cliente

> **Estado:** Implemented
> **Depende de:** SPEC 01, SPEC 02, SPEC 03, SPEC 04, SPEC 05, SPEC 06
> **Fecha:** 2026-11-29
> **Objetivo:** Implementar en el backend el módulo de mantenimiento preventivo (`/api/maintenance`), la entidad `MaintenanceTask` con su migración SQL versionada, numeración secuencial y recurrencia por MSP, y la integración transaccional con activos, usuarios y organizaciones.

## Historial de cambios

- **v1 (2026-11-29):** Versión inicial.
- **v2 (2026-11-29):** Agrega `cancellationReason` separado de `completionNotes` con `CHECK` SQL de coherencia, índice único parcial `uq_maintenance_tasks_previous_task_id` y `CHECK` `maintenance_tasks_previous_task_distinct_check`, reglas explícitas de edición de `scheduledAt` (solo cuando el estado resultante es `SCHEDULED`), cálculo UTC determinístico con clamping mensual y `now` único por request para `overdue`/`isOverdue`, `DELETE` permitido en cualquier estado para `MSP_ADMIN`, corrección del contrato `organizationId` en sesión `CLIENT` de `MSP_*`, `no-op` en `PATCH`, rechazo `400` de `null` en campos no anulables, transformación booleana estricta en `unassigned`/`overdue`, `UsersService` independiente de `actorRole` y separación de pruebas E2E en `database-constraints.e2e-spec.ts`, `maintenance.e2e-spec.ts` y `maintenance-concurrency.e2e-spec.ts`.

## Por qué existe esta spec

La Spec 01 delimitó el módulo `maintenance` como "tareas preventivas programadas por empresa cliente" y fijó la matriz de permisos de los cinco roles (`MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER` y `PLATFORM_ADMIN`). Las Specs 04, 05 y 06 implementaron organizaciones, memberships, usuarios e inventario físico (`/api/assets`), dejando explícitamente diferida a esta spec la gestión del mantenimiento preventivo y sus precondiciones de baja.

Sin esta spec no existe soporte para programar tareas preventivas por empresa cliente, asignarlas a técnicos de la MSP, vincularlas opcionalmente a un activo del inventario, controlar su ejecución o recurrencia ni alimentar los futuros KPIs de intervenciones del dashboard operativo (Spec 09). Esta spec materializa la entidad `MaintenanceTask`, su migración SQL pura, los endpoints `/api/maintenance` y las extensiones transaccionales en `UsersService` y `OrganizationsService`.

## Alcance

**Incluido:**

- Entidad `MaintenanceTask` (`maintenance_tasks`), enums nativos de PostgreSQL `MaintenanceStatus` (`maintenance_status`), `MaintenancePriority` (`maintenance_priority`) y `MaintenanceFrequency` (`maintenance_frequency`), relaciones inversas en `Organization`, `User` y `Asset`, y nueva migración SQL versionada (`CreateMaintenanceTasks`) registrada en `DatabaseModule` y `data-source.ts`.
- Restricciones e índices SQL versionados: FKs con `ON DELETE RESTRICT`, `CHECK` `maintenance_tasks_task_number_check`, `maintenance_tasks_msp_org_distinct_check`, `maintenance_tasks_completed_at_status_check`, `maintenance_tasks_cancelled_at_status_check`, `maintenance_tasks_completion_notes_status_check`, `maintenance_tasks_cancellation_reason_status_check`, `maintenance_tasks_previous_task_distinct_check`, índices únicos `uq_maintenance_tasks_msp_id_task_number`, `uq_maintenance_tasks_msp_id_code`, índice único parcial `uq_maintenance_tasks_previous_task_id` e índices de consulta.
- Módulo `maintenance` en `backend/src/modules/maintenance/` registrado en `AppModule` con cinco endpoints bajo `/api/maintenance`:
  - `POST /api/maintenance`
  - `GET /api/maintenance`
  - `GET /api/maintenance/:id`
  - `PATCH /api/maintenance/:id`
  - `DELETE /api/maintenance/:id`
- Numeración secuencial independiente por MSP (`taskNumber` incremental desde `1` y `code` con formato `MNT-0001`, sin reutilización tras baja lógica), serializada bajo lock `org:${mspId}`.
- Recurrencia automática en UTC: campo `frequency` (`NONE`, `WEEKLY`, `MONTHLY`, `QUARTERLY`, `YEARLY`); al transicionar una tarea recurrente (`frequency !== NONE`) a `COMPLETED`, se crea automáticamente en la misma transacción la siguiente instancia `SCHEDULED` conservando `mspId`, `organizationId`, `title`, `description`, `priority`, `frequency`, `assetId` (si el activo sigue no eliminado; si no, `null`) y `assignedToId` (si el técnico sigue activo en la MSP; si no, `null`), con `previousTaskId`, nuevo `taskNumber`/`code` y `scheduledAt` desplazado en UTC con clamping al último día del mes destino. `PATCH` devuelve siempre `MaintenanceTaskResponse` de la tarea actualizada.
- Detección de vencimiento (`isOverdue` calculado en respuesta y filtro `?overdue=true|false` en `GET /api/maintenance` sin estado persistido ni cron job): una tarea está vencida cuando `status IN ('SCHEDULED', 'IN_PROGRESS')` y `scheduledAt < now`, evaluados con el mismo `now` dentro de la request.
- Aislamiento multi-tenant y autorización por rol:
  - `PLATFORM_ADMIN`: `403` en todo `/api/maintenance`.
  - `MSP_ADMIN` y `MSP_TECHNICIAN` en sesión `MSP`: listado agregado de todas las `CLIENT` de su MSP (filtrable por `organizationId`), lectura permitida en `CLIENT` `SUSPENDED`, mutaciones `409 Conflict` en `SUSPENDED`.
  - `MSP_ADMIN` y `MSP_TECHNICIAN` en sesión `CLIENT`: operación acotada a `auth.orgId`.
  - `MSP_TECHNICIAN`: opera todas las tareas de las `CLIENT` de su MSP igual que `MSP_ADMIN`, salvo `DELETE /api/maintenance/:id`.
  - `MSP_ADMIN` único autorizado para `DELETE /api/maintenance/:id` (`403` para `MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER`), permitido en cualquier estado (incluidos `COMPLETED` y `CANCELLED`).
  - `CLIENT_ADMIN` y `CLIENT_USER`: solo lectura (`GET /api/maintenance`, `GET /api/maintenance/:id`) sobre las tareas de su `CLIENT`; `403` en toda mutación (`POST`, `PATCH`, `DELETE`).
- Ciclo de vida de 4 estados (`SCHEDULED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`), siendo `COMPLETED` y `CANCELLED` estrictamente terminales (`409 Conflict` en cualquier `PATCH` posterior), notas separadas (`completionNotes` y `cancellationReason`) y edición de `scheduledAt` habilitada únicamente cuando el estado resultante del `PATCH` es `SCHEDULED`.
- Vinculación opcional de 0 o 1 activo (`assetId`) perteneciente a la misma `CLIENT` con `deletedAt IS NULL`; `DELETE /api/assets/:id` sigue permitido conservando el vínculo histórico en `MaintenanceTask`.
- Extensión en `UsersService` (baja de usuario en `DELETE /api/users/:id` y desactivación de `Membership` en `MSP` en `PATCH /api/users/:id/membership`, independiente de `actorRole`) para desasignar `assignedToId = null` en tareas no eliminadas y no terminales (`deletedAt IS NULL` y `status IN ('SCHEDULED', 'IN_PROGRESS')`), sin alterar `status`, conservando intacto `createdByUserId` y tareas terminales, y auditando `maintenance.unassigned` en la misma transacción.
- Extensión en `OrganizationsService` (`DELETE /api/organizations/:id`) para bloquear con `409 Conflict` la baja de una `CLIENT` (o `MSP` con hijas) que posea tareas de mantenimiento con `deletedAt IS NULL`.
- Serialización de concurrencia con `acquireAdvisoryLocks` (`org:${mspId}`, `org:${clientId}`, `maintenance:${id}`, `user:${id}`, `asset:${id}`) y `runWithTransactionRetry`.
- Auditoría obligatoria en `AuditLog` (`maintenance.created`, `maintenance.updated`, `maintenance.status_changed`, `maintenance.assigned`, `maintenance.unassigned`, `maintenance.completed`, `maintenance.recurred`, `maintenance.deleted` y `auth.cross_tenant_denied`).
- Actualización de `backend/test/helpers/test-db.ts` (`truncateAll`), documentación Swagger y `README.md`.
- Pruebas siguiendo la política del proyecto: sin archivos `*.controller.spec.ts` ni `*.dto.spec.ts`; unitarias críticas de reglas puras y ámbito, más suites E2E consolidadas en `database-constraints.e2e-spec.ts`, `maintenance.e2e-spec.ts` y `maintenance-concurrency.e2e-spec.ts` contra `nexoit_test`.

**Fuera del alcance (specs futuras):**

- Entidad separada de plantillas/planes de mantenimiento (`MaintenancePlan`) o checklists `jsonb` por ítem.
- Comentarios o adjuntos en tareas de mantenimiento.
- Generación automática de tickets desde tareas de mantenimiento, notificaciones por correo/webhook o ejecución por cron/workers en background.
- Edición de `organizationId` tras la creación o restauración de tareas con baja lógica (`deletedAt != null`).
- KPIs agregados del dashboard operativo (Spec 09) y consulta/filtrado de `AuditLog` (Spec 10).
- Frontend en `frontend/`.

## Decisiones heredadas que no se reabren

- Toda columna física usa `snake_case` con `name` explícito, texto `text`, timestamps `timestamptz(3)`, UUID v4 con `gen_random_uuid()` y enums nativos de PostgreSQL (`enumName`).
- `synchronize: false` obligatorio; las migraciones SQL puras e inmutables son la única fuente de verdad de tablas, índices y `CHECK` constraints (`@Index` y `@Check` en entidades son solo documentales).
- `MaintenanceTask` usa `@DeleteDateColumn` (`deleted_at`); las consultas operativas omiten por defecto `deleted_at IS NOT NULL` (`withDeleted: false`), salvo al resolver relaciones históricas (`createdBy`, `assignedTo`, `asset`, `organization`), que se cargan con `withDeleted: true` manteniendo explícito `maintenance_task.deleted_at IS NULL`.
- Los controladores nunca inyectan `DataSource`, `EntityManager` ni repositorios.
- Prohibido `any`, `throw new Error()` para errores HTTP/negocio y exposición de detalles internos de base de datos.
- Recurso fuera de ámbito del tenant responde `404`, no `403`, y registra `auth.cross_tenant_denied`.
- Denegación por rol dentro del mismo tenant autorizado (por ejemplo `CLIENT_ADMIN` o `CLIENT_USER` intentando mutar, o `MSP_TECHNICIAN` intentando `DELETE`) responde `403 Forbidden` sin `auth.cross_tenant_denied`.
- Toda consulta a repositorios o `QueryBuilder` filtra por ámbito de organización (`organizationId` o conjunto de `CLIENT` pertenecientes a `mspId` cuando la sesión activa es `MSP`).
- `AuditLog.metadata` jamás incluye contraseñas, hashes, tokens ni claves prohibidas por `AuditService`.

## Modelo de datos

### 1. Nuevos enums de dominio

En `backend/src/database/entities/enums.ts`:

```ts
export enum MaintenanceStatus {
  SCHEDULED = 'SCHEDULED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export enum MaintenancePriority {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  URGENT = 'URGENT',
}

export enum MaintenanceFrequency {
  NONE = 'NONE',
  WEEKLY = 'WEEKLY',
  MONTHLY = 'MONTHLY',
  QUARTERLY = 'QUARTERLY',
  YEARLY = 'YEARLY',
}
```

### 2. Nueva entidad `MaintenanceTask` (`maintenance_tasks`)

En `backend/src/database/entities/maintenance-task.entity.ts`:

- `id`: `uuid`, PK, `default: () => 'gen_random_uuid()'`.
- `mspId` (`msp_id`): `uuid`, NOT NULL, `ManyToOne(() => Organization, { onDelete: 'RESTRICT' })`.
- `organizationId` (`organization_id`): `uuid`, NOT NULL, `ManyToOne(() => Organization, { onDelete: 'RESTRICT' })`.
- `taskNumber` (`task_number`): `integer`, NOT NULL.
- `code` (`code`): `text`, NOT NULL.
- `title` (`title`): `text`, NOT NULL.
- `description` (`description`): `text`, NULLABLE.
- `status` (`status`): enum `MaintenanceStatus` (`enumName: 'maintenance_status'`), NOT NULL, default `MaintenanceStatus.SCHEDULED`.
- `priority` (`priority`): enum `MaintenancePriority` (`enumName: 'maintenance_priority'`), NOT NULL, default `MaintenancePriority.MEDIUM`.
- `frequency` (`frequency`): enum `MaintenanceFrequency` (`enumName: 'maintenance_frequency'`), NOT NULL, default `MaintenanceFrequency.NONE`.
- `scheduledAt` (`scheduled_at`): `timestamptz(3)`, NOT NULL.
- `startedAt` (`started_at`): `timestamptz(3)`, NULLABLE.
- `completedAt` (`completed_at`): `timestamptz(3)`, NULLABLE.
- `cancelledAt` (`cancelled_at`): `timestamptz(3)`, NULLABLE.
- `completionNotes` (`completion_notes`): `text`, NULLABLE.
- `cancellationReason` (`cancellation_reason`): `text`, NULLABLE.
- `createdByUserId` (`created_by_user_id`): `uuid`, NOT NULL, `ManyToOne(() => User, { onDelete: 'RESTRICT' })`.
- `assignedToId` (`assigned_to_id`): `uuid`, NULLABLE, `ManyToOne(() => User, { nullable: true, onDelete: 'RESTRICT' })`.
- `assetId` (`asset_id`): `uuid`, NULLABLE, `ManyToOne(() => Asset, { nullable: true, onDelete: 'RESTRICT' })`.
- `previousTaskId` (`previous_task_id`): `uuid`, NULLABLE, `ManyToOne(() => MaintenanceTask, { nullable: true, onDelete: 'RESTRICT' })`.
- `deletedAt` (`deleted_at`): `timestamptz(3)`, NULLABLE (`@DeleteDateColumn`).
- `createdAt` (`created_at`): `timestamptz(3)`, NOT NULL (`@CreateDateColumn`).
- `updatedAt` (`updated_at`): `timestamptz(3)`, NOT NULL (`@UpdateDateColumn`).

Relaciones inversas documentales:

- En `Organization` (`organization.entity.ts`): `maintenanceTasks: Relation<MaintenanceTask[]>`.
- En `User` (`user.entity.ts`): `createdMaintenanceTasks` y `assignedMaintenanceTasks`.
- En `Asset` (`asset.entity.ts`): `maintenanceTasks: Relation<MaintenanceTask[]>`.

### 3. Restricciones e índices SQL versionados

La migración `CreateMaintenanceTasks` crea los enums `public.maintenance_status`, `public.maintenance_priority` y `public.maintenance_frequency`, la tabla `maintenance_tasks` y las siguientes restricciones e índices:

```sql
ALTER TABLE "maintenance_tasks"
  ADD CONSTRAINT "FK_maintenance_tasks_msp_id"
  FOREIGN KEY ("msp_id") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "maintenance_tasks"
  ADD CONSTRAINT "FK_maintenance_tasks_organization_id"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "maintenance_tasks"
  ADD CONSTRAINT "FK_maintenance_tasks_created_by_user_id"
  FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "maintenance_tasks"
  ADD CONSTRAINT "FK_maintenance_tasks_assigned_to_id"
  FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "maintenance_tasks"
  ADD CONSTRAINT "FK_maintenance_tasks_asset_id"
  FOREIGN KEY ("asset_id") REFERENCES "assets"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "maintenance_tasks"
  ADD CONSTRAINT "FK_maintenance_tasks_previous_task_id"
  FOREIGN KEY ("previous_task_id") REFERENCES "maintenance_tasks"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "maintenance_tasks"
  ADD CONSTRAINT "maintenance_tasks_task_number_check"
  CHECK ("task_number" >= 1);

ALTER TABLE "maintenance_tasks"
  ADD CONSTRAINT "maintenance_tasks_msp_org_distinct_check"
  CHECK ("msp_id" <> "organization_id");

ALTER TABLE "maintenance_tasks"
  ADD CONSTRAINT "maintenance_tasks_completed_at_status_check"
  CHECK (
    ("status" = 'COMPLETED' AND "completed_at" IS NOT NULL)
    OR ("status" <> 'COMPLETED' AND "completed_at" IS NULL)
  );

ALTER TABLE "maintenance_tasks"
  ADD CONSTRAINT "maintenance_tasks_cancelled_at_status_check"
  CHECK (
    ("status" = 'CANCELLED' AND "cancelled_at" IS NOT NULL)
    OR ("status" <> 'CANCELLED' AND "cancelled_at" IS NULL)
  );

ALTER TABLE "maintenance_tasks"
  ADD CONSTRAINT "maintenance_tasks_completion_notes_status_check"
  CHECK ("status" = 'COMPLETED' OR "completion_notes" IS NULL);

ALTER TABLE "maintenance_tasks"
  ADD CONSTRAINT "maintenance_tasks_cancellation_reason_status_check"
  CHECK ("status" = 'CANCELLED' OR "cancellation_reason" IS NULL);

ALTER TABLE "maintenance_tasks"
  ADD CONSTRAINT "maintenance_tasks_previous_task_distinct_check"
  CHECK ("previous_task_id" IS NULL OR "previous_task_id" <> "id");

CREATE UNIQUE INDEX "uq_maintenance_tasks_msp_id_task_number"
  ON "maintenance_tasks" ("msp_id", "task_number");

CREATE UNIQUE INDEX "uq_maintenance_tasks_msp_id_code"
  ON "maintenance_tasks" ("msp_id", "code");

CREATE UNIQUE INDEX "uq_maintenance_tasks_previous_task_id"
  ON "maintenance_tasks" ("previous_task_id")
  WHERE "previous_task_id" IS NOT NULL;

CREATE INDEX "idx_maintenance_tasks_msp_id_status" ON "maintenance_tasks" ("msp_id", "status");
CREATE INDEX "idx_maintenance_tasks_organization_id_status" ON "maintenance_tasks" ("organization_id", "status");
CREATE INDEX "idx_maintenance_tasks_organization_id_scheduled_at" ON "maintenance_tasks" ("organization_id", "scheduled_at");
CREATE INDEX "idx_maintenance_tasks_assigned_to_id" ON "maintenance_tasks" ("assigned_to_id");
CREATE INDEX "idx_maintenance_tasks_asset_id" ON "maintenance_tasks" ("asset_id");
```

Invariantes SQL:
- `uq_maintenance_tasks_msp_id_task_number` y `uq_maintenance_tasks_msp_id_code` cubren todas las filas (incluidas `deleted_at IS NOT NULL`) para garantizar que un código `MNT-XXXX` jamás se reutiliza dentro de la misma MSP.
- `uq_maintenance_tasks_previous_task_id` garantiza que una misma tarea completada no pueda originar más de una tarea recurrente sucesora.
- `maintenance_tasks_previous_task_distinct_check` impide auto-referencias en `previous_task_id`.
- `maintenance_tasks_msp_org_distinct_check` impide persistir tareas directamente sobre una organización `MSP`.
- `maintenance_tasks_completed_at_status_check`, `maintenance_tasks_cancelled_at_status_check`, `maintenance_tasks_completion_notes_status_check` y `maintenance_tasks_cancellation_reason_status_check` garantizan consistencia entre estado, marca temporal y notas de cierre/cancelación.

### 4. Contratos HTTP y DTOs

Tipos de respuesta:

```ts
type MaintenanceOrganizationSummary = {
  id: string;
  name: string;
  slug: string;
  status: OrganizationStatus;
};

type MaintenanceUserSummary = {
  id: string;
  fullName: string;
};

type MaintenanceAssetSummary = {
  id: string;
  name: string;
  assetTag: string | null;
  category: AssetCategory;
  status: AssetStatus;
};

type MaintenanceTaskResponse = {
  id: string;
  organizationId: string;
  organization: MaintenanceOrganizationSummary;
  taskNumber: number;
  code: string;
  title: string;
  description: string | null;
  status: MaintenanceStatus;
  priority: MaintenancePriority;
  frequency: MaintenanceFrequency;
  scheduledAt: string; // ISO 8601 (UTC)
  startedAt: string | null; // ISO 8601 (UTC)
  completedAt: string | null; // ISO 8601 (UTC)
  cancelledAt: string | null; // ISO 8601 (UTC)
  completionNotes: string | null;
  cancellationReason: string | null;
  isOverdue: boolean;
  createdByUserId: string;
  createdBy: MaintenanceUserSummary;
  assignedToId: string | null;
  assignedTo: MaintenanceUserSummary | null;
  assetId: string | null;
  asset: MaintenanceAssetSummary | null;
  previousTaskId: string | null;
  createdAt: string; // ISO 8601 (UTC)
  updatedAt: string; // ISO 8601 (UTC)
};

type MaintenanceTaskListMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

type MaintenanceTaskListResponse = {
  items: MaintenanceTaskResponse[];
  meta: MaintenanceTaskListMeta;
};
```

DTOs de entrada:

```ts
class CreateMaintenanceTaskDto {
  organizationId?: string;          // UUID v4; obligatorio en sesión MSP; opcional en sesión CLIENT de MSP_* (por defecto auth.orgId; si difiere -> 404 + auth.cross_tenant_denied)
  title: string;                    // requerido, 3..160 tras trim, sin \p{Cc}
  description?: string | null;      // opcional, 1..4000 tras trim, sin \p{Cc} salvo \n/\r/\t ("" -> null)
  priority?: MaintenancePriority;   // opcional, por defecto MEDIUM
  frequency?: MaintenanceFrequency; // opcional, por defecto NONE
  scheduledAt: string;              // requerido, ISO 8601 válido (fecha pasada o futura) convertido a UTC
  assignedToId?: string | null;     // UUID v4 opcional (miembro activo MSP_ADMIN o MSP_TECHNICIAN de la MSP)
  assetId?: string | null;          // UUID v4 opcional (activo no eliminado de la misma CLIENT)
}

class UpdateMaintenanceTaskDto {
  title?: string;                   // 3..160 tras trim, sin \p{Cc}
  description?: string | null;      // 1..4000 tras trim o null ("" -> null)
  status?: MaintenanceStatus;
  priority?: MaintenancePriority;
  frequency?: MaintenanceFrequency;
  scheduledAt?: string;             // ISO 8601 válido (pasado o futuro); editable solo si el estado resultante es SCHEDULED
  assignedToId?: string | null;     // UUID v4 o null
  assetId?: string | null;          // UUID v4 o null
  completionNotes?: string | null;  // 1..4000 tras trim o null ("" -> null); no nulo solo con estado resultante COMPLETED
  cancellationReason?: string | null; // 1..4000 tras trim o null ("" -> null); no nulo solo con estado resultante CANCELLED
} // NO incluye organizationId, mspId, taskNumber, code ni previousTaskId (400 por forbidNonWhitelisted). Exige al menos una propiedad presente.

class ListMaintenanceTasksQueryDto {
  organizationId?: string;          // UUID v4 opcional
  status?: MaintenanceStatus;
  priority?: MaintenancePriority;
  frequency?: MaintenanceFrequency;
  assignedToId?: string;            // UUID v4 opcional
  unassigned?: boolean;             // transformación booleana estricta; mutuamente excluyente con assignedToId (400 si ambos)
  assetId?: string;                 // UUID v4 opcional
  overdue?: boolean;                // transformación booleana estricta; true: scheduledAt < now AND status IN (SCHEDULED, IN_PROGRESS); false: contrario
  search?: string;                  // 1..100 tras trim ("" -> undefined), ILIKE escapado en code o title
  page?: number;                    // por defecto 1, min 1
  limit?: number;                   // por defecto 20, 1..100
}
```

Convenciones de DTOs y validaciones:
- Nunca se expone `deletedAt` ni el campo interno `mspId` en `MaintenanceTaskResponse`.
- `MaintenanceUserSummary` expone exclusivamente `{ id, fullName }` (sin `email`) de manera uniforme para todos los roles.
- En `CreateMaintenanceTaskDto`, enviar `null` explícito en campos no anulables (`title`, `scheduledAt`) se rechaza con `400 Bad Request` sin usar `any`. En `UpdateMaintenanceTaskDto`, enviar `null` explícito en campos no anulables (`title`, `status`, `priority`, `frequency`, `scheduledAt`) se rechaza con `400 Bad Request` sin usar `any`. Enviar `null` o `""` tras `trim()` en campos textuales anulables (`description`, `completionNotes`, `cancellationReason`) normaliza a `null`.
- `unassigned` y `overdue` en `ListMaintenanceTasksQueryDto` usan transformación `@Transform` estricta (`'true'`/`true` → `true`, `'false'`/`false` → `false`; cualquier otro valor rechazado con `400 Bad Request`), sin depender de `enableImplicitConversion` ni `@Type(() => Boolean)`.
- Si `assignedToId` y `unassigned` se envían juntos en `ListMaintenanceTasksQueryDto` (`unassigned !== undefined && assignedToId !== undefined`), responde `400 Bad Request`.
- `scheduledAt` exige formato ISO 8601 válido con fecha real (sin desbordamiento de calendario) e incluye zona horaria/offset o UTC explícito; se acepta cualquier fecha pasada o futura y se persiste/serializa en UTC.
- El `code` se genera exclusivamente en backend como `` `MNT-${String(taskNumber).padStart(4, '0')}` ``.

## Contrato y reglas de negocio

### 1. Matriz de autorización y resolución de ámbito

Todos los endpoints de `/api/maintenance` exigen JWT válido (`JwtAuthGuard`, `TenantContextGuard`, `RolesGuard`).

- **`PLATFORM_ADMIN`:** acceso denegado (`403 Forbidden`) en todos los endpoints de `/api/maintenance`.
- **Roles permitidos por endpoint:**
  - `GET /api/maintenance` y `GET /api/maintenance/:id`: `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER`.
  - `POST /api/maintenance` y `PATCH /api/maintenance/:id`: `MSP_ADMIN` y `MSP_TECHNICIAN` (`CLIENT_ADMIN` y `CLIENT_USER` → `403 Forbidden`).
  - `DELETE /api/maintenance/:id`: exclusivamente `MSP_ADMIN` (`MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER` → `403 Forbidden`).
- **Resolución de ámbito en sesión `MSP` (`auth.orgId === auth.mspId`, roles `MSP_ADMIN` | `MSP_TECHNICIAN`):**
  - `POST /api/maintenance`: `organizationId` obligatorio (`400 Bad Request` si falta). Debe corresponder a una `CLIENT` con `deletedAt IS NULL` y `mspId = auth.mspId` (`404` + `auth.cross_tenant_denied` si existe fuera de ámbito; `404` si no existe o es `MSP`). Si la `CLIENT` está `SUSPENDED`, responde `409 Conflict`.
  - `GET /api/maintenance`: si `organizationId` está ausente, agrega tareas de todas las `CLIENT` de `auth.mspId` (incluidas `SUSPENDED`). Si `organizationId` está presente, valida pertenencia a `auth.mspId` (`404` + `auth.cross_tenant_denied` si existe fuera de ámbito). Orden determinístico: `task.scheduledAt ASC, task.id ASC`.
  - `GET /api/maintenance/:id`, `PATCH /api/maintenance/:id`, `DELETE /api/maintenance/:id`: busca por `id` con `withDeleted: true`:
    - Si no existe o `task.deletedAt !== null`: responde `404` sin auditoría cross-tenant.
    - Si existe no eliminado y `task.mspId !== auth.mspId`: responde `404` y registra `auth.cross_tenant_denied` (`entityType: 'MaintenanceTask'`, `entityId: task.id`).
    - En mutaciones (`PATCH`, `DELETE`), si la `CLIENT` de la tarea está `SUSPENDED`: responde `409 Conflict`.
    - En lecturas (`GET /api/maintenance/:id`), si la `CLIENT` está `SUSPENDED`, la lectura está permitida.
- **Resolución de ámbito en sesión `CLIENT` (`auth.orgId !== auth.mspId`, roles `MSP_ADMIN` | `MSP_TECHNICIAN` | `CLIENT_ADMIN` | `CLIENT_USER`):**
  - La única organización operable es `auth.orgId` (revalidada como `CLIENT` `ACTIVE` y MSP `ACTIVE` por `TenantContextGuard`).
  - `POST /api/maintenance` (solo `MSP_*`) y `GET /api/maintenance` (todos los roles operativos): `organizationId` es opcional; si se omite, se asume `auth.orgId`; si difiere de `auth.orgId`, responde `404` y registra `auth.cross_tenant_denied` **fuera de transacción**.
  - Endpoints por `:id`: si la tarea existe no eliminada con `task.organizationId !== auth.orgId`, responde `404` y registra `auth.cross_tenant_denied`; si no existe o tiene `deletedAt !== null`, responde `404` sin auditoría.
- **Carga de relaciones históricas con `@DeleteDateColumn`:**
  - En `GET /api/maintenance`, `GET /api/maintenance/:id` y las respuestas de `POST`/`PATCH`, el root `MaintenanceTask` filtra obligatoriamente `task.deletedAt IS NULL`, mientras que sus relaciones `createdBy`, `assignedTo`, `asset` y `organization` se cargan con `withDeleted: true` manteniendo explícito `AND task.deletedAt IS NULL`.

### 2. Creación (`POST /api/maintenance`)

- `createdByUserId` se fija siempre a `auth.userId`.
- `status` inicial es siempre `MaintenanceStatus.SCHEDULED` (`startedAt = null`, `completedAt = null`, `cancelledAt = null`, `completionNotes = null`, `cancellationReason = null`, `previousTaskId = null`).
- `scheduledAt` acepta cualquier fecha ISO 8601 válida (pasada o futura) y se normaliza a UTC.
- **Validación de `assignedToId`:** si es no nulo, exige un `User` con `deletedAt IS NULL`, `isActive = true` y `Membership` activa con `role IN ('MSP_ADMIN', 'MSP_TECHNICIAN')` en `targetClient.mspId`; en caso contrario responde `400 Bad Request` uniforme (`"El técnico asignado no pertenece al MSP o no se encuentra activo"`).
- **Validación de `assetId`:** si es no nulo, exige un `Asset` con `id = assetId`, `deletedAt IS NULL` y `organizationId = targetClient.id`; en caso contrario responde `400 Bad Request` uniforme (`"El activo indicado no pertenece a la empresa cliente o no se encuentra disponible"`).
- **Generación de `taskNumber` y `code`:** bajo lock `org:${mspId}`, calcula `MAX(task_number) + 1` incluyendo filas con `deleted_at IS NOT NULL` (`withDeleted: true`) para `mspId = targetClient.mspId`, empezando en `1`, y genera `code = "MNT-" + String(taskNumber).padStart(4, "0")`.
- Emite auditoría `maintenance.created` (y `maintenance.assigned` adicional si se creó con `assignedToId !== null`) en la misma transacción.

### 3. Ciclo de vida, edición, notas y recurrencia (`PATCH /api/maintenance/:id`)

- Solo `MSP_ADMIN` y `MSP_TECHNICIAN` pueden ejecutar `PATCH` (`403` para `CLIENT_*`).
- Si la `CLIENT` está `SUSPENDED`, responde `409 Conflict`.
- **Bloqueo terminal:** si `task.status` es `COMPLETED` o `CANCELLED`, **cualquier** `PATCH /api/maintenance/:id` (independientemente del rol y del payload) responde `409 Conflict` (`"Una tarea de mantenimiento en estado terminal no puede modificarse"`).
- **Matriz explícita de transiciones permitidas (`status`):**
  - `SCHEDULED → SCHEDULED` (`no-op` si no cambian otros campos)
  - `SCHEDULED → IN_PROGRESS`: fija `startedAt = now`.
  - `SCHEDULED → COMPLETED`: fija `completedAt = now`.
  - `SCHEDULED → CANCELLED`: fija `cancelledAt = now`.
  - `IN_PROGRESS → IN_PROGRESS`
  - `IN_PROGRESS → SCHEDULED`: permitido (reprogramación/pausa); limpia `startedAt = null`.
  - `IN_PROGRESS → COMPLETED`: fija `completedAt = now` (conservando `startedAt`).
  - `IN_PROGRESS → CANCELLED`: fija `cancelledAt = now` (conservando `startedAt`).
  - Desde `COMPLETED` o `CANCELLED`: ninguna transición permitida (`409 Conflict`).
- **Edición de `scheduledAt`:**
  - Si `dto.scheduledAt` viene en el payload y su instante UTC difiere del `task.scheduledAt` actual, solo se permite cuando el estado resultante (`targetStatus = dto.status ?? task.status`) es `MaintenanceStatus.SCHEDULED`. Si `targetStatus !== MaintenanceStatus.SCHEDULED` (por ejemplo tarea que permanece `IN_PROGRESS`, o transición hacia `IN_PROGRESS`, `COMPLETED` o `CANCELLED`), responde `409 Conflict` (`"Solo se puede modificar scheduledAt cuando el estado resultante es SCHEDULED"`).
- **Reglas de `completionNotes` y `cancellationReason`:**
  - Si `dto.completionNotes` normalizado es no nulo y `targetStatus !== MaintenanceStatus.COMPLETED`, responde `400 Bad Request` (`"completionNotes solo puede establecerse cuando el estado resultante es COMPLETED"`).
  - Si `dto.cancellationReason` normalizado es no nulo y `targetStatus !== MaintenanceStatus.CANCELLED`, responde `400 Bad Request` (`"cancellationReason solo puede establecerse cuando el estado resultante es CANCELLED"`).
- **Comportamiento `no-op`:** si tras normalizar textos, comparar instantes UTC de `scheduledAt` y resolver el estado resultante no cambia ningún campo de `MaintenanceTask`, responde `200 OK` con `MaintenanceTaskResponse` sin ejecutar `save`, sin generar recurrencia y sin registrar eventos en `AuditLog`.
- **Recurrencia automática al transicionar a `COMPLETED`:**
  - Cuando `task.status !== MaintenanceStatus.COMPLETED` y `targetStatus === MaintenanceStatus.COMPLETED` y la tarea resultante tiene `frequency !== MaintenanceFrequency.NONE`:
    - Calcula `nextScheduledAt` en UTC sumando el intervalo al `scheduledAt` de la tarea completada (`WEEKLY`: +7 días, `MONTHLY`: +1 mes calendario, `QUARTERLY`: +3 meses calendario, `YEARLY`: +1 año calendario) con clamping determinístico al último día del mes destino si el día origen no existe en ese mes (conservando `HH:mm:ss.sss` UTC).
    - Asigna el siguiente `taskNumber` y `code` bajo el mismo lock `org:${mspId}`.
    - Inserta una nueva `MaintenanceTask` en estado `SCHEDULED`, con `previousTaskId = task.id`, `createdByUserId = auth.userId`, heredando `mspId`, `organizationId`, `title`, `description`, `priority`, `frequency`, `assetId` (solo si el activo sigue con `deletedAt IS NULL`; si fue eliminado lógicamente, `null`) y `assignedToId` (solo si el usuario sigue con `deletedAt IS NULL`, `isActive = true` y `Membership` activa `MSP_ADMIN`/`MSP_TECHNICIAN` en `mspId`; si no, `null`).
    - Audita `maintenance.recurred` en `AuditLog` dentro de la misma transacción.
  - `PATCH /api/maintenance/:id` responde siempre `200 OK` con `MaintenanceTaskResponse` de la tarea actualizada (calculando `isOverdue` con el mismo `now` de la operación).

### 4. Listado, filtros y cálculo de `isOverdue` (`GET /api/maintenance`)

- Filtros soportados: `organizationId`, `status`, `priority`, `frequency`, `assignedToId`, `unassigned`, `assetId`, `overdue`, `search`, `page` (default `1`), `limit` (default `20`, máx `100`).
- Al inicio de `findAll`, se captura un único `const now = new Date()` en UTC.
- Si `overdue === true`: filtra `task.scheduledAt < now AND task.status IN ('SCHEDULED', 'IN_PROGRESS')`.
- Si `overdue === false`: filtra `NOT (task.scheduledAt < now AND task.status IN ('SCHEDULED', 'IN_PROGRESS'))`.
- Para cada elemento de `items`, `isOverdue` se calcula usando exactamente ese mismo `now` (`(task.status === SCHEDULED || task.status === IN_PROGRESS) && task.scheduledAt.getTime() < now.getTime()`), garantizando coherencia absoluta entre filtro y respuesta.
- `search` normaliza `""` a `undefined`, escapa `%`, `_` y `\` y aplica `ILIKE` sobre `task.code` y `task.title`.
- Orden determinístico: `task.scheduledAt ASC, task.id ASC`.

### 5. Baja lógica (`DELETE /api/maintenance/:id`)

- Roles autorizados: exclusivamente `MSP_ADMIN` (`403` para `MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER`).
- Si la tarea no existe o ya tiene `deletedAt !== null`, responde `404 Not Found` sin auditoría cross-tenant.
- Si pertenece a otra MSP o está fuera del tenant activo en sesión `CLIENT`, responde `404 Not Found` y registra `auth.cross_tenant_denied`.
- Si la `CLIENT` está `SUSPENDED`, responde `409 Conflict`.
- Permitido en **cualquier** estado de la tarea (incluidos `SCHEDULED`, `IN_PROGRESS`, `COMPLETED` y `CANCELLED`).
- Dentro de la misma transacción (`acquireAdvisoryLocks` sobre `org:${mspId}`, `org:${clientId}`, `maintenance:${taskId}`):
  - Fija `task.deletedAt = new Date()` sin alterar `status`, `assignedToId`, `createdByUserId`, `completedAt`, `cancelledAt` ni `previousTaskId` de posibles sucesoras.
  - Registra `maintenance.deleted` en `AuditLog` (`metadata: { code, previousStatus, assignedToId }`).
- Responde `204 No Content`.

### 6. Auditoría obligatoria (`AuditLog`)

Todas las mutaciones exitosas emiten auditoría dentro de la misma transacción (`AuditService.record(..., manager)`):

- `maintenance.created` (`entityType: 'MaintenanceTask'`, `entityId: task.id`, `organizationId: task.organizationId`): metadata `{ code, priority, frequency, status, scheduledAt, assignedToId, assetId }`.
- `maintenance.updated` (si cambió al menos uno de `title`, `description`, `priority`, `frequency`, `scheduledAt`, `assetId`, `completionNotes`, `cancellationReason`): metadata `{ code, changedFields }`.
- `maintenance.status_changed` (si cambió `status`): metadata `{ code, previousStatus, newStatus }`.
- `maintenance.completed` (si `status` transicionó hacia `COMPLETED`): metadata `{ code, previousStatus, hasCompletionNotes }`.
- `maintenance.recurred` (`entityType: 'MaintenanceTask'`, `entityId: nextTask.id`, `organizationId: nextTask.organizationId`): metadata `{ code: nextTask.code, previousTaskId: task.id, previousTaskCode: task.code, frequency, scheduledAt: nextTask.scheduledAt }`.
- `maintenance.assigned` (si `assignedToId` pasó de `null` a un usuario o cambió de técnico): metadata `{ code, previousAssignedToId, newAssignedToId }`.
- `maintenance.unassigned` (si `assignedToId` pasó de un usuario a `null` por `PATCH` o desde `UsersService`): metadata `{ code, previousAssignedToId, reason }` (`'manual_unassign'` en `PATCH`, `'user_deleted'` o `'membership_deactivated'` en `UsersService`).
- `maintenance.deleted`: metadata `{ code, previousStatus, assignedToId }`.
- `auth.cross_tenant_denied` (fuera de transacción): al intentar consultar o mutar una `Organization` o `MaintenanceTask` fuera de ámbito.

### 7. Concurrencia e integración con SPEC 04, SPEC 05 y SPEC 06

- **Esquema unificado de advisory locks (`acquireAdvisoryLocks`):**
  - `MaintenanceService.create`: adquiere `org:${mspId}`, `org:${clientId}` y, si existen, `user:${assignedToId}`, `asset:${assetId}`.
  - `MaintenanceService.update`: realiza una lectura inicial para identificar `mspId`, `organizationId`, `assignedToId` y `assetId` candidatos; luego adquiere el conjunto deduplicado con `maintenance:${taskId}`, `org:${mspId}`, `org:${clientId}`, los `user:${id}` anterior y nuevo candidatos de `assignedToId`, y los `asset:${id}` actual y nuevo candidatos. Dentro de la transacción, **después de adquirir los locks**, recarga la tarea desde base de datos, revalida ámbito y `CLIENT` `ACTIVE`, verifica que el conjunto de locks adquirido cubra los IDs reales recargados (si cambiaron, lanza `LockSetChangedError` para reintentar), revalida `assignedToId`/`assetId`, calcula el diff y persiste (incluyendo la posible creación recurrente bajo `org:${mspId}`).
  - `MaintenanceService.remove`: adquiere `org:${mspId}`, `org:${clientId}`, `maintenance:${taskId}`.
- **Extensión de `UsersService` (SPEC 05):**
  - Independiente de `actorRole` (determinado por los cambios de acceso MSP persistidos en la transacción):
    - En `DELETE /api/users/:id`: dentro de la misma transacción, si `mspId !== null` y `inScopeOrgIds.has(mspId)`, buscar todas las `MaintenanceTask` con `deletedAt IS NULL`, `mspId = mspId`, `assignedToId = targetUserId` y `status IN ('SCHEDULED', 'IN_PROGRESS')`; actualizar `assignedToId = null` **sin alterar `status`**, y registrar `maintenance.unassigned` (`reason: 'user_deleted'`, `organizationId: task.organizationId`) por cada tarea afectada.
    - En `PATCH /api/users/:id/membership` cuando `targetOrg.type === OrganizationType.MSP` y `isActive` pasa de `true` a `false`: dentro de la misma transacción, buscar todas las `MaintenanceTask` con `deletedAt IS NULL`, `mspId = targetOrg.id`, `assignedToId = targetUserId` y `status IN ('SCHEDULED', 'IN_PROGRESS')`; actualizar `assignedToId = null` **sin alterar `status`**, y registrar `maintenance.unassigned` (`reason: 'membership_deactivated'`, `organizationId: task.organizationId`) por cada tarea afectada.
    - En cambios de `role` dentro de una `MSP` (`MSP_ADMIN ↔ MSP_TECHNICIAN`) manteniendo `isActive = true`, no se desasigna.
    - En tareas `COMPLETED` o `CANCELLED`, `assignedToId` y `createdByUserId` se conservan intactos.
- **Extensión de `OrganizationsService` (SPEC 04):**
  - En `DELETE /api/organizations/:id` (tanto modo `PLATFORM` sobre `MSP` como modo `MSP` sobre `CLIENT`): verificar en la misma transacción que no existan registros en `MaintenanceTask` con `deletedAt IS NULL` para `reloadedOrgIds` (`organizationId IN (:...orgIds)` o `mspId IN (:...orgIds)`). Si existe al menos una tarea no eliminada, lanzar `409 Conflict` (`"No se puede eliminar la organización porque tiene tareas de mantenimiento asociadas no eliminadas"`).
- **Relación con `InventoryService` (SPEC 06):**
  - `DELETE /api/assets/:id` sigue permitido conservando el vínculo histórico en `MaintenanceTask.assetId` (y en caso de completarse luego una tarea recurrente que lo referenciaba, la nueva instancia generada limpia `assetId = null`).

## Plan de implementación

> **Nota de política del repositorio:** No se crean archivos `*.controller.spec.ts` ni `*.dto.spec.ts`. Las pruebas unitarias cubren únicamente lógica crítica pura y resolución de ámbito; la cobertura HTTP/persistencia/concurrencia se consolida en pruebas E2E contra `nexoit_test`.

1. **Modelo de datos y migración SQL:** Agregar `MaintenanceStatus`, `MaintenancePriority` y `MaintenanceFrequency` en `backend/src/database/entities/enums.ts`; crear `backend/src/database/entities/maintenance-task.entity.ts` y relaciones inversas en `organization.entity.ts`, `user.entity.ts` y `asset.entity.ts`; crear la migración `CreateMaintenanceTasks` en `backend/src/database/migrations/` con enums nativos, tabla `maintenance_tasks`, FKs `ON DELETE RESTRICT`, todos los `CHECK` constraints e índices únicos y de consulta; registrar entidad y migración en `database.module.ts` y `data-source.ts`; actualizar `truncateAll` en `backend/test/helpers/test-db.ts` agregando `maintenance_tasks` antes de `assets` y `tickets`.
2. **Esqueleto del módulo `maintenance`, errores y reglas puras:** Crear `backend/src/modules/maintenance/` con `maintenance.constants.ts`, `maintenance.errors.ts` (`LockSetChangedError`, `isRetryableMaintenanceError`, mapeo `23505`/`23514`), `maintenance-rules.ts` (normalización de textos, formato `MNT-XXXX`, matriz explícita de transiciones, restricción de edición de `scheduledAt`, validación de `completionNotes`/`cancellationReason`, cálculo determinístico en UTC de `nextScheduledAt` con clamping mensual, `isOverdue`, detección `no-op`) y registrar `MaintenanceModule` en `AppModule`.
3. **DTOs de entrada y salida:** Crear `dto/create-maintenance-task.dto.ts`, `dto/update-maintenance-task.dto.ts`, `dto/list-maintenance-tasks-query.dto.ts`, `dto/maintenance-task-response.dto.ts` y `dto/maintenance-dto.transforms.ts` con validación estricta, `@Transform` booleano explícito en `unassigned` y `overdue`, rechazo de `null` en campos no anulables y documentación Swagger.
4. **Resolución de ámbito (`MaintenanceScopeService`) y servicio principal (`MaintenanceService`):** Implementar `maintenance-scope.service.ts` y `maintenance.service.ts` (`create`, `findAll` con `now` único por request y orden `scheduledAt ASC, id ASC`, `findOne`, `update` con recurrencia en `COMPLETED` devolviendo siempre la tarea actualizada, `remove` permitido en cualquier estado) con `acquireAdvisoryLocks`, `runWithTransactionRetry`, carga de relaciones históricas con `withDeleted: true` manteniendo `task.deletedAt IS NULL`, y auditoría transaccional.
5. **Controlador `/api/maintenance`:** Crear `maintenance.controller.ts` exponiendo los 5 endpoints con `@Roles(...)`, `ParseUUIDPipe`, `@HttpCode(204)` en `DELETE` y Swagger completo, sin acceso a repositorios ni `DataSource`.
6. **Integración transaccional con `UsersService` y `OrganizationsService`:** Importar `MaintenanceTask` en `UsersModule` y `OrganizationsModule`; extender `UsersService.remove` y `UsersService.updateMembership` (independiente de `actorRole`) para desasignar `assignedToId = null` en tareas `SCHEDULED`/`IN_PROGRESS` no eliminadas y auditar `maintenance.unassigned`; extender `OrganizationsService.remove` para rechazar con `409` la baja de organizaciones con tareas de mantenimiento no eliminadas.
7. **Pruebas unitarias críticas y E2E consolidadas:**
   - Unitarias críticas: `backend/src/modules/maintenance/maintenance-rules.spec.ts` (formato `MNT-XXXX`, matriz de transiciones, edición de `scheduledAt` solo en `SCHEDULED` resultante, `completionNotes`/`cancellationReason`, cálculo UTC con clamping mensual en `MONTHLY`/`QUARTERLY`/`YEARLY` y años bisiestos, `isOverdue`, detección `no-op`) y `backend/src/modules/maintenance/maintenance-scope.spec.ts` (sesión `MSP` vs `CLIENT`, `CLIENT` `SUSPENDED`, permisos de los 5 roles, `404` cross-tenant vs `403` intra-tenant).
   - E2E de restricciones SQL: ampliar `backend/test/database-constraints.e2e-spec.ts` validando `maintenance_tasks_task_number_check`, `maintenance_tasks_msp_org_distinct_check`, `maintenance_tasks_completed_at_status_check`, `maintenance_tasks_cancelled_at_status_check`, `maintenance_tasks_completion_notes_status_check`, `maintenance_tasks_cancellation_reason_status_check`, `maintenance_tasks_previous_task_distinct_check`, `uq_maintenance_tasks_msp_id_task_number`, `uq_maintenance_tasks_msp_id_code`, `uq_maintenance_tasks_previous_task_id` y `ON DELETE RESTRICT`.
   - E2E funcional de mantenimiento: crear `backend/test/maintenance.e2e-spec.ts` cubriendo CRUD completo, orden `scheduledAt ASC, id ASC`, numeración independiente entre dos MSPs (sin reutilizar tras `DELETE`), `CLIENT_ADMIN` y `CLIENT_USER` solo lectura (`403` en mutaciones), `MSP_TECHNICIAN` operativo completo (`403` solo en `DELETE`), `DELETE` permitido para `MSP_ADMIN` en `SCHEDULED`/`IN_PROGRESS`/`COMPLETED`/`CANCELLED`, fechas `scheduledAt` pasadas y futuras, edición de `scheduledAt` permitida en `SCHEDULED` y rechazada con `409` en `IN_PROGRESS`, `completionNotes` solo con `COMPLETED` y `cancellationReason` solo con `CANCELLED` (`400` en otro estado), `COMPLETED`/`CANCELLED` terminales (`409`), recurrencia en `COMPLETED` (incluyendo clamping día 31, limpieza de `assetId`/`assignedToId` si fueron dados de baja y retorno de la tarea completada), filtro `?overdue=true|false` coherente con `isOverdue`, `no-op` en `PATCH`, `CLIENT` `SUSPENDED`, `404` + `auth.cross_tenant_denied`, desasignación automática en `UsersService` y bloqueo `409` en `OrganizationsService`.
   - E2E de concurrencia: crear `backend/test/maintenance-concurrency.e2e-spec.ts` cubriendo creación concurrente sin colisión de `taskNumber`/`code`, transición concurrente a `COMPLETED` en tarea recurrente sin duplicar sucesora ni violar `uq_maintenance_tasks_previous_task_id`, asignación concurrente con baja/desactivación del técnico MSP sin deadlocks ni asignaciones huérfanas, y creación concurrente con baja de `CLIENT`.
8. **Documentación final:** Actualizar `README.md` con los endpoints de `/api/maintenance`, enums, reglas de recurrencia/vencimiento y restricciones de baja en `Users`/`Organizations`.

## Criterios de aceptación

- [x] La migración SQL `CreateMaintenanceTasks` aplica y revierte (`down`) limpiamente contra PostgreSQL 17 creando enums, tabla, FKs `ON DELETE RESTRICT`, los 7 `CHECK` constraints y los 3 índices únicos (`uq_maintenance_tasks_msp_id_task_number`, `uq_maintenance_tasks_msp_id_code`, `uq_maintenance_tasks_previous_task_id`), dejando `npm run migration:show` sin pendientes.
- [x] `PLATFORM_ADMIN` recibe `403` en todos los endpoints de `/api/maintenance`; `CLIENT_ADMIN` y `CLIENT_USER` pueden consultar (`GET`) tareas de su `CLIENT` y reciben `403` en `POST`, `PATCH` y `DELETE`; `MSP_TECHNICIAN` opera `POST`, `GET` y `PATCH` sobre su MSP y recibe `403` en `DELETE`.
- [x] `MSP_ADMIN` puede ejecutar `DELETE /api/maintenance/:id` en cualquier estado (incluidos `COMPLETED` y `CANCELLED`), fijando `deletedAt` sin romper `previousTaskId` de tareas sucesoras ni reutilizar `taskNumber`/`code`.
- [x] En sesión `CLIENT` de `MSP_*`, `organizationId` es opcional en `POST` y `GET` (usa `auth.orgId` por defecto y responde `404` + `auth.cross_tenant_denied` si difiere); acceso a recursos de otra MSP responde `404` + `auth.cross_tenant_denied`; mutaciones sobre `CLIENT` `SUSPENDED` responden `409`.
- [x] `POST /api/maintenance` genera `taskNumber` secuencial por MSP y `code` `MNT-XXXX` sin colisiones bajo concurrencia; `GET /api/maintenance` ordena por `scheduledAt ASC, id ASC`.
- [x] `scheduledAt` acepta fechas ISO 8601 válidas pasadas o futuras en UTC, y solo puede modificarse en `PATCH` cuando el estado resultante es `SCHEDULED` (`409` en `IN_PROGRESS` o estados terminales).
- [x] `completionNotes` solo se acepta no nulo con estado resultante `COMPLETED` y `cancellationReason` solo con estado resultante `CANCELLED` (`400` en otro caso); `COMPLETED` y `CANCELLED` rechazan cualquier `PATCH` posterior con `409 Conflict`.
- [x] Al transicionar una tarea con `frequency !== NONE` a `COMPLETED`, se crea exactamente una nueva tarea `SCHEDULED` en la misma transacción con `previousTaskId`, `scheduledAt` desplazado en UTC con clamping mensual, limpieza defensiva de `assetId`/`assignedToId` no vigentes, evento `maintenance.recurred` en `AuditLog` y respuesta de `PATCH` devolviendo la tarea actualizada.
- [x] `?overdue=true|false` y `isOverdue` se evalúan con el mismo `now` UTC por request (`scheduledAt < now AND status IN ('SCHEDULED', 'IN_PROGRESS')`); `unassigned` y `overdue` rechazan valores no booleanos con `400`.
- [x] `PATCH` sin cambios efectivos responde `200 OK` como `no-op` sin `save`, sin recurrencia ni auditoría; `null` explícito en campos no anulables responde `400`.
- [x] `UsersService` desasigna `assignedToId = null` en tareas `SCHEDULED`/`IN_PROGRESS` no eliminadas (independiente de `actorRole`) y audita `maintenance.unassigned`, preservando intactas las tareas `COMPLETED`/`CANCELLED` y `createdByUserId`.
- [x] `DELETE /api/organizations/:id` responde `409 Conflict` si la `CLIENT` (o `MSP` con hijas) posee tareas con `deletedAt IS NULL`.
- [x] No existen archivos `*.controller.spec.ts` ni `*.dto.spec.ts` en `backend/src/modules/maintenance/`.
- [x] `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run test:e2e` (incluidos `database-constraints.e2e-spec.ts`, `maintenance.e2e-spec.ts` y `maintenance-concurrency.e2e-spec.ts`) y `npm run migration:show` pasan sin errores contra `nexoit_test`.

## Decisiones tomadas y descartadas

- **Sí:** Modelo único `MaintenanceTask` (`maintenance_tasks`) con `frequency` y auto-generación de la siguiente instancia en UTC al completar. Evita duplicar tablas (`MaintenancePlan` + `MaintenanceExecution`) y garantiza recurrencia determinística con clamping mensual sin cron jobs.
- **No:** Dos entidades separadas (`MaintenancePlan` + `MaintenanceExecution`). Sobreingeniería para el alcance del MVP definido en SPEC 01.
- **Sí:** `CLIENT_ADMIN` y `CLIENT_USER` con acceso de solo lectura (`GET`) y `MSP_TECHNICIAN` con paridad operativa frente a `MSP_ADMIN` salvo `DELETE`. Alinea el módulo preventivo con el flujo operativo MSP → cliente.
- **No:** Permitir que `CLIENT_ADMIN` cree/edite tareas preventivas o habilitar `DELETE` a `MSP_TECHNICIAN`.
- **Sí:** Separar `completionNotes` (`COMPLETED`) y `cancellationReason` (`CANCELLED`) respaldados por `CHECK` SQL, y restringir la edición de `scheduledAt` al estado resultante `SCHEDULED`. Mantiene trazabilidad semántica clara de cierres vs cancelaciones y evita reprogramar tareas ya iniciadas sin pausarlas primero.
- **No:** Un único campo genérico de notas para cierre y cancelación, o permitir cambiar `scheduledAt` libremente sobre tareas en `IN_PROGRESS`.
- **Sí:** Índice único parcial `uq_maintenance_tasks_previous_task_id` y `CHECK` `maintenance_tasks_previous_task_distinct_check`, junto con `isOverdue` y `?overdue` evaluados con un `now` único por request en UTC. Garantiza 1-a-1 en cadenas de recurrencia y consistencia exacta entre filtro y respuesta sin estados `OVERDUE` persistidos.
- **No:** Estado `OVERDUE` persistido en `MaintenanceStatus` ni cadenas de recurrencia sin restricción de unicidad sobre `previous_task_id`.

## Riesgos identificados

| Riesgo | Mitigación |
| --- | --- |
| Colisión de `taskNumber` / `code` o duplicación de tarea recurrente bajo concurrencia | Locks ordenados con `acquireAdvisoryLocks` (`org:${mspId}`, `maintenance:${id}`) + `uq_maintenance_tasks_msp_id_*` + `uq_maintenance_tasks_previous_task_id`. |
| Desfase de días al sumar meses en frecuencias `MONTHLY`, `QUARTERLY` o `YEARLY` (ej. día 31 o 29 feb) | Helper puro en UTC con clamping determinístico al último día del mes destino, cubierto en `maintenance-rules.spec.ts`. |
| Inconsistencia entre filtro `?overdue` y campo `isOverdue` en el límite de milisegundos | Capturar un único `now = new Date()` por request en `MaintenanceService.findAll` y compartirlo entre la query SQL y el mapper del DTO. |
| Omisión de `createdBy`, `assignedTo` o `asset` tras baja lógica por `@DeleteDateColumn` | Carga explícita de relaciones históricas con `withDeleted: true` manteniendo `task.deletedAt IS NULL`. |
| Fallo en `truncateAll` de tests E2E por FKs `ON DELETE RESTRICT` | Actualizar `backend/test/helpers/test-db.ts` agregando `maintenance_tasks` antes de `assets` y `tickets`. |

## Lo que **no** está en esta spec

- Plantillas separadas (`MaintenancePlan`) ni checklists `jsonb`.
- Comentarios, historial de ejecución separado o adjuntos en tareas de mantenimiento.
- Jobs programados (cron), notificaciones por correo/webhook o conversión automática a tickets.
- KPIs de mantenimiento en el dashboard operativo (Spec 09) y consulta de `AuditLog` (Spec 10).
- Frontend en `frontend/`.
