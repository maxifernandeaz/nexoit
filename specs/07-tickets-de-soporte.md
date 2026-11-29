# SPEC 07 — Tickets de soporte

> **Estado:** Implemented
> **Depende de:** SPEC 01, SPEC 02, SPEC 03, SPEC 04, SPEC 05, SPEC 06
> **Fecha:** 2026-11-28
> **Objetivo:** Implementar en el backend el módulo de tickets de soporte (`/api/tickets`), las entidades `Ticket` y `TicketComment` con su migración SQL versionada, numeración secuencial por MSP y la integración transaccional con activos, usuarios y organizaciones.

## Historial de cambios

- **v1 (2026-11-28):** Versión inicial.
- **v2 (2026-11-28):** Hace inmutable `requesterId` tras la creación (se elimina de `UpdateTicketDto`), define matriz explícita de transiciones de estado para `MSP_*` y `CLIENT_*`, fija orden `createdAt DESC, id DESC` en `GET /api/tickets`, generaliza la desasignación en `UsersService` independientemente de `actorRole`, precisa roles elegibles de `requesterId` (`CLIENT_ADMIN`, `CLIENT_USER`), agrega `CHECK` `tickets_msp_org_distinct_check`, alinea `TicketResponse` omitiendo `mspId` frente a SPEC 06 y explicita carga `withDeleted: true` para relaciones históricas (`User`, `Asset`).
- **v3 (2026-11-28):** Acota `TicketUserSummary` a `{ id, fullName }` (sin `email`) para todos los roles en `createdBy`, `requester`, `assignedTo` y `TicketComment.author` por mínimo privilegio y uniformidad de contrato; aprobación de la spec (`Approved`).

## Por qué existe esta spec

La Spec 01 delimitó el módulo `tickets` como "solicitudes con estado y asignación dentro del ámbito MSP/cliente" y fijó la matriz base de los cinco roles. La Spec 06 implementó el inventario físico (`/api/assets`) y dejó explícitamente diferida a esta spec la relación entre tickets y activos.

Sin esta spec no existe soporte para registrar incidentes o solicitudes de clientes, asignarlos a técnicos de la MSP, llevar una conversación pública e interna, controlar su ciclo de vida ni alimentar los futuros KPIs del dashboard operativo (Spec 09). Esta spec materializa las entidades `Ticket` y `TicketComment`, su migración SQL pura, los endpoints `/api/tickets` y `/api/tickets/:id/comments`, y las extensiones transaccionales en `UsersService` y `OrganizationsService`.

## Alcance

**Incluido:**

- Entidades `Ticket` (`tickets`) y `TicketComment` (`ticket_comments`), enums nativos de PostgreSQL `TicketStatus` (`ticket_status`), `TicketPriority` (`ticket_priority`) y `TicketCategory` (`ticket_category`), relaciones inversas en `Organization`, `User` y `Asset`, y nueva migración SQL versionada (`CreateTickets`) registrada en `DatabaseModule` y `data-source.ts`.
- Restricciones e índices SQL versionados: `CHECK` `tickets_ticket_number_check`, `tickets_closed_at_status_check` y `tickets_msp_org_distinct_check` (`msp_id <> organization_id`), índices únicos `uq_tickets_msp_id_ticket_number` y `uq_tickets_msp_id_code`, FKs con `ON DELETE RESTRICT` e índices de consulta.
- Módulo `tickets` en `backend/src/modules/tickets/` registrado en `AppModule` con endpoints:
  - `POST /api/tickets`
  - `GET /api/tickets`
  - `GET /api/tickets/:id`
  - `PATCH /api/tickets/:id`
  - `DELETE /api/tickets/:id`
  - `GET /api/tickets/:id/comments`
  - `POST /api/tickets/:id/comments`
- Numeración secuencial independiente por MSP (`ticketNumber` incremental desde `1` y `code` con formato `TKT-0001`, sin reutilización tras baja lógica), serializada bajo lock `org:${mspId}`.
- Separación entre creador (`createdByUserId`, siempre `auth.userId`) y solicitante (`requesterId`, miembro activo de la `CLIENT` con rol `CLIENT_ADMIN` o `CLIENT_USER`, anulable cuando lo abre la MSP sin solicitante específico e inmutable tras `POST`).
- Aislamiento multi-tenant y autorización por rol:
  - `PLATFORM_ADMIN`: `403` en todo `/api/tickets`.
  - `MSP_ADMIN` y `MSP_TECHNICIAN` en sesión `MSP`: listado agregado de todas las `CLIENT` de su MSP (filtrable por `organizationId`), lectura permitida en `CLIENT` `SUSPENDED`, mutaciones `409` en `SUSPENDED`.
  - `MSP_ADMIN` y `MSP_TECHNICIAN` en sesión `CLIENT`: operación acotada a `auth.orgId`.
  - `MSP_ADMIN` único autorizado para `DELETE /api/tickets/:id` (`403` para `MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER`).
  - `CLIENT_ADMIN`: ve, crea y comenta (solo comentarios públicos) sobre todos los tickets de su `CLIENT`; mediante `PATCH` únicamente puede confirmar cierre (`RESOLVED → CLOSED`) o reabrir (`RESOLVED → OPEN`).
  - `CLIENT_USER`: ve, crea y comenta (solo comentarios públicos) únicamente sobre los tickets de su `CLIENT` donde `requesterId === auth.userId` (no accede a tickets con `requesterId = null` ni de otros usuarios); mediante `PATCH` únicamente puede confirmar cierre (`RESOLVED → CLOSED`) o reabrir (`RESOLVED → OPEN`) sus propios tickets.
- Ciclo de vida de 5 estados (`OPEN`, `IN_PROGRESS`, `WAITING_CLIENT`, `RESOLVED`, `CLOSED`), con `CLOSED` estrictamente terminal para todos los roles (`409` en cualquier `PATCH` y en `POST /comments`).
- Comentarios `append-only` (`TicketComment`) con notas internas (`isInternal: true`) visibles y creables exclusivamente por `MSP_ADMIN` y `MSP_TECHNICIAN`; comentar nunca modifica el estado del ticket.
- Vinculación opcional de 0 o 1 activo (`assetId`) perteneciente a la misma `CLIENT` con `deletedAt IS NULL`; `DELETE /api/assets/:id` sigue permitido conservando el vínculo histórico en `Ticket`.
- Extensión en `UsersService` (baja de usuario en `DELETE /api/users/:id` y desactivación de `Membership` en `MSP` en `PATCH /api/users/:id/membership`) para desasignar `assignedToId = null` en tickets no eliminados y no cerrados (`deletedAt IS NULL` y `status <> CLOSED`), sin alterar `status`, conservando intactos `requesterId`, `createdByUserId` y `TicketComment.authorUserId`, y auditando `ticket.unassigned` en la misma transacción.
- Extensión en `OrganizationsService` (`DELETE /api/organizations/:id`) para bloquear con `409 Conflict` la baja de una `CLIENT` (o `MSP` con hijas) que posea tickets con `deletedAt IS NULL`.
- Serialización de concurrencia con `acquireAdvisoryLocks` (`org:${mspId}`, `org:${clientId}`, `ticket:${id}`, `user:${id}`, `asset:${id}`) y `runWithTransactionRetry`.
- Auditoría obligatoria en `AuditLog` (`ticket.created`, `ticket.updated`, `ticket.status_changed`, `ticket.assigned`, `ticket.unassigned`, `ticket.comment_added`, `ticket.deleted` y `auth.cross_tenant_denied`).
- Actualización de `backend/test/helpers/test-db.ts` (`truncateAll`), documentación Swagger y `README.md`.
- Pruebas siguiendo la política del proyecto: sin archivos `*.controller.spec.ts` ni `*.dto.spec.ts`; unitarias críticas de reglas puras y ámbito, más suite E2E y concurrencia contra `nexoit_test`.

**Fuera del alcance (specs futuras):**

