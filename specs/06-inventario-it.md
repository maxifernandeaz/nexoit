# SPEC 06 — Inventario IT de activos por empresa cliente

> **Estado:** Approved
> **Depende de:** SPEC 01, SPEC 02, SPEC 03, SPEC 04, SPEC 05
> **Fecha:** 2026-11-28
> **Objetivo:** Implementar en el backend el módulo de inventario IT (`/api/assets`), la entidad `Asset` con su migración SQL versionada y la integración transaccional de desasignación y baja lógica con usuarios, memberships y organizaciones `CLIENT`.

## Historial de cambios

- **v1 (2026-11-28):** Versión inicial.
- **v2 (2026-11-28):** Cierra la carrera entre `InventoryService.update` y `UsersService.remove` mediante locks del usuario anterior y nuevo, recarga transaccional del activo bajo locks y reintento si cambia el conjunto de locks; define transformación estricta de `unassigned` y agrega cobertura E2E para `?unassigned=false`.

## Por qué existe esta spec

La Spec 01 delimitó el módulo `inventory` como "activos asignados a una empresa cliente, con categoría y estado", fijó la matriz de permisos de los cinco roles y estableció que las consultas agregadas de MSP solo operan desde contexto `MSP`. La Spec 04 implementó la baja lógica de organizaciones y dejó explícito que las Specs 06–09 debían definir sus propias precondiciones de baja sobre datos operativos. La Spec 05 implementó la gestión de memberships y bajas lógicas de usuarios sin activos asociados todavía.

Sin esta spec no existe soporte para registrar el parque físico de hardware de las empresas cliente, asignarlo a miembros activos, controlar su ciclo de vida ni garantizar que la baja de usuarios, desactivación de memberships o eliminación de clientes mantenga la integridad del inventario. Esta spec materializa la entidad `Asset`, su migración SQL pura, los endpoints `/api/assets` y los puntos de integración transaccional con `UsersService` y `OrganizationsService`.

## Alcance

**Incluido:**

- Entidad `Asset` (`assets`), enums nativos de PostgreSQL `AssetCategory` (`asset_category`) y `AssetStatus` (`asset_status`), relaciones inversas en `Organization` y `User`, y nueva migración SQL versionada (`CreateAssets`) registrada en `DatabaseModule` y `data-source.ts`.
- Restricciones e índices SQL versionados: `CHECK` `assets_status_assigned_user_check`, índice único parcial `uq_assets_organization_id_asset_tag`, FKs con `ON DELETE RESTRICT` e índices de consulta por organización, usuario asignado, estado y categoría.
- Módulo `inventory` en `backend/src/modules/inventory/` registrado en `AppModule` con cinco endpoints bajo `/api/assets` (`POST`, `GET`, `GET :id`, `PATCH :id`, `DELETE :id`).
- Aislamiento multi-tenant y autorización por rol:
  - `PLATFORM_ADMIN`: `403` en todo `/api/assets`.
  - `MSP_ADMIN` y `MSP_TECHNICIAN` en sesión `MSP`: listado agregado de todas las `CLIENT` de su MSP (filtrable por `organizationId`), detalle, creación y edición sobre `CLIENT` de su MSP; `DELETE` habilitado solo para `MSP_ADMIN` (`403` para `MSP_TECHNICIAN`).
  - `MSP_ADMIN` y `MSP_TECHNICIAN` en sesión `CLIENT`: operación acotada a `auth.orgId` (`DELETE` solo `MSP_ADMIN`).
  - `CLIENT_ADMIN`: CRUD completo (incluido `DELETE`) sobre activos de su `CLIENT`.
  - `CLIENT_USER`: solo lectura (`GET /api/assets`, `GET /api/assets/:id`) de todos los activos de su `CLIENT`; `403` en mutaciones.
- Lectura permitida para `MSP_*` sobre `CLIENT` `SUSPENDED` y rechazo `409 Conflict` en toda mutación sobre `CLIENT` `SUSPENDED`.
- Validación estricta de `specifications` (`jsonb` plano sin anidamiento), normalización de campos textuales, `assetTag` único por `CLIENT` entre activos no eliminados, `serialNumber` buscable sin unicidad estricta e inmutabilidad de `organizationId` en `PATCH`.
- Consistencia entre `status` y `assignedUserId`, carácter terminal de `RETIRED` y auto-desasignación explícita al pasar a `IN_STOCK` o `RETIRED`.
- Extensión en `UsersService` (baja de usuario y desactivación de `Membership` en `CLIENT`) para desasignar activos no eliminados (`assignedUserId = null` sin alterar `status`) y auditar `asset.unassigned` en la misma transacción.
- Extensión en `OrganizationsService` (`DELETE /api/organizations/:id`) para bloquear con `409` la baja de una `CLIENT` (o `MSP` con hijas) que posea activos con `deletedAt IS NULL`.
- Serialización de concurrencia con `acquireAdvisoryLocks` (`org:${id}`, `user:${id}`, `asset:${id}`) y `runWithTransactionRetry`.
- Auditoría obligatoria en `AuditLog` (`asset.created`, `asset.updated`, `asset.status_changed`, `asset.assigned`, `asset.unassigned`, `asset.deleted` y `auth.cross_tenant_denied`).
- Actualización de `backend/test/helpers/test-db.ts` (`truncateAll`), documentación Swagger y `README.md`.
- Pruebas siguiendo la política del proyecto: sin archivos `*.controller.spec.ts` ni `*.dto.spec.ts`; cobertura mediante unitarios críticos de reglas puras y suite E2E + concurrencia contra `nexoit_test`, sin ejecuciones automáticas de tests en los pasos intermedios.

**Fuera del alcance (specs futuras):**