- Adjuntos, archivos binarios, capturas o enlaces firmados en tickets o comentarios.
- SLAs, tiempos objetivo de respuesta/resolución, escalamientos automáticos o notificaciones por correo/webhook.
- Múltiples activos por ticket (tabla N:M `ticket_assets`), subtareas, etiquetas libres, watchers/CC o fusión de tickets.
- Edición o borrado de comentarios (`TicketComment` es estrictamente `append-only`).
- Reapertura de tickets en estado `CLOSED` o restauración de tickets con baja lógica (`deletedAt != null`).
- Relación con mantenimiento preventivo (Spec 08) o métricas agregadas del dashboard operativo (Spec 09).
- Consulta y filtrado de `AuditLog` (Spec 10).
- Frontend en `frontend/`.

## Decisiones heredadas que no se reabren

- Toda columna física usa `snake_case` con `name` explícito, texto `text`, timestamps `timestamptz(3)`, UUID v4 con `gen_random_uuid()` y enums nativos de PostgreSQL (`enumName`).
- `synchronize: false` obligatorio; las migraciones SQL puras e inmutables son la única fuente de verdad de tablas, índices y `CHECK` constraints (`@Index` y `@Check` en entidades son solo documentales).
- `Ticket` usa `@DeleteDateColumn` (`deleted_at`); las consultas operativas omiten por defecto `deleted_at IS NOT NULL` (`withDeleted: false`), salvo al resolver relaciones históricas (`createdBy`, `requester`, `assignedTo`, `asset` y `author` en comentarios), que se cargan con `withDeleted: true` manteniendo explícito `ticket.deleted_at IS NULL`.
- Los controladores nunca inyectan `DataSource`, `EntityManager` ni repositorios.
- Prohibido `any`, `throw new Error()` para errores HTTP/negocio y exposición de detalles internos de base de datos.
- Recurso fuera de ámbito del tenant responde `404`, no `403`, y registra `auth.cross_tenant_denied`.
- Denegación por rol o propiedad dentro del mismo tenant autorizado (por ejemplo `CLIENT_USER` consultando un ticket de otro usuario de su misma `CLIENT`, o `CLIENT_*` intentando ver/crear nota interna o asignar técnico) responde `403 Forbidden` sin `auth.cross_tenant_denied`.
- Toda consulta a repositorios o `QueryBuilder` filtra por ámbito de organización (`organizationId` o conjunto de `CLIENT` pertenecientes a `mspId` cuando la sesión activa es `MSP`).
- `AuditLog.metadata` jamás incluye contraseñas, hashes, tokens ni claves prohibidas por `AuditService`.

## Modelo de datos

### 1. Nuevos enums de dominio

En `backend/src/database/entities/enums.ts`:

```ts
export enum TicketStatus {
  OPEN = 'OPEN',
  IN_PROGRESS = 'IN_PROGRESS',
  WAITING_CLIENT = 'WAITING_CLIENT',
  RESOLVED = 'RESOLVED',
  CLOSED = 'CLOSED',
}

export enum TicketPriority {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  URGENT = 'URGENT',
}

export enum TicketCategory {
  HARDWARE = 'HARDWARE',
  SOFTWARE = 'SOFTWARE',
  NETWORK = 'NETWORK',
  ACCESS = 'ACCESS',
  OTHER = 'OTHER',
}
```

### 2. Nueva entidad `Ticket` (`tickets`)

En `backend/src/database/entities/ticket.entity.ts`:

- `id`: `uuid`, PK, `default: () => 'gen_random_uuid()'`.
- `mspId` (`msp_id`): `uuid`, NOT NULL, `ManyToOne(() => Organization, { onDelete: 'RESTRICT' })`.
- `organizationId` (`organization_id`): `uuid`, NOT NULL, `ManyToOne(() => Organization, { onDelete: 'RESTRICT' })`.
- `ticketNumber` (`ticket_number`): `integer`, NOT NULL.
- `code` (`code`): `text`, NOT NULL.
- `title` (`title`): `text`, NOT NULL.
- `description` (`description`): `text`, NOT NULL.
- `status` (`status`): enum `TicketStatus` (`enumName: 'ticket_status'`), NOT NULL, default `TicketStatus.OPEN`.
- `priority` (`priority`): enum `TicketPriority` (`enumName: 'ticket_priority'`), NOT NULL, default `TicketPriority.MEDIUM`.
- `category` (`category`): enum `TicketCategory` (`enumName: 'ticket_category'`), NOT NULL.
- `createdByUserId` (`created_by_user_id`): `uuid`, NOT NULL, `ManyToOne(() => User, { onDelete: 'RESTRICT' })`.
- `requesterId` (`requester_id`): `uuid`, NULLABLE, `ManyToOne(() => User, { nullable: true, onDelete: 'RESTRICT' })`.
- `assignedToId` (`assigned_to_id`): `uuid`, NULLABLE, `ManyToOne(() => User, { nullable: true, onDelete: 'RESTRICT' })`.
- `assetId` (`asset_id`): `uuid`, NULLABLE, `ManyToOne(() => Asset, { nullable: true, onDelete: 'RESTRICT' })`.
- `resolvedAt` (`resolved_at`): `timestamptz(3)`, NULLABLE.
- `closedAt` (`closed_at`): `timestamptz(3)`, NULLABLE.
- `deletedAt` (`deleted_at`): `timestamptz(3)`, NULLABLE (`@DeleteDateColumn`).
- `createdAt` (`created_at`): `timestamptz(3)`, NOT NULL (`@CreateDateColumn`).
- `updatedAt` (`updated_at`): `timestamptz(3)`, NOT NULL (`@UpdateDateColumn`).

### 3. Nueva entidad `TicketComment` (`ticket_comments`)

En `backend/src/database/entities/ticket-comment.entity.ts`:

- `id`: `uuid`, PK, `default: () => 'gen_random_uuid()'`.
- `ticketId` (`ticket_id`): `uuid`, NOT NULL, `ManyToOne(() => Ticket, (ticket) => ticket.comments, { onDelete: 'RESTRICT' })`.
- `organizationId` (`organization_id`): `uuid`, NOT NULL, `ManyToOne(() => Organization, { onDelete: 'RESTRICT' })`.
- `authorUserId` (`author_user_id`): `uuid`, NOT NULL, `ManyToOne(() => User, { onDelete: 'RESTRICT' })`.
- `body` (`body`): `text`, NOT NULL.
- `isInternal` (`is_internal`): `boolean`, NOT NULL, default `false`.
- `createdAt` (`created_at`): `timestamptz(3)`, NOT NULL (`@CreateDateColumn`).

Nota: `TicketComment` es estrictamente `append-only`; no tiene `updatedAt` ni `deletedAt`.

Relaciones inversas documentales:

- En `Organization` (`organization.entity.ts`): `tickets: Relation<Ticket[]>` (`@OneToMany(() => Ticket, (ticket) => ticket.organization)`).
- En `User` (`user.entity.ts`): `createdTickets`, `requestedTickets`, `assignedTickets` y `ticketComments`.
- En `Asset` (`asset.entity.ts`): `tickets: Relation<Ticket[]>` (`@OneToMany(() => Ticket, (ticket) => ticket.asset)`).

### 4. Restricciones e índices SQL versionados

La migración `CreateTickets` crea los enums `public.ticket_status`, `public.ticket_priority` y `public.ticket_category`, las tablas `tickets` y `ticket_comments`, y las siguientes restricciones e índices:

```sql
ALTER TABLE "tickets"
  ADD CONSTRAINT "FK_tickets_msp_id"
  FOREIGN KEY ("msp_id") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "tickets"
  ADD CONSTRAINT "FK_tickets_organization_id"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "tickets"
  ADD CONSTRAINT "FK_tickets_created_by_user_id"
  FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "tickets"
  ADD CONSTRAINT "FK_tickets_requester_id"
  FOREIGN KEY ("requester_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "tickets"
  ADD CONSTRAINT "FK_tickets_assigned_to_id"
  FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "tickets"
  ADD CONSTRAINT "FK_tickets_asset_id"
  FOREIGN KEY ("asset_id") REFERENCES "assets"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "ticket_comments"
  ADD CONSTRAINT "FK_ticket_comments_ticket_id"
  FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "ticket_comments"
  ADD CONSTRAINT "FK_ticket_comments_organization_id"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "ticket_comments"
  ADD CONSTRAINT "FK_ticket_comments_author_user_id"
  FOREIGN KEY ("author_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "tickets"
  ADD CONSTRAINT "tickets_ticket_number_check"
  CHECK ("ticket_number" >= 1);

ALTER TABLE "tickets"
  ADD CONSTRAINT "tickets_closed_at_status_check"
  CHECK (
    ("status" = 'CLOSED' AND "closed_at" IS NOT NULL)
    OR ("status" <> 'CLOSED' AND "closed_at" IS NULL)
  );

ALTER TABLE "tickets"
  ADD CONSTRAINT "tickets_msp_org_distinct_check"
  CHECK ("msp_id" <> "organization_id");

CREATE UNIQUE INDEX "uq_tickets_msp_id_ticket_number"
  ON "tickets" ("msp_id", "ticket_number");

CREATE UNIQUE INDEX "uq_tickets_msp_id_code"
  ON "tickets" ("msp_id", "code");

CREATE INDEX "idx_tickets_msp_id_status" ON "tickets" ("msp_id", "status");
CREATE INDEX "idx_tickets_organization_id_status" ON "tickets" ("organization_id", "status");
CREATE INDEX "idx_tickets_organization_id_created_at" ON "tickets" ("organization_id", "created_at");
CREATE INDEX "idx_tickets_assigned_to_id" ON "tickets" ("assigned_to_id");
CREATE INDEX "idx_tickets_requester_id" ON "tickets" ("requester_id");
CREATE INDEX "idx_tickets_asset_id" ON "tickets" ("asset_id");
CREATE INDEX "idx_ticket_comments_ticket_id_created_at" ON "ticket_comments" ("ticket_id", "created_at");
CREATE INDEX "idx_ticket_comments_organization_id" ON "ticket_comments" ("organization_id");
```

Invariantes SQL:
- `uq_tickets_msp_id_ticket_number` y `uq_tickets_msp_id_code` cubren todas las filas (incluidas las eliminadas lógicamente con `deleted_at IS NOT NULL`) para garantizar que un número `TKT-XXXX` jamás se reutiliza dentro de la misma MSP.
- `tickets_closed_at_status_check` garantiza consistencia entre `status = CLOSED` y `closed_at`.
- `tickets_msp_org_distinct_check` refuerza localmente en `tickets` (sin alterar tablas de SPECs 04 o 06) que `msp_id` y `organization_id` nunca coincidan, impidiendo persistir un ticket directamente sobre una organización `MSP`.

### 5. Contratos HTTP y DTOs

Tipos de respuesta:

```ts
type TicketOrganizationSummary = {
  id: string;
  name: string;
  slug: string;
  status: OrganizationStatus;
};

type TicketUserSummary = {
  id: string;
  fullName: string;
};

type TicketAssetSummary = {
  id: string;
  name: string;
  assetTag: string | null;
  category: AssetCategory;
  status: AssetStatus;
};

type TicketResponse = {
  id: string;
  organizationId: string;
  organization: TicketOrganizationSummary;
  ticketNumber: number;
  code: string;
  title: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  category: TicketCategory;
  createdByUserId: string;
  createdBy: TicketUserSummary;
  requesterId: string | null;
  requester: TicketUserSummary | null;
  assignedToId: string | null;
  assignedTo: TicketUserSummary | null;
  assetId: string | null;
  asset: TicketAssetSummary | null;
  resolvedAt: string | null; // ISO 8601
  closedAt: string | null;   // ISO 8601
  createdAt: string;         // ISO 8601
  updatedAt: string;         // ISO 8601
};

type TicketListMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

type TicketListResponse = {
  items: TicketResponse[];
  meta: TicketListMeta;
};

type TicketCommentResponse = {
  id: string;
  ticketId: string;
  organizationId: string;
  authorUserId: string;
  author: TicketUserSummary;
  body: string;
  isInternal: boolean;
  createdAt: string; // ISO 8601
};

type TicketCommentListResponse = {
  items: TicketCommentResponse[];
  meta: TicketListMeta;
};
```

DTOs de entrada:

```ts
class CreateTicketDto {
  organizationId?: string;        // UUID v4; obligatorio si la sesión activa es MSP; en sesión CLIENT se omite o debe coincidir con auth.orgId
  title: string;                  // requerido, 3..160 tras trim, sin \p{Cc}
  description: string;            // requerido, 1..5000 tras trim, sin \p{Cc} salvo \n/\r/\t
  priority?: TicketPriority;      // opcional, default MEDIUM
  category: TicketCategory;       // requerido
  requesterId?: string | null;    // UUID v4 opcional; solo permitido en sesión MSP_* (403 si lo envía CLIENT_*)
  assignedToId?: string | null;   // UUID v4 opcional; solo permitido en sesión MSP_* (403 si lo envía CLIENT_*)
  assetId?: string | null;        // UUID v4 opcional
}

class UpdateTicketDto {
  title?: string;                 // 3..160 tras trim, sin \p{Cc}; solo MSP_*
  description?: string;           // 1..5000 tras trim, sin \p{Cc} salvo \n/\r/\t; solo MSP_*
  priority?: TicketPriority;      // solo MSP_*
  category?: TicketCategory;      // solo MSP_*
  status?: TicketStatus;          // MSP_*: según matriz explícita de transiciones; CLIENT_*: solo RESOLVED -> CLOSED | OPEN
  assignedToId?: string | null;   // solo MSP_*
  assetId?: string | null;        // solo MSP_*
} // NO incluye organizationId, mspId, ticketNumber, code ni requesterId (inmutables; forbidNonWhitelisted -> 400). Exige al menos una propiedad presente.

class ListTicketsQueryDto {
  organizationId?: string;        // UUID v4 opcional
  status?: TicketStatus;
  priority?: TicketPriority;
  category?: TicketCategory;
  assignedToId?: string;          // UUID v4 opcional
  unassigned?: boolean;           // transformación booleana estricta; mutuamente excluyente con assignedToId (400 si ambos)
  requesterId?: string;           // UUID v4 opcional
  assetId?: string;               // UUID v4 opcional
  search?: string;                // 1..100 tras trim ("" -> undefined), ILIKE escapado sobre code, title y description
  page?: number;                  // default 1, min 1
  limit?: number;                 // default 20, 1..100
}

class CreateTicketCommentDto {
  body: string;                   // requerido, 1..5000 tras trim, sin \p{Cc} salvo \n/\r/\t
  isInternal?: boolean;           // opcional, default false; true prohibido con 403 para CLIENT_*
}

class ListTicketCommentsQueryDto {
  page?: number;                  // default 1, min 1
  limit?: number;                 // default 20, 1..100
}
```

Convenciones de DTOs y validaciones:
- Nunca se expone `deletedAt` ni el campo interno `mspId` en `TicketResponse` (alineado con `AssetResponseDto` de SPEC 06; `mspId` permanece en la entidad para aislamiento, numeración secuencial por MSP y consultas agregadas).
- `TicketUserSummary` expone exclusivamente `{ id, fullName }` (sin `email`) de manera uniforme para todos los roles en `createdBy`, `requester`, `assignedTo` y `TicketComment.author`, evitando exponer correos internos del staff MSP a usuarios `CLIENT_*` y manteniendo un contrato HTTP/Swagger único sin campos condicionales ni exposición de `passwordHash`, `sessionVersion`, `platformRole`, `isActive` o `deletedAt`.
- En `UpdateTicketDto`, enviar `null` explícito en campos no anulables (`title`, `description`, `priority`, `category`, `status`) se rechaza con `400 Bad Request` sin usar `any`. Enviar `null` en campos anulables (`assignedToId`, `assetId`) limpia la relación a `NULL`.
- `unassigned` en `ListTicketsQueryDto` usa transformación `@Transform` estricta (`'true'`/`true` -> `true`, `'false'`/`false` -> `false`, cualquier otro valor rechazado con `400`), exactamente como en `ListAssetsQueryDto`.
- `isInternal` en `CreateTicketCommentDto` usa la misma transformación booleana estricta para evitar conversiones implícitas engañosas.
- El `code` del ticket se genera exclusivamente en backend como `` `TKT-${String(ticketNumber).padStart(4, '0')}` ``.