- Activos lógicos de software, licencias o suscripciones (inventario físico exclusivamente).
- Activos asignados directamente a una organización de tipo `MSP`.
- Historial dedicado de asignaciones en tabla separada (la trazabilidad vive en `AuditLog`).
- Unicidad estricta de `serialNumber`.
- Relación de activos con tickets (Spec 07), tareas de mantenimiento preventivo (Spec 08) o KPIs del dashboard operativo (Spec 09).
- Restauración de activos con baja lógica (`deletedAt != null`), borrado físico, importación/exportación masiva, adjuntos o etiquetas QR.
- Consulta y filtrado de `AuditLog` (Spec 10).
- Frontend en `frontend/`.

## Decisiones heredadas que no se reabren

- Toda columna física usa `snake_case` con `name` explícito, texto `text`, timestamps `timestamptz(3)`, UUID v4 con `gen_random_uuid()` y enums nativos de PostgreSQL (`enumName`).
- `synchronize: false` obligatorio; las migraciones SQL puras e inmutables son la única fuente de verdad de tablas, índices y `CHECK` constraints (`@Index` y `@Check` en entidades son solo documentales).
- `Asset` usa `@DeleteDateColumn` (`deleted_at`); las consultas operativas omiten por defecto `deleted_at IS NOT NULL` (`withDeleted: false`).
- Los controladores nunca inyectan `DataSource`, `EntityManager` ni repositorios.
- Prohibido `any`, `throw new Error()` para errores HTTP/negocio y exposición de detalles internos de base de datos.
- Recurso fuera de ámbito del tenant responde `404`, no `403`, y registra `auth.cross_tenant_denied`.
- Toda consulta a repositorios o `QueryBuilder` filtra por ámbito de organización (`organizationId` o conjunto de `CLIENT` pertenecientes a `mspId` cuando la sesión activa es `MSP`).
- `AuditLog.metadata` jamás incluye contraseñas, hashes, tokens ni claves prohibidas por `AuditService`.

## Modelo de datos

### 1. Nuevos enums de dominio

En `backend/src/database/entities/enums.ts`:

```ts
export enum AssetCategory {
  WORKSTATION = 'WORKSTATION',
  LAPTOP = 'LAPTOP',
  SERVER = 'SERVER',
  NETWORK = 'NETWORK',
  PRINTER = 'PRINTER',
  PERIPHERAL = 'PERIPHERAL',
  MOBILE = 'MOBILE',
  OTHER = 'OTHER',
}

export enum AssetStatus {
  ACTIVE = 'ACTIVE',
  IN_STOCK = 'IN_STOCK',
  IN_MAINTENANCE = 'IN_MAINTENANCE',
  RETIRED = 'RETIRED',
}
```

### 2. Nueva entidad `Asset` (`assets`)

En `backend/src/database/entities/asset.entity.ts`:

- `id`: `uuid`, PK, `default: () => 'gen_random_uuid()'`.
- `organizationId` (`organization_id`): `uuid`, NOT NULL, `ManyToOne(() => Organization, { onDelete: 'RESTRICT' })`.
- `assignedUserId` (`assigned_user_id`): `uuid`, NULLABLE, `ManyToOne(() => User, { nullable: true, onDelete: 'RESTRICT' })`.
- `name`: `text`, NOT NULL.
- `assetTag` (`asset_tag`): `text`, NULLABLE.
- `category`: enum `AssetCategory` (`enumName: 'asset_category'`), NOT NULL.
- `status`: enum `AssetStatus` (`enumName: 'asset_status'`), NOT NULL, default `AssetStatus.ACTIVE`.
- `brand`: `text`, NULLABLE.
- `model`: `text`, NULLABLE.
- `serialNumber` (`serial_number`): `text`, NULLABLE.
- `location`: `text`, NULLABLE.
- `notes`: `text`, NULLABLE.
- `specifications`: `jsonb`, NULLABLE (`Record<string, string | number | boolean | null> | null`).
- `deletedAt` (`deleted_at`): `timestamptz(3)`, NULLABLE (`@DeleteDateColumn`).
- `createdAt` (`created_at`): `timestamptz(3)`, NOT NULL (`@CreateDateColumn`).
- `updatedAt` (`updated_at`): `timestamptz(3)`, NOT NULL (`@UpdateDateColumn`).

Relaciones inversas documentales:

- En `Organization` (`organization.entity.ts`): `@OneToMany(() => Asset, (asset) => asset.organization) assets: Relation<Asset[]>`.
- En `User` (`user.entity.ts`): `@OneToMany(() => Asset, (asset) => asset.assignedUser) assignedAssets: Relation<Asset[]>`.

### 3. Restricciones e índices SQL versionados

La nueva migración SQL versionada crea los enums `public.asset_category` y `public.asset_status`, la tabla `assets` y las siguientes restricciones e índices:

```sql
ALTER TABLE "assets"
  ADD CONSTRAINT "FK_assets_organization_id"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "assets"
  ADD CONSTRAINT "FK_assets_assigned_user_id"
  FOREIGN KEY ("assigned_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "assets"
  ADD CONSTRAINT "assets_status_assigned_user_check"
  CHECK (
    ("status" IN ('ACTIVE', 'IN_MAINTENANCE'))
    OR ("assigned_user_id" IS NULL)
  );

CREATE UNIQUE INDEX "uq_assets_organization_id_asset_tag"
  ON "assets" ("organization_id", "asset_tag")
  WHERE "deleted_at" IS NULL AND "asset_tag" IS NOT NULL;

CREATE INDEX "idx_assets_organization_id" ON "assets" ("organization_id");
CREATE INDEX "idx_assets_assigned_user_id" ON "assets" ("assigned_user_id");
CREATE INDEX "idx_assets_organization_id_status" ON "assets" ("organization_id", "status");
CREATE INDEX "idx_assets_organization_id_category" ON "assets" ("organization_id", "category");
CREATE INDEX "idx_assets_organization_id_created_at" ON "assets" ("organization_id", "created_at");
```