## Contrato y reglas de negocio

### 1. Matriz de autorización y resolución de ámbito

Todos los endpoints de `/api/tickets` exigen JWT válido (`JwtAuthGuard`, `TenantContextGuard`, `RolesGuard`).

- **`PLATFORM_ADMIN`:** acceso denegado (`403 Forbidden`) en todos los endpoints de `/api/tickets`.
- **Roles permitidos por endpoint (control fino de campos en servicio):**
  - `POST /api/tickets`, `GET /api/tickets`, `GET /api/tickets/:id`, `PATCH /api/tickets/:id`, `GET /api/tickets/:id/comments`, `POST /api/tickets/:id/comments`: `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER`.
  - `DELETE /api/tickets/:id`: exclusivamente `MSP_ADMIN` (`MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER` → `403 Forbidden`).

- **Resolución de ámbito en sesión `MSP` (`auth.orgId === auth.mspId`, roles `MSP_ADMIN` | `MSP_TECHNICIAN`):**
  - `POST /api/tickets`: `organizationId` obligatorio (`400` si falta). Debe ser una `CLIENT` con `deletedAt IS NULL` y `mspId = auth.mspId` (`404` + `auth.cross_tenant_denied` si existe fuera de ámbito; `404` si no existe o es `MSP`). Si la `CLIENT` está `SUSPENDED`, responde `409 Conflict`.
  - `GET /api/tickets`: si `organizationId` está ausente, agrega tickets de todas las `CLIENT` de `auth.mspId` (incluidas `SUSPENDED`). Si `organizationId` está presente, valida pertenencia a `auth.mspId` (`404` + `auth.cross_tenant_denied` si fuera de ámbito). Orden determinístico: `ticket.createdAt DESC, ticket.id DESC`.
  - `GET /api/tickets/:id`, `PATCH /api/tickets/:id`, `DELETE /api/tickets/:id`, `GET /api/tickets/:id/comments`, `POST /api/tickets/:id/comments`: busca el ticket por `id` con `withDeleted: true`:
    - Si no existe o `ticket.deletedAt !== null`: responde `404` sin auditoría cross-tenant.
    - Si existe no eliminado y `ticket.mspId !== auth.mspId`: responde `404` y registra `auth.cross_tenant_denied` (`entityType: 'Ticket'`, `entityId: ticket.id`).
    - En mutaciones (`PATCH`, `DELETE`, `POST /comments`), si la `CLIENT` del ticket está `SUSPENDED`: responde `409 Conflict`.
    - En lecturas (`GET /api/tickets/:id`, `GET /api/tickets/:id/comments`), si la `CLIENT` está `SUSPENDED`, la lectura está permitida.

- **Carga de relaciones históricas con `@DeleteDateColumn`:**
  - En `GET /api/tickets`, `GET /api/tickets/:id` y las respuestas de `POST`/`PATCH`, el root `Ticket` filtra obligatoriamente `ticket.deletedAt IS NULL`, mientras que sus relaciones `createdBy`, `requester`, `assignedTo`, `asset` y `organization` se cargan con `withDeleted: true` en el `QueryBuilder` (en TypeORM, habilitando `.withDeleted()` acompañado siempre de la cláusula explícita `AND ticket.deletedAt IS NULL`). De este modo, si un `User` o un `Asset` fue dado de baja lógica posteriormente, `TicketResponse` conserva sus resúmenes históricos sin romperse ni devolver `null` en `createdBy`.

- **Resolución de ámbito en sesión `CLIENT` (`auth.orgId !== auth.mspId`, roles `MSP_ADMIN` | `MSP_TECHNICIAN` | `CLIENT_ADMIN` | `CLIENT_USER`):**
  - La única organización operable es `auth.orgId` (revalidada como `CLIENT` `ACTIVE` y MSP `ACTIVE` por `TenantContextGuard`).
  - `POST /api/tickets` y `GET /api/tickets`: `organizationId` es opcional; si difiere de `auth.orgId`, responde `404` y registra `auth.cross_tenant_denied` fuera de transacción. Orden determinístico en `GET /api/tickets`: `ticket.createdAt DESC, ticket.id DESC`.
  - Endpoints por `:id`: si el ticket existe no eliminado con `ticket.organizationId !== auth.orgId`, responde `404` y registra `auth.cross_tenant_denied`; si no existe o tiene `deletedAt !== null`, responde `404` sin auditoría.
  - **Restricción de visibilidad de `CLIENT_USER`:**
    - En `GET /api/tickets`: filtra obligatoriamente `ticket.requesterId = auth.userId`. Si `CLIENT_USER` envía `requesterId` distinto de `auth.userId` en query, responde `403 Forbidden`.
    - En `GET /api/tickets/:id`, `PATCH /api/tickets/:id`, `GET /api/tickets/:id/comments` y `POST /api/tickets/:id/comments`: si el ticket pertenece a su `CLIENT` pero `ticket.requesterId !== auth.userId` (incluyendo cuando `requesterId === null`), responde `403 Forbidden` (sin auditoría cross-tenant).

### 2. Creación de tickets (`POST /api/tickets`)

- `createdByUserId` se fija siempre a `auth.userId`.
- `status` inicial es siempre `TicketStatus.OPEN`, con `resolvedAt = null` y `closedAt = null`.
- **Reglas de `requesterId`:**
  - `requesterId` se define únicamente en `POST /api/tickets` y es inmutable a partir de entonces.
  - Si `actorRole` es `CLIENT_ADMIN` o `CLIENT_USER`: enviar `requesterId` en el body (incluso con su propio UUID o `null`) responde `403 Forbidden`. El servicio fija `requesterId = auth.userId`.
  - Si `actorRole` es `MSP_ADMIN` o `MSP_TECHNICIAN`: `requesterId` es opcional. Si se omite o es `null`, queda `requesterId = null`. Si se envía un UUID, valida que exista un `User` con `deletedAt IS NULL`, `isActive = true` y `Membership` con `userId = requesterId`, `organizationId = targetClient.id`, `isActive = true` y `role IN ('CLIENT_ADMIN', 'CLIENT_USER')` (roles válidos de `CLIENT` según SPEC 05); en caso contrario responde `400 Bad Request` uniforme (`"El usuario solicitante no pertenece a la empresa cliente o no se encuentra activo"`). Un usuario con rol `MSP_ADMIN` o `MSP_TECHNICIAN` sin membership directa activa en esa `CLIENT` no es elegible como `requesterId`.
- **Reglas de `assignedToId`:**
  - Si `actorRole` es `CLIENT_ADMIN` o `CLIENT_USER` y el body incluye `assignedToId` (incluso `null`), responde `403 Forbidden`.
  - Si `actorRole` es `MSP_ADMIN` o `MSP_TECHNICIAN` y `assignedToId` es un UUID no nulo, valida que exista un `User` con `deletedAt IS NULL`, `isActive = true` y `Membership` activa con `role IN ('MSP_ADMIN', 'MSP_TECHNICIAN')` en `targetClient.mspId`; en caso contrario responde `400 Bad Request` uniforme (`"El técnico asignado no pertenece al MSP o no se encuentra activo"`).
- **Reglas de `assetId`:**
  - Si `assetId` es un UUID no nulo, valida que exista un `Asset` con `id = assetId`, `deletedAt IS NULL` y `organizationId = targetClient.id`. Si no existe, está eliminado o pertenece a otra organización, responde `400 Bad Request` uniforme (`"El activo indicado no pertenece a la empresa cliente o no se encuentra disponible"`), sin filtrar existencia en otro tenant.
- **Generación de `ticketNumber` y `code`:**
  - Bajo lock `org:${mspId}` (y revalidado en transacción), calcula `MAX(ticket_number) + 1` incluyendo tickets con `deleted_at IS NOT NULL` (`withDeleted: true`) para `mspId = targetClient.mspId`, empezando en `1`.
  - Genera `code = "TKT-" + String(ticketNumber).padStart(4, "0")`.
- Emite auditoría `ticket.created` (y `ticket.assigned` adicional si se creó ya con `assignedToId !== null`) en la misma transacción.

### 3. Ciclo de vida, transiciones y edición (`PATCH /api/tickets/:id`)

- Si la `CLIENT` está `SUSPENDED`, responde `409 Conflict`.
- Si `actorRole === Role.CLIENT_USER` y `ticket.requesterId !== auth.userId`, responde `403 Forbidden`.
- **Inmutabilidad de `requesterId`, `organizationId`, `mspId`, `ticketNumber` y `code`:** `UpdateTicketDto` no declara ninguno de estos campos; su envío es rechazado con `400 Bad Request` por `forbidNonWhitelisted`.
- **Bloqueo terminal de `CLOSED`:** si `ticket.status === TicketStatus.CLOSED`, **cualquier** `PATCH /api/tickets/:id` (independientemente del rol, incluido `MSP_ADMIN`, y del payload) responde `409 Conflict` (`"Un ticket en estado CLOSED no puede modificarse"`).
- **Matriz explícita de transiciones de estado (`status`):**
  - Para `MSP_ADMIN` y `MSP_TECHNICIAN` (cuando `ticket.status !== CLOSED`):
    - Desde `OPEN`: permitidas `OPEN` (`no-op` si no hay otros cambios), `IN_PROGRESS`, `WAITING_CLIENT`, `RESOLVED`, `CLOSED`.
    - Desde `IN_PROGRESS`: permitidas `IN_PROGRESS`, `OPEN`, `WAITING_CLIENT`, `RESOLVED`, `CLOSED`.
    - Desde `WAITING_CLIENT`: permitidas `WAITING_CLIENT`, `OPEN`, `IN_PROGRESS`, `RESOLVED`, `CLOSED`.
    - Desde `RESOLVED`: permitidas `RESOLVED`, `OPEN`, `IN_PROGRESS`, `WAITING_CLIENT`, `CLOSED`.
    - Desde `CLOSED`: **ninguna** permitida; prohibidas todas (`409 Conflict`).
  - Para `CLIENT_ADMIN` y `CLIENT_USER`:
    - Si `ticket.status === CLOSED`: prohibida toda transición (`409 Conflict`).
    - Si el payload incluye cualquier campo distinto de `status` (`title`, `description`, `priority`, `category`, `assignedToId`, `assetId`): responde `403 Forbidden`.
    - Si `dto.status` no es `TicketStatus.CLOSED` ni `TicketStatus.OPEN` (por ejemplo `IN_PROGRESS`, `WAITING_CLIENT`, `RESOLVED`): responde `403 Forbidden`.
    - Desde `RESOLVED`: permitidas únicamente `RESOLVED → CLOSED` (confirmar cierre) y `RESOLVED → OPEN` (reabrir).
    - Desde `OPEN`, `IN_PROGRESS` o `WAITING_CLIENT`: prohibidas todas las transiciones para roles `CLIENT_*` (`409 Conflict`, `"El cliente solo puede confirmar el cierre o reabrir un ticket en estado RESOLVED"`).
- **Edición de campos por rol (cuando `ticket.status !== CLOSED`):**
  - `MSP_ADMIN` y `MSP_TECHNICIAN`: pueden modificar `title`, `description`, `priority`, `category`, `assignedToId`, `assetId` y `status` (según la matriz anterior). Validan `assignedToId` y `assetId` con las mismas reglas que `POST` cuando cambian respecto al valor actual.
  - `CLIENT_ADMIN` y `CLIENT_USER`: no pueden modificar campos distintos de `status` (`403 Forbidden`).
- **Timestamps `resolvedAt` y `closedAt`:**
  - Al transicionar hacia `RESOLVED`: fija `resolvedAt = now` y `closedAt = null`.
  - Al transicionar desde `RESOLVED` hacia `OPEN`, `IN_PROGRESS` o `WAITING_CLIENT`: limpia `resolvedAt = null` y `closedAt = null`.
  - Al transicionar hacia `CLOSED`: fija `closedAt = now` (conservando `resolvedAt` si venía de `RESOLVED`, o dejándolo `null` si se cerró directamente desde otro estado).
- **Comportamiento `no-op`:** si tras normalizar y comparar contra el registro recargado bajo lock no cambia ningún campo de `Ticket`, responde `200 OK` con `TicketResponse` sin ejecutar `save` ni registrar eventos en `AuditLog`.
- **Auditoría combinada:** según los cambios efectivos, registra en la misma transacción `ticket.updated` (si cambió al menos uno de `title`, `description`, `priority`, `category`, `assetId`), `ticket.status_changed`, `ticket.assigned` y/o `ticket.unassigned`.

### 4. Comentarios (`GET` y `POST /api/tickets/:id/comments`)

- `TicketComment` es estrictamente `append-only` (no existen endpoints `PATCH` ni `DELETE` de comentarios).
- **`GET /api/tickets/:id/comments`:**
  - Aplica las mismas reglas de ámbito y visibilidad de `GET /api/tickets/:id` (`404` fuera de ámbito, `403` para `CLIENT_USER` en ticket ajeno, lectura permitida para `MSP_*` en `CLIENT` `SUSPENDED`).
  - Cuando `actorRole` es `CLIENT_ADMIN` o `CLIENT_USER`, filtra `isInternal = false`. Cuando es `MSP_ADMIN` o `MSP_TECHNICIAN`, retorna comentarios públicos e internos.
  - Carga la relación `author` con `withDeleted: true` (verificando previamente que el `Ticket` padre tenga `deletedAt IS NULL`) para preservar `TicketCommentResponse` aunque el autor haya sido dado de baja lógica.
  - Orden determinístico: `comment.createdAt ASC, comment.id ASC`.
- **`POST /api/tickets/:id/comments`:**
  - Valida ámbito, propiedad (`CLIENT_USER` solo si `ticket.requesterId === auth.userId` -> `403` si no), y que `CLIENT` esté `ACTIVE` (`409` si `SUSPENDED`).
  - Si `ticket.status === TicketStatus.CLOSED`, responde `409 Conflict` (`"No se pueden agregar comentarios a un ticket cerrado"`).
  - Si `isInternal === true` y `actorRole` es `CLIENT_ADMIN` o `CLIENT_USER`, responde `403 Forbidden` (`"Solo el personal del MSP puede crear notas internas"`).
  - Comentar **nunca** modifica `ticket.status` ni otros campos del ticket.
  - Persiste `TicketComment` (`authorUserId = auth.userId`, `organizationId = ticket.organizationId`) y registra `ticket.comment_added` en `AuditLog` dentro de la misma transacción.

### 5. Baja lógica (`DELETE /api/tickets/:id`)

- Roles autorizados: exclusivamente `MSP_ADMIN` (`403` para cualquier otro rol).
- Si el ticket no existe o ya tiene `deletedAt !== null`, responde `404 Not Found` sin auditoría cross-tenant.
- Si pertenece a otra MSP, responde `404 Not Found` y registra `auth.cross_tenant_denied`.
- Si la `CLIENT` está `SUSPENDED`, responde `409 Conflict`.
- Permitido independientemente del `status` del ticket (incluido `CLOSED`).
- Dentro de la misma transacción (`acquireAdvisoryLocks` sobre `org:${mspId}`, `org:${clientId}`, `ticket:${ticketId}`):
  - Fija `ticket.deletedAt = new Date()` sin modificar `status`, `assignedToId`, `requesterId`, `createdByUserId` ni los `TicketComment` históricos.
  - Registra `ticket.deleted` en `AuditLog` (`metadata: { code, previousStatus, assignedToId, requesterId }`).
- Responde `204 No Content`.

### 6. Auditoría obligatoria (`AuditLog`)

Todas las mutaciones exitosas emiten auditoría dentro de la misma transacción (`AuditService.record(..., manager)`):