Invariante del `CHECK`:
- `ACTIVE` y `IN_MAINTENANCE`: admiten `assigned_user_id` nulo o no nulo.
- `IN_STOCK` y `RETIRED`: exigen `assigned_user_id IS NULL`.

### 4. Contratos HTTP y DTOs

Tipos de respuesta:

```ts
type AssetSpecificationValue = string | number | boolean | null;
type AssetSpecifications = Record<string, AssetSpecificationValue>;

type AssetOrganizationSummary = {
  id: string;
  name: string;
  slug: string;
  status: OrganizationStatus;
};

type AssetAssignedUserSummary = {
  id: string;
  email: string;
  fullName: string;
};

type AssetResponse = {
  id: string;
  organizationId: string;
  organization: AssetOrganizationSummary;
  assignedUserId: string | null;
  assignedUser: AssetAssignedUserSummary | null;
  name: string;
  assetTag: string | null;
  category: AssetCategory;
  status: AssetStatus;
  brand: string | null;
  model: string | null;
  serialNumber: string | null;
  location: string | null;
  notes: string | null;
  specifications: AssetSpecifications | null;
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
};

type AssetListMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

type AssetListResponse = {
  items: AssetResponse[];
  meta: AssetListMeta;
};
```

DTOs de entrada:

```ts
class CreateAssetDto {
  organizationId?: string;        // UUID v4; obligatorio si la sesión activa es MSP; en sesión CLIENT se omite o debe coincidir con auth.orgId
  assignedUserId?: string | null; // UUID v4 opcional
  name: string;                   // requerido, 2..120 tras trim, sin \p{Cc}
  assetTag?: string | null;       // opcional, 1..64 tras trim().toUpperCase(), sin \p{Cc}
  category: AssetCategory;        // requerido
  status?: AssetStatus;           // opcional, por defecto ACTIVE
  brand?: string | null;          // opcional, 1..100 tras trim, sin \p{Cc}
  model?: string | null;          // opcional, 1..100 tras trim, sin \p{Cc}
  serialNumber?: string | null;   // opcional, 1..120 tras trim, sin \p{Cc}
  location?: string | null;       // opcional, 1..160 tras trim, sin \p{Cc}
  notes?: string | null;          // opcional, 1..2000 tras trim, sin \p{Cc} salvo \n/\r/\t
  specifications?: AssetSpecifications | null; // objeto plano validado estrictamente
}

class UpdateAssetDto {
  assignedUserId?: string | null;
  name?: string;
  assetTag?: string | null;
  category?: AssetCategory;
  status?: AssetStatus;
  brand?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  location?: string | null;
  notes?: string | null;
  specifications?: AssetSpecifications | null;
} // NO incluye organizationId (inmutable; rechazado con 400 por forbidNonWhitelisted). Exige al menos una propiedad presente.

class ListAssetsQueryDto {
  organizationId?: string;  // UUID v4 opcional
  category?: AssetCategory;
  status?: AssetStatus;
  assignedUserId?: string;  // UUID v4 opcional
  unassigned?: boolean;     // opcional; mutuamente excluyente con assignedUserId (400 si ambos se envían); transformación explícita, no conversión implícita
  search?: string;          // 1..100 tras trim ("" -> undefined), ILIKE escapado
  page?: number;            // por defecto 1, min 1
  limit?: number;           // por defecto 20, 1..100
}
```

Convenciones de DTOs y validaciones:
- Nunca se expone `deletedAt` en respuestas HTTP.
- En `CreateAssetDto`: cadenas opcionales enviadas como `""` o solo espacios tras `trim()` se normalizan a `null` antes de persistir (salvo `name`, que es obligatorio y debe tener `2..120` caracteres).
- En `UpdateAssetDto`: `name`, `category` y `status` enviados explícitamente como `null` se rechazan con `400 Bad Request` mediante validación segura sin `any`. Enviar `null` en campos anulables (`assignedUserId`, `assetTag`, `brand`, `model`, `serialNumber`, `location`, `notes`, `specifications`) limpia el campo a `NULL`; enviar `""` o solo espacios tras `trim()` en campos textuales anulables también normaliza a `null`.
- `assetTag` se normaliza con `trim().toUpperCase()`.
- `serialNumber`, `brand`, `model`, `location`, `name` y `notes` se normalizan con `trim()`.
- Validación estricta de `specifications`:
  - Debe ser un objeto plano no nulo (`typeof v === 'object' && !Array.isArray(v)`) o `null`.
  - Máximo 30 claves.
  - Cada clave (tras `trim()`, no vacía, longitud `1..64`, sin `\p{Cc}`): prohibidas `__proto__`, `constructor` y `prototype`; las claves normalizadas sin espacios extremos no deben duplicarse.
  - Cada valor debe ser exclusivamente `string` (máx. 500 caracteres sin `\p{Cc}`), `number` finito (`Number.isFinite`), `boolean` o `null`. Prohibidos objetos anidados y arrays.
  - Tamaño serializado UTF-8 (`Buffer.byteLength(JSON.stringify(normalized), 'utf8')`) menor o igual a `8192` bytes (8 KB).

## Contrato y reglas de negocio

### 1. Matriz de autorización y resolución de ámbito

Todos los endpoints de `/api/assets` exigen JWT válido (`JwtAuthGuard`, `TenantContextGuard`, `RolesGuard`).

- **`PLATFORM_ADMIN`:** acceso denegado (`403 Forbidden`) en todos los endpoints de `/api/assets`.
- **Roles permitidos por endpoint:**
  - `GET /api/assets` y `GET /api/assets/:id`: `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER`.
  - `POST /api/assets` y `PATCH /api/assets/:id`: `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN` (`CLIENT_USER` → `403 Forbidden`).
  - `DELETE /api/assets/:id`: exclusivamente `MSP_ADMIN` y `CLIENT_ADMIN` (`MSP_TECHNICIAN` y `CLIENT_USER` → `403 Forbidden`).

- **Resolución de organización en sesión `MSP` (`auth.orgId === auth.mspId`, roles `MSP_ADMIN` | `MSP_TECHNICIAN`):**
  - `POST /api/assets`: `organizationId` en body es **obligatorio** (`400 Bad Request` si falta). Debe corresponder a una organización existente con `deletedAt IS NULL`, `type = CLIENT` y `mspId = auth.mspId`. Si no existe o pertenece a otra MSP o es `MSP`, responde `404` (y registra `auth.cross_tenant_denied` si la organización existe fuera de ámbito). Si la `CLIENT` está `SUSPENDED`, responde `409 Conflict`.
  - `GET /api/assets`: si `organizationId` está ausente, consulta los activos de todas las `CLIENT` con `deletedAt IS NULL` y `mspId = auth.mspId` (incluyendo `CLIENT` `SUSPENDED`). Si `organizationId` está presente, valida que sea una `CLIENT` de su MSP (`404` + `auth.cross_tenant_denied` si existe fuera de ámbito).
  - `GET /api/assets/:id`, `PATCH /api/assets/:id`, `DELETE /api/assets/:id`: busca el activo por `id` incluyendo `withDeleted: true` para distinguir ausencia/eliminación de acceso cross-tenant:
    - Si no existe o `asset.deletedAt !== null`: responde `404` sin auditoría cross-tenant.
    - Si existe no eliminado y su organización no pertenece a `auth.mspId` (o no es `CLIENT`): responde `404` y registra `auth.cross_tenant_denied` (`entityType: 'Asset'`, `entityId: asset.id`).
    - En `PATCH` y `DELETE`, si la `CLIENT` del activo tiene `status === SUSPENDED`: responde `409 Conflict`.
    - En `GET`, si la `CLIENT` está `SUSPENDED`, la lectura está permitida.

- **Resolución de organización en sesión `CLIENT` (`auth.orgId !== auth.mspId`, roles `MSP_ADMIN` | `MSP_TECHNICIAN` | `CLIENT_ADMIN` | `CLIENT_USER`):**
  - La única organización operable es `auth.orgId` (ya revalidada como `CLIENT` `ACTIVE` y MSP `ACTIVE` por `TenantContextGuard`).
  - `POST /api/assets` y `GET /api/assets`: `organizationId` es opcional. Si el cliente envía un `organizationId` distinto de `auth.orgId`, responde `404` y registra `auth.cross_tenant_denied` **fuera de transacción**.
  - `GET /api/assets/:id`, `PATCH /api/assets/:id`, `DELETE /api/assets/:id`: si el activo existe con `deletedAt === null` pero `asset.organizationId !== auth.orgId`, responde `404` y registra `auth.cross_tenant_denied`; si no existe o ya está eliminado (`deletedAt !== null`), responde `404` sin auditoría.

### 2. Reglas de asignación (`assignedUserId`), estado (`status`) y unicidad (`assetTag`)

- **Asignación válida:** `assignedUserId` (cuando es no nulo) solo es válido si existe un `User` con `id = assignedUserId`, `deletedAt IS NULL`, `isActive = true` y una `Membership` con `userId = assignedUserId`, `organizationId = targetClientId`, `isActive = true`.
  - Si no cumple alguna de estas condiciones (usuario inexistente, eliminado, inactivo, sin membership o con membership inactiva en esa `CLIENT`), rechaza con `400 Bad Request` con mensaje uniforme (`"El usuario asignado no pertenece a la empresa cliente o no se encuentra activo"`), sin filtrar si el usuario pertenece a otro tenant.
  - Nota: un usuario con rol `MSP_ADMIN` o `MSP_TECHNICIAN` sin `Membership` directa activa en esa `CLIENT` no es asignable como poseedor del activo de la empresa cliente.
- **Consistencia `status` ↔ `assignedUserId`:**
  - En `POST /api/assets`: si `status` es `IN_STOCK` o `RETIRED` y `assignedUserId` es no nulo, responde `400 Bad Request`.
  - En `PATCH /api/assets/:id`:
    - `organizationId` es inmutable (`forbidNonWhitelisted` rechaza su envío en `UpdateAssetDto` con `400`).
    - Si `asset.status === AssetStatus.RETIRED` y `dto.status` intenta cambiarlo a `ACTIVE`, `IN_STOCK` o `IN_MAINTENANCE`, responde `409 Conflict` (`"Un activo en estado RETIRED no puede reactivarse"`).
    - Si el estado resultante (`dto.status ?? asset.status`) es `IN_STOCK` o `RETIRED`:
      - Si el payload incluye `assignedUserId` con valor string no nulo, responde `400 Bad Request` (`"Un activo en estado IN_STOCK o RETIRED no puede tener un usuario asignado"`).
      - Si el payload omite `assignedUserId` (`undefined`) o envía `null`, el servicio fija automáticamente `assignedUserId = null` en la misma transacción.
    - Si el estado resultante es `ACTIVE` o `IN_MAINTENANCE`, se respeta el `assignedUserId` actual salvo que `dto.assignedUserId` sea enviado explícitamente (UUID para asignar/reasignar, o `null` para desasignar).
- **Unicidad de `assetTag`:**
  - La columna `asset_tag` normalizada (`trim().toUpperCase()`) es única por `organization_id` entre activos con `deleted_at IS NULL` y `asset_tag IS NOT NULL`.
  - Ante colisión (detectada en pre-chequeo dentro de la transacción o mediante SQLSTATE `23505` en `uq_assets_organization_id_asset_tag`), responde `409 Conflict`.
  - Si un activo con cierto `assetTag` se elimina lógicamente (`DELETE`), ese mismo `assetTag` puede volver a utilizarse en un nuevo activo de la misma `CLIENT`.