- `ticket.created` (`entityType: 'Ticket'`, `entityId: ticket.id`, `organizationId: ticket.organizationId`): metadata `{ code, priority, category, status, requesterId, assignedToId, assetId }`.
- `ticket.updated` (si cambió al menos uno de `title`, `description`, `priority`, `category`, `assetId`): metadata `{ code, changedFields }`.
- `ticket.status_changed` (si cambió `status`): metadata `{ code, previousStatus, newStatus }`.
- `ticket.assigned` (si `assignedToId` pasó de `null` a un usuario o cambió de técnico): metadata `{ code, previousAssignedToId, newAssignedToId }`.
- `ticket.unassigned` (si `assignedToId` pasó de un usuario a `null` por `PATCH` o automáticamente desde `UsersService`): metadata `{ code, previousAssignedToId, reason }` (`'manual_unassign'` en `PATCH`, `'user_deleted'` o `'membership_deactivated'` en `UsersService`).
- `ticket.comment_added` (`entityType: 'Ticket'`, `entityId: ticket.id`, `organizationId: ticket.organizationId`): metadata `{ code, commentId, isInternal }`.
- `ticket.deleted`: metadata `{ code, previousStatus, assignedToId, requesterId }`.
- `auth.cross_tenant_denied` (fuera de transacción): al intentar consultar o mutar una `Organization` o `Ticket` fuera de ámbito.

### 7. Concurrencia e integración con SPEC 04, SPEC 05 y SPEC 06

- **Esquema unificado de advisory locks (`acquireAdvisoryLocks`):**
  - `TicketsService.create`: adquiere `org:${mspId}`, `org:${clientId}` y, si existen, `user:${requesterId}`, `user:${assignedToId}`, `asset:${assetId}`.
  - `TicketsService.update`: realiza una lectura inicial para identificar `mspId`, `organizationId`, `assignedToId` y `assetId` candidatos; luego adquiere el conjunto deduplicado con `ticket:${ticketId}`, `org:${mspId}`, `org:${clientId}`, los `user:${id}` anterior y nuevo candidatos de `assignedToId`, y el `asset:${id}` nuevo si aplica. Dentro de la transacción, **después de adquirir los locks**, recarga el `Ticket` desde base de datos, revalida ámbito y `CLIENT` `ACTIVE`, verifica que el conjunto de locks adquirido cubra los IDs reales recargados (si cambiaron, lanza `LockSetChangedError` para reintentar), revalida `assignedToId`/`assetId` nuevos, calcula el diff y persiste.
  - `TicketsService.remove`: adquiere `org:${mspId}`, `org:${clientId}`, `ticket:${ticketId}`.
  - `TicketsService.addComment`: adquiere `org:${mspId}`, `org:${clientId}`, `ticket:${ticketId}`.

- **Extensión de `UsersService` (SPEC 05):**
  - Se conservan intactos `requesterId`, `createdByUserId` y `TicketComment.authorUserId` ante baja o desactivación de usuarios para preservar la integridad histórica del soporte.
  - La desasignación de tickets se determina exclusivamente por los cambios de acceso MSP persistidos en la transacción, sin depender del `actorRole` que ejecute la operación (cubriendo `MSP_ADMIN` y cualquier otro rol administrativo habilitado sobre memberships/usuarios de una `MSP`):
    - En `DELETE /api/users/:id` (que ya adquiere `org:${targetOrgId}`, `org:${mspId}`, `user:${targetUserId}`, `email:${normalizedEmail}`): dentro de la misma transacción, si `mspId !== null` y `inScopeOrgIds.has(mspId)` (es decir, el ámbito de baja alcanza la organización `MSP` del usuario, sea porque `targetOrg` es la propia `MSP` o una de sus `CLIENT` gestionada por un actor con alcance MSP), buscar todos los `Ticket` con `deletedAt IS NULL`, `mspId = mspId`, `assignedToId = targetUserId` y `status <> TicketStatus.CLOSED`; actualizar `assignedToId = null` **sin alterar `status`**, y registrar `ticket.unassigned` (`reason: 'user_deleted'`, `organizationId: ticket.organizationId`) por cada ticket afectado.
    - En `PATCH /api/users/:id/membership` cuando `targetOrg.type === OrganizationType.MSP` y `isActive` pasa de `true` a `false` (que ya adquiere `org:${targetOrg.id}` y `user:${targetUserId}`): dentro de la misma transacción, buscar todos los `Ticket` con `deletedAt IS NULL`, `mspId = targetOrg.id`, `assignedToId = targetUserId` y `status <> TicketStatus.CLOSED`; actualizar `assignedToId = null` **sin alterar `status`**, y registrar `ticket.unassigned` (`reason: 'membership_deactivated'`, `organizationId: ticket.organizationId`) por cada ticket afectado.
    - En cambios de `role` dentro de una `MSP` (`MSP_ADMIN ↔ MSP_TECHNICIAN`) manteniendo `isActive = true`, el usuario conserva acceso operativo al MSP y no se desasigna.
  - En tickets en estado `CLOSED`, `assignedToId` **no** se limpia (se preserva como registro histórico).

- **Extensión de `OrganizationsService` (SPEC 04):**
  - En `DELETE /api/organizations/:id` (tanto modo `PLATFORM` sobre `MSP` como modo `MSP` sobre `CLIENT`, que ya adquiere los locks `org:${id}` sobre la organización y sus hijas): además de `assertNoActiveMemberships` y `assertNoNonDeletedAssets`, verificar en la misma transacción que no existan registros en `Ticket` con `deletedAt IS NULL` para `reloadedOrgIds` (`organizationId IN (:...orgIds)` o `mspId IN (:...orgIds)`). Si existe al menos un ticket no eliminado, lanzar `409 Conflict` (`"No se puede eliminar la organización porque tiene tickets asociados no eliminados"`).

- **Relación con `InventoryService` (SPEC 06):**
  - `DELETE /api/assets/:id` sigue permitido aunque el activo esté referenciado en `Ticket.assetId`, ya que la baja de `Asset` es lógica (`deletedAt`) y preserva la integridad de `FK_tickets_asset_id` (`ON DELETE RESTRICT`) y el historial del ticket. No se permite vincular un `Asset` con `deletedAt !== null` al crear o editar un ticket (`400 Bad Request`).

## Plan de implementación

> **Nota de política del repositorio:** No se crean archivos `*.controller.spec.ts` ni `*.dto.spec.ts`. Las pruebas unitarias cubren únicamente lógica crítica pura y resolución de ámbito; la cobertura HTTP/persistencia/concurrencia se consolida en pruebas E2E contra `nexoit_test`.