- **Comportamiento `no-op` en `PATCH /api/assets/:id`:**
  - Si tras normalizar y calcular el estado resultante ningún campo de `Asset` cambia respecto al registro persistido, responde `200 OK` con `AssetResponse` sin ejecutar `save` ni registrar eventos en `AuditLog`.

### 3. Listado, filtros y búsqueda (`GET /api/assets`)

- Filtros soportados: `organizationId`, `category`, `status`, `assignedUserId`, `unassigned`, `search`, `page` (default `1`), `limit` (default `20`, máx `100`).
- `unassigned` debe transformarse explícitamente en `ListAssetsQueryDto` mediante `@Transform`; no debe depender de `enableImplicitConversion` ni de `@Type(() => Boolean)`, porque `Boolean("false") === true`. La transformación acepta únicamente `'true'` o `true` como `true`, y `'false'` o `false` como `false`; cualquier otro valor se deja en un estado que `@IsBoolean()` rechace con `400 Bad Request`.
- Si `assignedUserId` y `unassigned` vienen juntos en la query (`unassigned !== undefined && assignedUserId !== undefined`), responde `400 Bad Request`.
- Si `unassigned === true`, filtra `asset.assignedUserId IS NULL`; si `unassigned === false`, filtra `asset.assignedUserId IS NOT NULL`.
- `search` normaliza `""` o solo espacios a `undefined`, escapa `%`, `_` y `\` y aplica `ILIKE` sobre `asset.name`, `asset.assetTag`, `asset.serialNumber`, `asset.brand`, `asset.model` y `asset.location`.
- Orden determinístico: `asset.createdAt DESC, asset.id ASC`.
- Retorna `AssetListResponse` incluyendo `organization` y `assignedUser` resumidos (sin exponer activos con `deletedAt != null`).

### 4. Baja lógica (`DELETE /api/assets/:id`)

- Roles autorizados: `MSP_ADMIN` y `CLIENT_ADMIN`.
- Si el activo ya tenía `deletedAt !== null` o no existe, responde `404 Not Found` (sin auditoría cross-tenant).
- Si la `CLIENT` está `SUSPENDED`, responde `409 Conflict`.
- Dentro de la misma transacción:
  - Captura `previousStatus = asset.status` y `previousAssignedUserId = asset.assignedUserId`.
  - Si `asset.assignedUserId !== null`, limpia `asset.assignedUserId = null` para preservar consistencia referencial lógica sin alterar `status`.
  - Fija `asset.deletedAt = new Date()`.
  - Persiste y registra `asset.deleted` en `AuditLog` (`metadata` incluye `previousStatus`, `previousAssignedUserId`, `category` y `assetTag`).
- Responde `204 No Content`.

### 5. Auditoría obligatoria (`AuditLog`)

Todas las mutaciones exitosas emiten auditoría dentro de la misma transacción (`AuditService.record(..., manager)`):

- `asset.created` (`entityType: 'Asset'`, `entityId: asset.id`, `organizationId: asset.organizationId`): metadata `{ category, status, assetTag, assignedUserId }`.
- `asset.updated` (si cambió al menos un campo de datos generales: `name`, `assetTag`, `category`, `brand`, `model`, `serialNumber`, `location`, `notes`, `specifications`): metadata `{ changedFields }`.
- `asset.status_changed` (si cambió `status`): metadata `{ previousStatus, newStatus }`.
- `asset.assigned` (si `previousAssignedUserId === null && newAssignedUserId !== null`, o si cambió de un usuario a otro): metadata `{ previousAssignedUserId, newAssignedUserId }`.
- `asset.unassigned` (si `previousAssignedUserId !== null && newAssignedUserId === null`, ya sea por `PATCH` directo, cambio a `IN_STOCK`/`RETIRED`, o desasignación automática desde `UsersService`): metadata `{ previousAssignedUserId, reason }` (en `PATCH` directo: `'manual_unassign'` o `'status_transition'`; en `UsersService`: `'user_deleted'` o `'membership_deactivated'`).
- `asset.deleted`: metadata `{ previousStatus, previousAssignedUserId, category, assetTag }`.
- `auth.cross_tenant_denied` (fuera de transacción): al intentar consultar o mutar un recurso (`Organization` o `Asset`) perteneciente a otro tenant.

Si un `PATCH /api/assets/:id` combina cambios de datos, estado y asignación/desasignación, emite los eventos correspondientes en la misma transacción. En `no-op` no se emite auditoría.

### 6. Concurrencia e integración con SPEC 04 y SPEC 05

- **Esquema unificado de advisory locks (`acquireAdvisoryLocks`):**
  - `InventoryService.create`: adquiere `org:${clientId}` y, si `assignedUserId`, `user:${assignedUserId}`.
  - `InventoryService.update`: realiza una lectura inicial del activo para identificar `organizationId` y `previousAssignedUserId` candidatos; luego adquiere mediante `acquireAdvisoryLocks` el conjunto que incluye siempre `asset:${assetId}` y `org:${clientId}`, además de `user:${previousAssignedUserId}` si el activo estaba asignado y `user:${dto.assignedUserId}` si el payload envía un UUID no nulo. Las claves se deduplican y se entregan al helper, que aplica el orden global establecido. **Después de adquirir todos los locks y dentro de la transacción**, recarga el `Asset` desde la base de datos y usa exclusivamente ese registro actualizado para calcular el estado anterior, validar el estado resultante, determinar cambios y persistir; no puede calcular ni aplicar el PATCH sobre la entidad obtenida en la lectura inicial. También revalida existencia, ámbito y estado de CLIENT/MSP y, si hay nuevo `assignedUserId`, `User` + `Membership` activa. Si la recarga detecta que `organizationId` o `assignedUserId` cambiaron y el conjunto de locks adquirido ya no cubre los locks requeridos por el registro actual, debe abortar esa ejecución con el mecanismo de cambio de conjunto de locks/retry del proyecto, recalcular el conjunto y reintentar antes de modificar datos. Esto evita persistir una entidad stale o sobrescribir una desasignación concurrente realizada por `UsersService.remove`, incluso cuando el usuario tenga memberships en varias CLIENT del mismo MSP.
  - `InventoryService.remove`: adquiere `asset:${assetId}` y `org:${clientId}`.
  - Como `acquireAdvisoryLocks` ordena numéricamente las claves SHA-256 de 64 bits de forma global ascendente, el orden entre `UsersService` y `InventoryService` es siempre consistente y libre de deadlocks.

- **Extensión de `UsersService` (SPEC 05):**
  - En `DELETE /api/users/:id` (ya adquiere `org:${targetOrgId}`, `org:${mspId}`, `user:${targetUserId}`, `email:${normalizedEmail}`): dentro de la misma transacción, después de validar memberships y antes/junto con marcar `deletedAt`, buscar todos los `Asset` con `deletedAt IS NULL`, `assignedUserId = targetUserId` y `organizationId IN (:...inScopeOrgIds)`, actualizar `assignedUserId = null` **sin alterar `status`**, y registrar `asset.unassigned` en `AuditLog` por cada activo afectado (`reason: 'user_deleted'`, `organizationId: asset.organizationId`).
  - En `PATCH /api/users/:id/membership` cuando `isActive` pasa de `true` a `false` sobre una `CLIENT` (`targetOrg.type === OrganizationType.CLIENT`, que ya adquiere `org:${targetOrgId}`, `org:${mspId}`, `user:${targetUserId}`): dentro de la misma transacción, buscar todos los `Asset` con `deletedAt IS NULL`, `assignedUserId = targetUserId` y `organizationId = targetOrg.id`, actualizar `assignedUserId = null` **sin alterar `status`**, y registrar `asset.unassigned` en `AuditLog` por cada activo afectado (`reason: 'membership_deactivated'`, `organizationId: targetOrg.id`).
  - Efecto anti-carrera: `InventoryService` y `UsersService` compiten por `org:${clientId}` + `user:${userId}`. Ninguna asignación puede persistir con un usuario recién eliminado o con membership desactivada, y ningún activo recién asignado queda huérfano tras una baja o desactivación concurrente.

- **Extensión de `OrganizationsService` (SPEC 04):**
  - En `DELETE /api/organizations/:id` (tanto modo `PLATFORM` sobre `MSP` como modo `MSP` sobre `CLIENT`, que ya adquiere los advisory locks `org:${id}` sobre la organización y sus hijas): además de `assertNoActiveMemberships`, verificar en la misma transacción que no existan registros en `Asset` con `deletedAt IS NULL` para `reloadedOrgIds`. Si existe al menos un activo no eliminado, lanzar `409 Conflict` (`"No se puede eliminar la organización porque tiene activos de inventario no eliminados"`).

## Plan de implementación

> **Nota de política del repositorio:** No se crean archivos `*.controller.spec.ts` ni `*.dto.spec.ts`. Las pruebas unitarias cubren únicamente lógica crítica pura y la cobertura HTTP/persistencia/concurrencia se consolida en pruebas E2E. Los pasos siguientes no ejecutan suites automáticas intermedias; las verificaciones globales (`npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run test:e2e`, `npm run migration:show`) se validan al finalizar la implementación según los criterios de aceptación.

1. **Modelo de datos y migración SQL:** Agregar `AssetCategory` y `AssetStatus` en `backend/src/database/entities/enums.ts`; crear `backend/src/database/entities/asset.entity.ts`; agregar las relaciones inversas en `organization.entity.ts` y `user.entity.ts`; crear la migración `CreateAssets` en `backend/src/database/migrations/` con enums nativos, tabla `assets`, FKs `ON DELETE RESTRICT`, `CHECK` `assets_status_assigned_user_check`, índice único parcial `uq_assets_organization_id_asset_tag` e índices de consulta; registrar `Asset` y la migración en `database.module.ts` y `data-source.ts`; y actualizar `truncateAll` en `backend/test/helpers/test-db.ts` para incluir `assets`.
2. **Esqueleto del módulo `inventory`, errores y utilidades puras:** Crear `backend/src/modules/inventory/` con `inventory.constants.ts`, `inventory.errors.ts` (mapeo `23505`, `23514` y `isRetryableInventoryError`), `inventory-rules.ts` (normalización de campos, validación estricta de `specifications`, verificación de transiciones de `AssetStatus`, compatibilidad `status` ↔ `assignedUserId` y detección `no-op`) y registrar `InventoryModule` en `AppModule`.
3. **DTOs de entrada y salida:** Crear `dto/create-asset.dto.ts`, `dto/update-asset.dto.ts`, `dto/list-assets-query.dto.ts` y `dto/asset-response.dto.ts` en `backend/src/modules/inventory/dto/` con decoradores de `class-validator`, `class-transformer` y `@nestjs/swagger` (sin `organizationId` en `UpdateAssetDto` y con rechazo explícito de `null` en campos no anulables).
4. **Resolución de ámbito y servicio principal (`InventoryScopeService` e `InventoryService`):** Implementar `inventory-scope.service.ts` (resolución de ámbito MSP agregado vs CLIENT, `PLATFORM_ADMIN` denegado, lectura permitida en `CLIENT` `SUSPENDED` para `MSP_*`, `404` + `auth.cross_tenant_denied` fuera de ámbito) e `inventory.service.ts` (`create`, `findAll`, `findOne`, `update`, `remove`) con `acquireAdvisoryLocks`, `runWithTransactionRetry`, validación de `Membership` activa en `CLIENT` para `assignedUserId`, manejo de `23505` y auditoría transaccional de los 6 eventos `asset.*`.
5. **Controlador `/api/assets`:** Crear `inventory.controller.ts` exponiendo `POST /api/assets`, `GET /api/assets`, `GET /api/assets/:id`, `PATCH /api/assets/:id` y `DELETE /api/assets/:id` con `@Roles(...)`, `ParseUUIDPipe`, `@HttpCode(204)` en `DELETE` y documentación Swagger completa, sin acceso a repositorios ni `DataSource`.
6. **Integración transaccional con `UsersService` y `OrganizationsService`:** Importar `Asset` en `UsersModule` y `OrganizationsModule` (o inyectar repositorio `Asset` vía `TypeOrmModule.forFeature([..., Asset])`); extender `UsersService.remove` y `UsersService.updateMembership` (al desactivar membership en `CLIENT`) para desasignar activos no eliminados sin alterar `status` y auditar `asset.unassigned`; y extender `OrganizationsService.remove` para rechazar con `409` la baja de organizaciones con activos no eliminados.
7. **Pruebas unitarias críticas y E2E consolidadas:**
   - Unitarias críticas: `backend/src/modules/inventory/inventory-rules.spec.ts` (normalización, validación de `specifications` —límites de 30 claves, 8 KB, prototipos, anidamiento—, transiciones desde `RETIRED`, consistencia `status`/`assignedUserId`, detección `no-op`) y `backend/src/modules/inventory/inventory-scope.spec.ts` (matriz de roles, sesión MSP vs CLIENT, `CLIENT` `SUSPENDED` y cross-tenant).
   - E2E de restricciones SQL: ampliar `backend/test/database-constraints.e2e-spec.ts` validando `assets_status_assigned_user_check` (`23514`), `uq_assets_organization_id_asset_tag` (`23505` y reutilización tras `deleted_at`) y `ON DELETE RESTRICT` (`23503`).
   - E2E funcional de inventario: crear `backend/test/assets.e2e-spec.ts` cubriendo CRUD completo, listado agregado MSP y filtros (`organizationId`, `category`, `status`, `assignedUserId`, `unassigned=true`, `unassigned=false` —incluyendo `?unassigned=false`—, rechazo `400` para valores inválidos y combinación con `assignedUserId`, `search` escapado), permisos de los 5 roles (incluyendo `403` de `MSP_TECHNICIAN` en `DELETE` y solo lectura de `CLIENT_USER`), `CLIENT` `SUSPENDED` (`GET` permitido, mutaciones `409`), `RETIRED` terminal, auto-desasignación al pasar a `IN_STOCK`/`RETIRED`, `no-op`, `404` sin auditoría al repetir `DELETE` o consultar eliminado, `404` + `auth.cross_tenant_denied` entre tenants, desasignación automática en baja de usuario / desactivación de membership, y bloqueo `409` al eliminar `CLIENT`/`MSP` con activos vigentes.
   - E2E de concurrencia: crear `backend/test/assets-concurrency.e2e-spec.ts` cubriendo colisión concurrente de `assetTag` (`23505 -> 409`), asignación concurrente con desactivación de membership o baja de usuario (`assignedUserId` nunca queda apuntando a usuario inactivo/eliminado, sin deadlocks), y creación concurrente de activo con baja de `CLIENT`.
8. **Documentación final:** Actualizar `README.md` documentando los endpoints de `/api/assets`, los enums `AssetCategory`/`AssetStatus`, el comportamiento de desasignación automática y las nuevas restricciones de baja de `Organization`.

## Criterios de aceptación

- [ ] La migración SQL crea los enums `asset_category` y `asset_status`, la tabla `assets`, las FKs `ON DELETE RESTRICT`, el `CHECK` `assets_status_assigned_user_check` y el índice único parcial `uq_assets_organization_id_asset_tag` (`WHERE deleted_at IS NULL AND asset_tag IS NOT NULL`), y `npm run migration:show` no muestra migraciones pendientes.
- [ ] `PLATFORM_ADMIN` recibe `403` en todo `/api/assets`; `CLIENT_USER` puede listar y consultar activos de su `CLIENT` y recibe `403` en `POST`, `PATCH` y `DELETE`; `MSP_TECHNICIAN` puede operar `GET`, `POST` y `PATCH` y recibe `403` en `DELETE`.
- [ ] En sesión `MSP`, `POST /api/assets` exige `organizationId` de una `CLIENT` perteneciente a la MSP y `GET /api/assets` agrega todas las `CLIENT` de su MSP (incluidas `SUSPENDED`) permitiendo filtrar por `organizationId`; las mutaciones sobre `CLIENT` `SUSPENDED` responden `409`.
- [ ] En sesión `CLIENT`, enviar un `organizationId` diferente de `auth.orgId` en `POST` o `GET` responde `404` y registra `auth.cross_tenant_denied` fuera de transacción; `PATCH /api/assets/:id` rechaza `organizationId` en body con `400`.
- [ ] `assignedUserId` solo acepta usuarios activos (`isActive = true`, `deletedAt IS NULL`) con `Membership` activa en esa `CLIENT` específica, rechazando cualquier otro caso con `400` uniforme sin fuga entre tenants.
- [ ] `assetTag` se normaliza con `trim().toUpperCase()` y garantiza unicidad por `CLIENT` solo entre registros con `deletedAt IS NULL`; `serialNumber` se normaliza con `trim()` y es buscable vía `search` sin restricción de unicidad.
- [ ] `specifications` acepta únicamente objetos planos (`string | number | boolean | null`) de hasta 30 claves y 8 KB, rechazando arreglos, objetos anidados y claves de prototipo (`__proto__`, `constructor`, `prototype`).
- [ ] `RETIRED` es terminal (`409` al intentar salir de `RETIRED`); al pasar a `IN_STOCK` o `RETIRED` en `PATCH`, enviar `assignedUserId` no nulo devuelve `400` y omitirlo desasigna automáticamente (`assignedUserId = null`) emitiendo `asset.unassigned`.
- [ ] `PATCH /api/assets/:id` sin cambios efectivos responde `200 OK` como `no-op` sin `save` ni auditoría; cuando combina cambios de datos, estado y/o asignación emite los eventos correspondientes (`asset.updated`, `asset.status_changed`, `asset.assigned`, `asset.unassigned`) en la misma transacción.
- [ ] `DELETE /api/assets/:id` responde `204 No Content`, limpia `assignedUserId = null` si tenía asignación, fija `deletedAt` y registra `asset.deleted` con `previousAssignedUserId`; consultar o volver a eliminar el activo ya eliminado responde `404` sin `auth.cross_tenant_denied`.
- [ ] `DELETE /api/users/:id` y `PATCH /api/users/:id/membership` (al desactivar en `CLIENT`) desasignan automáticamente los activos no eliminados del usuario sin alterar su `status` y auditan `asset.unassigned` en la misma transacción, serializados con `acquireAdvisoryLocks` (`org`, `user`, `asset`) sin deadlocks.
- [ ] `DELETE /api/organizations/:id` rechaza con `409 Conflict` si alguna organización objetivo posee activos no eliminados (`deletedAt IS NULL`).
- [ ] No existen archivos `*.controller.spec.ts` ni `*.dto.spec.ts` en `backend/src/modules/inventory/`.
- [ ] `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run test:e2e` (incluidos `database-constraints.e2e-spec.ts`, `assets.e2e-spec.ts` y `assets-concurrency.e2e-spec.ts`) y `npm run migration:show` pasan sin errores contra `nexoit_test`.

## Decisiones tomadas y descartadas

- **Sí:** `Asset` único con `specifications` en `jsonb` validado estrictamente en lugar de subtablas por categoría (EAV/polimórfico). Mantiene migración simple y consultas rápidas sin perder flexibilidad para atributos técnicos variables.
- **No:** Tablas separadas `AssetAssignmentHistory` o `AssetCategory` configurable. Se pospone; `AuditLog` cubre la trazabilidad de cambios y un enum nativo acota el MVP.
- **Sí:** `assignedUserId` exclusivo para usuarios con `Membership` activa en la `CLIENT` propietaria del activo. Refleja posesión real dentro de la empresa cliente y simplifica la autorización y las desasignaciones por baja de membership.
- **No:** Permitir asignar activos de una `CLIENT` a usuarios externos de la `MSP` sin membership en esa `CLIENT`.
- **Sí:** Auto-desasignar (`assignedUserId = null`, sin cambiar `status`) en baja de usuario o desactivación de membership en `CLIENT`, en lugar de bloquear con `409`. Evita fricción operativa cuando un empleado deja la empresa cliente y preserva consistencia con `assets_status_assigned_user_check`.
- **No:** Bloquear con `409` la baja de un usuario que tiene activos asignados.
- **Sí:** Bloquear con `409` la baja de una `CLIENT` si conserva activos no eliminados (`deletedAt IS NULL`). Evita activos huérfanos o inaccesibles y es simétrico con el bloqueo por memberships activas de SPEC 04.
- **No:** Eliminar activos en cascada al eliminar una `CLIENT`.
- **Sí:** `DELETE /api/assets/:id` exclusivo para `MSP_ADMIN` y `CLIENT_ADMIN`, y `CLIENT_USER` con lectura de todo el inventario de su `CLIENT`. Separa operación técnica diaria (`MSP_TECHNICIAN`) de eliminación de activos y permite a usuarios cliente consultar el equipamiento disponible.
- **No:** Habilitar `DELETE` a `MSP_TECHNICIAN` o restringir `CLIENT_USER` únicamente a sus activos asignados.

## Riesgos identificados

| Riesgo | Mitigación |
| --- | --- |
| Condición de carrera entre asignación de activo y baja/desactivación del usuario | Adquisición ordenada globalmente de `org:${clientId}`, `user:${userId}` y `asset:${assetId}` con `acquireAdvisoryLocks` + revalidación transaccional de `Membership` activa. |
| Colisión concurrente de `assetTag` tras reutilizar un código de un activo eliminado | Índice único parcial `WHERE deleted_at IS NULL AND asset_tag IS NOT NULL` + captura defensiva de SQLSTATE `23505 -> 409`. |
| Inconsistencia entre `status` (`IN_STOCK`/`RETIRED`) y `assignedUserId` por bugs o escrituras directas | Validación en servicio (auto-desasignación explícita o rechazo `400`) respaldada por el `CHECK` SQL `assets_status_assigned_user_check`. |
| `specifications` `jsonb` usado para payloads pesados o prototype pollution | Validación estricta en `inventory-rules.ts`: objeto plano sin anidamiento/arrays, máx. 30 claves y 8 KB, rechazo de `__proto__`/`constructor`/`prototype`. |
| Fallo en `truncateAll` de tests E2E por FK `ON DELETE RESTRICT` hacia `users`/`organizations` | Actualizar `backend/test/helpers/test-db.ts` agregando `assets` al inicio del `TRUNCATE TABLE`. |

## Lo que **no** está en esta spec

- Software, licencias, suscripciones o activos de la propia organización `MSP`.
- Tabla separada de historial de asignaciones o restauración de activos eliminados.
- Integración de activos con tickets (Spec 07), mantenimiento (Spec 08) o dashboard (Spec 09).
- Importación/exportación masiva, adjuntos, códigos QR o vistas en `frontend/`.