1. **Modelo de datos y migración SQL:** Agregar `TicketStatus`, `TicketPriority` y `TicketCategory` en `backend/src/database/entities/enums.ts`; crear `ticket.entity.ts` y `ticket-comment.entity.ts` en `backend/src/database/entities/`; agregar relaciones inversas en `organization.entity.ts`, `user.entity.ts` y `asset.entity.ts`; crear la migración `CreateTickets` en `backend/src/database/migrations/` con enums nativos, tablas `tickets` y `ticket_comments`, FKs `ON DELETE RESTRICT`, `CHECK` `tickets_ticket_number_check`, `tickets_closed_at_status_check` y `tickets_msp_org_distinct_check`, índices únicos `uq_tickets_msp_id_ticket_number` y `uq_tickets_msp_id_code` e índices de consulta; registrar entidades y migración en `database.module.ts` y `data-source.ts`; actualizar `truncateAll` en `backend/test/helpers/test-db.ts` agregando `ticket_comments, tickets` al inicio del `TRUNCATE TABLE`.
2. **Esqueleto del módulo `tickets`, constantes, errores y reglas puras:** Crear `backend/src/modules/tickets/` con `tickets.constants.ts`, `tickets.errors.ts` (`LockSetChangedError`, `isRetryableTicketError`, mapeo `23505`/`23514`), `tickets-rules.ts` (normalización de textos, generación de `code` `TKT-XXXX`, matriz explícita de transiciones/permisos de `PATCH`, cálculo de `resolvedAt`/`closedAt`, detección `no-op`) y registrar `TicketsModule` en `AppModule`.
3. **DTOs de entrada y salida:** Crear `dto/create-ticket.dto.ts`, `dto/update-ticket.dto.ts` (sin `requesterId`, `organizationId`, `mspId`, `ticketNumber` ni `code`), `dto/list-tickets-query.dto.ts`, `dto/ticket-response.dto.ts` (sin `mspId` ni `deletedAt`, alineado con `AssetResponseDto`), `dto/create-ticket-comment.dto.ts`, `dto/list-ticket-comments-query.dto.ts` y `dto/ticket-comment-response.dto.ts` con validación estricta, `@Transform` booleano explícito en `unassigned` e `isInternal`, rechazo de `null` en campos no anulables y documentación Swagger.
4. **Resolución de ámbito (`TicketsScopeService`) y servicio principal (`TicketsService`):** Implementar `tickets-scope.service.ts` (sesión `MSP` agregada vs `CLIENT`, `PLATFORM_ADMIN` denegado, lectura en `CLIENT` `SUSPENDED` para `MSP_*`, `CLIENT_USER` restringido a `requesterId === auth.userId`, distinción `404` + `auth.cross_tenant_denied` vs `403` intra-tenant) y `tickets.service.ts` (`create`, `findAll` con orden `createdAt DESC, id DESC`, `findOne`, `update`, `remove`, `listComments`, `addComment`) con locks ordenados, recarga transaccional, numeración por MSP, carga de relaciones históricas (`createdBy`, `requester`, `assignedTo`, `asset`, `author`) con `withDeleted: true` manteniendo `ticket.deletedAt IS NULL`, filtrado de notas internas para `CLIENT_*` y auditoría transaccional.
5. **Controlador `/api/tickets`:** Crear `tickets.controller.ts` exponiendo los 7 endpoints con `@Roles(...)`, `ParseUUIDPipe`, `@HttpCode(204)` en `DELETE` y Swagger completo, sin acceso directo a repositorios ni `DataSource`.
6. **Integración transaccional con `UsersService` y `OrganizationsService`:** Importar `Ticket` en `UsersModule` y `OrganizationsModule`; extender `UsersService.remove` (`mspId !== null && inScopeOrgIds.has(mspId)`) y `UsersService.updateMembership` (`targetOrg.type === OrganizationType.MSP` y desactivación de `isActive`) para desasignar `assignedToId = null` en tickets no eliminados y no cerrados independientemente del `actorRole`, auditando `ticket.unassigned` y preservando `requesterId`, `createdByUserId` y `TicketComment.authorUserId`; extender `OrganizationsService.remove` para rechazar con `409` la baja de organizaciones con tickets no eliminados.
7. **Pruebas unitarias críticas y E2E consolidadas:**
   - Unitarias críticas: `backend/src/modules/tickets/tickets-rules.spec.ts` (formato `TKT-XXXX`, matriz explícita de transiciones y permisos de `PATCH` por rol, bloqueo terminal de `CLOSED`, `resolvedAt`/`closedAt`, detección `no-op`) y `backend/src/modules/tickets/tickets-scope.spec.ts` (sesión `MSP` vs `CLIENT`, `CLIENT` `SUSPENDED`, visibilidad `CLIENT_USER`, `404` cross-tenant vs `403` intra-tenant).
   - E2E de restricciones SQL: ampliar `backend/test/database-constraints.e2e-spec.ts` validando `tickets_ticket_number_check`, `tickets_closed_at_status_check`, `tickets_msp_org_distinct_check`, `uq_tickets_msp_id_ticket_number`, `uq_tickets_msp_id_code` y `ON DELETE RESTRICT`.
   - E2E funcional de tickets: crear `backend/test/tickets.e2e-spec.ts` cubriendo CRUD completo, orden determinístico `createdAt DESC, id DESC`, numeración secuencial independiente entre dos MSPs (sin reutilizar tras `DELETE`), separación `createdByUserId`/`requesterId` (inmutabilidad de `requesterId` en `PATCH` -> `400`, roles `CLIENT_ADMIN`/`CLIENT_USER` válidos en `requesterId`, `403` si `CLIENT_*` envía `requesterId` o `assignedToId`), vinculación con `Asset`, preservación de resúmenes históricos en `TicketResponse` y `TicketCommentResponse` tras baja lógica de `User` y `Asset`, flujo de los 5 estados y matriz de transiciones, `RESOLVED → CLOSED`/`OPEN` por `CLIENT_*`, bloqueo `409` en `CLOSED` para `PATCH` y `POST /comments`, notas internas (`isInternal`) visibles solo para `MSP_*`, visibilidad de `CLIENT_USER` limitada a sus propios tickets, `CLIENT` `SUSPENDED`, `404` + `auth.cross_tenant_denied` entre tenants, desasignación automática de `assignedToId` en baja/desactivación de técnico MSP (preservando `CLOSED`, `requesterId`, `createdByUserId` y comentarios) y bloqueo `409` al eliminar `CLIENT`/`MSP` con tickets vigentes.
   - E2E de concurrencia: crear `backend/test/tickets-concurrency.e2e-spec.ts` cubriendo creación concurrente de tickets en la misma MSP sin colisión de `ticketNumber`/`code`, asignación concurrente con baja/desactivación del técnico MSP sin deadlocks ni asignaciones huérfanas, y creación concurrente de ticket con baja de `CLIENT`.
8. **Documentación final:** Actualizar `README.md` con los endpoints de `/api/tickets`, enums de tickets, reglas de numeración, visibilidad y restricciones de baja en `Users`/`Organizations`.

## Criterios de aceptación

- [x] La migración SQL crea `ticket_status`, `ticket_priority`, `ticket_category`, `tickets` y `ticket_comments`, FKs `ON DELETE RESTRICT`, los `CHECK` `tickets_ticket_number_check`, `tickets_closed_at_status_check` y `tickets_msp_org_distinct_check`, y los índices únicos `uq_tickets_msp_id_ticket_number` y `uq_tickets_msp_id_code`, dejando `npm run migration:show` sin pendientes.
- [x] `PLATFORM_ADMIN` recibe `403` en todo `/api/tickets`; `DELETE /api/tickets/:id` está habilitado únicamente para `MSP_ADMIN` (`403` para `MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER`) y es permitido en cualquier estado (incluido `CLOSED`) como baja lógica.
- [x] La numeración `ticketNumber` y `code` (`TKT-0001`, `TKT-0002`, ...) es independiente por MSP y no reutiliza números tras `DELETE /api/tickets/:id`; `GET /api/tickets` ordena de forma determinística por `createdAt DESC, id DESC`.
- [x] `TicketResponse` omite `mspId` y `deletedAt`, y `TicketUserSummary` expone únicamente `{ id, fullName }` (sin `email`) de forma uniforme en `createdBy`, `requester`, `assignedTo` y `TicketComment.author`; dichas relaciones históricas y `asset` se cargan con `withDeleted: true` manteniendo `ticket.deletedAt IS NULL`, de modo que las respuestas siguen intactas tras la baja lógica de usuarios o activos.
- [x] En sesión `CLIENT_*`, enviar `requesterId` o `assignedToId` en `POST /api/tickets` responde `403`; en sesión `MSP_*`, `requesterId` omitido guarda `null`, `requesterId` con UUID valida `Membership` activa con rol `CLIENT_ADMIN` o `CLIENT_USER` en esa `CLIENT` (`400`), y `assignedToId` valida `Membership` activa `MSP_ADMIN`/`MSP_TECHNICIAN` en la MSP dueña (`400`). En `PATCH /api/tickets/:id`, `requesterId` es inmutable y su envío se rechaza con `400`.
- [x] `CLIENT_USER` solo puede listar, consultar, editar (`RESOLVED → CLOSED|OPEN`) y comentar tickets de su `CLIENT` donde `requesterId === auth.userId`; intentos sobre otros tickets de su `CLIENT` responden `403`, y sobre tickets de otro tenant responden `404` + `auth.cross_tenant_denied`.
- [x] Las transiciones de estado cumplen la matriz explícita por rol: `CLIENT_ADMIN` y `CLIENT_USER` solo pueden enviar `PATCH` con `{ status: 'CLOSED' | 'OPEN' }` cuando el ticket está en `RESOLVED` (`403` si envían otros campos u otros estados; `409` si no está en `RESOLVED`), y `MSP_*` opera las transiciones permitidas desde `OPEN`, `IN_PROGRESS`, `WAITING_CLIENT` y `RESOLVED`.
- [x] En estado `CLOSED`, cualquier `PATCH /api/tickets/:id` y cualquier `POST /api/tickets/:id/comments` (para todos los roles, incluido `MSP_ADMIN`) responde `409 Conflict`.
- [x] `TicketComment` es `append-only`; notas con `isInternal = true` devuelven `403` si las crea un usuario `CLIENT_*` y se excluyen de `GET /api/tickets/:id/comments` para `CLIENT_ADMIN` y `CLIENT_USER`.
- [x] Vincular un `assetId` exige que pertenezca a la misma `CLIENT` y tenga `deletedAt IS NULL` (`400` en caso contrario); eliminar lógicamente ese `Asset` mediante `DELETE /api/assets/:id` sigue permitido conservando el vínculo histórico en `Ticket`.
- [x] `DELETE /api/users/:id` (cuando `mspId !== null && inScopeOrgIds.has(mspId)`) y `PATCH /api/users/:id/membership` (al desactivar `isActive` en una `MSP`) desasignan automáticamente `assignedToId = null` solo en tickets con `deletedAt IS NULL` y `status <> CLOSED` sin alterar `status`, auditan `ticket.unassigned`, y conservan intactos `assignedToId` en `CLOSED`, `requesterId`, `createdByUserId` y `TicketComment.authorUserId`.
- [x] `DELETE /api/organizations/:id` rechaza con `409 Conflict` si alguna organización objetivo posee tickets con `deletedAt IS NULL`.
- [x] No existen archivos `*.controller.spec.ts` ni `*.dto.spec.ts` en `backend/src/modules/tickets/`.
- [x] `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run test:e2e` (incluidos `database-constraints.e2e-spec.ts`, `tickets.e2e-spec.ts` y `tickets-concurrency.e2e-spec.ts`) y `npm run migration:show` pasan sin errores contra `nexoit_test`.

## Decisiones tomadas y descartadas

- **Sí:** Numeración `ticketNumber` + `code` (`TKT-XXXX`) secuencial por `mspId` bajo lock `org:${mspId}` y unicidad sobre todas las filas (incluidas las eliminadas). Evita filtrar volumen entre MSPs y preserva trazabilidad humana sin colisiones.
- **No:** Secuencia global compartida entre MSPs o reutilización de números de tickets eliminados.
- **Sí:** `CHECK` local `tickets_msp_org_distinct_check` (`msp_id <> organization_id`) en `tickets` y omisión de `mspId` en `TicketResponse`. Refuerza en SQL que un ticket no pertenezca a una `MSP` sin tocar tablas de SPECs 04/06 y mantiene `TicketResponse` coherente con `AssetResponseDto`.
- **No:** Modificar `organizations` o `assets` con claves foráneas compuestas redundantes o exponer `mspId` en la respuesta HTTP del ticket.
- **Sí:** `TicketUserSummary` uniforme con `{ id, fullName }` (sin `email`) en `createdBy`, `requester`, `assignedTo` y `TicketComment.author` para todos los roles. Aplica mínimo privilegio al no exponer correos internos del staff MSP a usuarios `CLIENT_*`, evita `JOIN`s adicionales contra `memberships` y conserva un contrato OpenAPI/Swagger único sin campos condicionales.
- **No:** Incluir `email` en `TicketUserSummary` o condicionar la forma del DTO según el rol del lector.
- **Sí:** `Ticket` + `TicketComment` con `isInternal` en la misma spec y comportamiento `append-only`. Cubre la operación completa entre técnico y cliente sin requerir migraciones posteriores para notas internas.
- **No:** Diferir comentarios a una spec futura o habilitar edición/borrado de comentarios ya publicados.
- **Sí:** Separar `createdByUserId` (`NOT NULL`) de `requesterId` (`NULLABLE`, inmutable tras `POST` y acotado a roles `CLIENT_ADMIN`/`CLIENT_USER`) y restringir `CLIENT_USER` a `requesterId === auth.userId`. Refleja fielmente tickets abiertos por el MSP sin reasignaciones históricas confusas y mantiene privacidad entre usuarios finales.
- **No:** Permitir mutar `requesterId` en `PATCH` o exponer todos los tickets de la empresa a cualquier `CLIENT_USER`.
- **Sí:** Cargar relaciones históricas (`createdBy`, `requester`, `assignedTo`, `asset`, `author`) con `withDeleted: true` manteniendo explícito `ticket.deletedAt IS NULL`. Garantiza que la baja lógica de un usuario o activo no rompa ni vacíe respuestas de tickets existentes.
- **No:** Dejar que TypeORM filtre `deleted_at IS NULL` sobre relaciones históricas en `QueryBuilder`.
- **Sí:** Estado `CLOSED` estrictamente terminal para todos los roles (incluyendo `MSP_ADMIN`) y `PATCH` de cliente acotado a confirmar o reabrir `RESOLVED`. Mantiene un ciclo de vida predecible para futuros KPIs (Spec 09) y evita mutaciones tardías sobre tickets cerrados.
- **No:** Reapertura desde `CLOSED` o edición de campos descriptivos por usuarios cliente tras crear el ticket.
- **Sí:** Permitir `DELETE /api/tickets/:id` (soft delete solo `MSP_ADMIN`) en cualquier estado y permitir `DELETE /api/assets/:id` manteniendo el vínculo histórico. Evita bloqueos operativos sin perder integridad referencial.
- **No:** Bloquear la baja de un activo por tener tickets asociados o permitir borrado físico de tickets.
- **Sí:** Auto-desasignar solo `assignedToId = null` en tickets abiertos/no cerrados cuando se pierde acceso a la `MSP` (evaluado por los datos modificados en la transacción, sin depender de `actorRole`), preservando `requesterId`, `createdByUserId`, `TicketComment.authorUserId` y `assignedToId` en `CLOSED`. Conserva la trazabilidad histórica completa sin dejar tickets activos asignados a técnicos inactivos.
- **No:** Bloquear con `409` la baja de un técnico con tickets o anonimizar/eliminar comentarios históricos.

## Riesgos identificados

| Riesgo | Mitigación |
| --- | --- |
| Colisión concurrente de `ticketNumber` / `code` al crear tickets en la misma MSP | Adquisición de `org:${mspId}` con `acquireAdvisoryLocks` + cálculo `MAX(ticket_number) + 1` incluyendo `withDeleted: true` + índices únicos `uq_tickets_msp_id_ticket_number` y `uq_tickets_msp_id_code`. |
| Condición de carrera entre asignación de técnico MSP y baja/desactivación en `UsersService` | Locks globalmente ordenados (`org:${mspId}`, `user:${assignedToId}`, `ticket:${ticketId}`), recarga transaccional bajo locks y `LockSetChangedError` con reintento. |
| Omisión de `createdBy`, `requester`, `assignedTo`, `asset` o `author` en joins de TypeORM tras baja lógica por `@DeleteDateColumn` | Uso explícito de `withDeleted: true` en carga de relaciones históricas acompañado siempre de filtro `ticket.deletedAt IS NULL`, verificado en tests E2E. |
| Exposición de notas internas (`isInternal = true`) a usuarios `CLIENT_*` | Filtrado obligatorio `isInternal = false` en `TicketsService.listComments` según `actorRole` efectivo y rechazo `403` en `addComment` si un cliente envía `isInternal: true`. |
| Inconsistencia entre `status = CLOSED` y `closedAt` o `msp_id = organization_id` por bugs en servicio | Validación explícita en `tickets-rules.ts` respaldada por los `CHECK` SQL `tickets_closed_at_status_check` y `tickets_msp_org_distinct_check`. |
| Fallo en `truncateAll` de tests E2E por FKs `ON DELETE RESTRICT` | Actualizar `backend/test/helpers/test-db.ts` incluyendo `ticket_comments, tickets` al inicio del `TRUNCATE TABLE`. |

## Lo que **no** está en esta spec

- Adjuntos, SLAs, escalamientos, notificaciones por correo/webhook o watchers.
- Múltiples activos por ticket, subtareas, fusión de tickets o edición/eliminación de comentarios.
- Reapertura de tickets en estado `CLOSED` o restauración de tickets eliminados lógicamente.
- Integración con mantenimiento preventivo (Spec 08) o dashboard operativo (Spec 09).
- Vistas o formularios en `frontend/`.
