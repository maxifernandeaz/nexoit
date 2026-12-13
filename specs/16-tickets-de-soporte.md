# SPEC 16 — Tickets de soporte en el frontend

> **Estado:** Implemented
> **Depende de:** SPEC 01, SPEC 07, SPEC 11, SPEC 12, SPEC 13, SPEC 14, SPEC 15
> **Fecha:** 2026-12-13
> **Rama sugerida:** `spec-16-tickets-de-soporte`
> **Objetivo:** Implementar en `frontend/` la gestión autenticada de tickets de soporte y sus comentarios/notas internas sobre `/api/tickets`, con vista agregada o filtrada por cliente en MSP, filtros en URL, detalle en drawer con hilo de comentarios, creación/edición MSP, confirmación/reapertura para clientes y baja lógica para `MSP_ADMIN`, sin modificar el backend.

## Historial de cambios

- **v1 (2026-12-13):** Versión inicial en estado `Draft`. Alcance completo sobre `/api/tickets` y `/api/tickets/:id/comments` reutilizando el patrón de SPEC 13/14/15 (tabla paginada `limit = 20`, filtros en `URLSearchParams`, drawer de detalle con comentarios y modales), vista inicial agregada para MSP con filtro opcional de cliente adaptado por rol (`MSP_ADMIN` vía `/api/organizations`, `MSP_TECHNICIAN` vía `authStore.organizations`), pickers degradados de forma segura cuando `users:read` no está disponible para `MSP_TECHNICIAN`, y flujo explícito de confirmación/reapertura para `CLIENT_*` en estado `RESOLVED`.
- **v2 (2026-12-13):** Revisión correctiva en estado `Draft`. Se explicita la obtención real de `ticket.organization.status` desde `TicketResponseDto` en listado agregado MSP, detalle y respuestas de mutación (incluyendo `MSP_TECHNICIAN`, ya que `OrganizationOption` no trae `status` ni incluye organizaciones `SUSPENDED`); se endurecen todos los helpers RBAC por ticket (`canAccessTicketInstance`) para impedir acciones de `CLIENT_USER` sobre tickets ajenos o de otra organización incluso recibiendo un objeto `TicketResponse` en memoria; se incorpora la identidad visual oficial del Dashboard (`doc/ui/references/02-dashboard/dashboard.png` y `doc/ui/visual-guidelines.md`) como referencia obligatoria; se reordena el plan dejando la creación de todos los tests y las verificaciones en el paso final; y se actualizan los criterios de aceptación.
- **v3 (2026-12-13):** Implementación completada en la rama `spec-16-tickets-de-soporte` y verificada con `npx tsc --noEmit` (0 errores), `npm run lint` (0 errores) y `npm test` (44 archivos / 296 tests aprobados). Estado actualizado a `Implemented`.

## Por qué existe esta spec

La SPEC 07 implementó en el backend el módulo de tickets (`/api/tickets`), su numeración secuencial independiente por MSP (`TKT-XXXX`), el ciclo de vida de 5 estados (`OPEN`, `IN_PROGRESS`, `WAITING_CLIENT`, `RESOLVED`, `CLOSED`), los comentarios append-only y las notas internas exclusivas del MSP. La SPEC 11 construyó la infraestructura HTTP, el motor RBAC `can(ctx, resource, action)` y el `AppShell`; la SPEC 12 cerró autenticación y protección de rutas; las SPECs 13, 14 y 15 fijaron el patrón operativo de tablas paginadas, filtros en URL, drawer de detalle, modales y manejo de organizaciones suspendidas.

La ruta `/tickets` sigue mostrando `PlaceholderPage`. Esta spec la convierte en un módulo operativo que consume el contrato real de `/api/tickets`, reutilizando `apiClient`, los tipos OpenAPI ya generados, `queryKeys.tickets`, `deriveScopeKey`, los componentes compartidos de UI, las referencias visuales del Dashboard (`doc/ui/references/02-dashboard/dashboard.png` y `doc/ui/visual-guidelines.md`) y las reglas de autorización vigentes en el backend.

## Alcance

**Incluido:**

- Re-exportación de tipos OpenAPI de tickets en `frontend/src/api/generated/index.ts` (`TicketStatus`, `TicketPriority`, `TicketCategory`, `TicketOrganizationSummary`, `TicketUserSummary`, `TicketAssetSummary`, `TicketResponse`, `TicketListMeta`, `TicketListResponse`, `CreateTicketRequest`, `UpdateTicketRequest`, `ListTicketsQuery`, `TicketCommentResponse`, `TicketCommentListResponse`, `CreateTicketCommentRequest`, `ListTicketCommentsQuery`) sin editar `openapi.ts`.
- Ampliación de `queryKeys.tickets` en `frontend/src/lib/query-keys.ts` para incluir `comments(scopeKey, id, params)`.
- Ampliación de `frontend/src/permissions/permissions.ts` con `TicketAction` (`read` | `create` | `edit` | `delete` | `comment` | `internalNote` | `clientTransition`), la matriz `canAccessTickets` y helpers por instancia de ticket (`canViewTicket`, `canEditTicket`, `canDeleteTicket`, `canCommentOnTicket`, `canAddInternalNoteOnTicket`, `canTransitionTicketAsClient`) respaldados por una guarda común de pertenencia (`canAccessTicketInstance`) que bloquea cualquier acción de `CLIENT_USER` sobre tickets con `requesterId !== currentUserId` y de `CLIENT_*` sobre tickets de otra `organizationId`.
- Capa API de tickets (`src/features/tickets/api/tickets-api.ts`) sobre `apiClient`:
  - `listTickets` (`GET /api/tickets`)
  - `getTicket` (`GET /api/tickets/:id`)
  - `createTicket` (`POST /api/tickets`)
  - `updateTicket` (`PATCH /api/tickets/:id`)
  - `deleteTicket` (`DELETE /api/tickets/:id`)
  - `listTicketComments` (`GET /api/tickets/:id/comments`)
  - `addTicketComment` (`POST /api/tickets/:id/comments`)
- Validación de formularios con `react-hook-form` + `zod` (`src/features/tickets/schemas/ticket-schema.ts`) alineada con `CreateTicketDto`, `UpdateTicketDto` y `CreateTicketCommentDto`, incluyendo normalización de espacios y rechazo de caracteres de control según `tickets.constants.ts`.
- Hooks de TanStack Query (`src/features/tickets/hooks/use-tickets.ts`, `use-ticket-comments.ts`, `use-tickets-client-filter.ts`) con `scopeKey` reactivo (`deriveScopeKey`), `enabled: status === 'authenticated' && !isTransitioningContext`, propagación de `AbortSignal`, invalidación de lista/detalle/comentarios tras mutaciones y `removeQueries` del detalle y comentarios tras `delete`.
- Resolución de organización cliente y de su estado (`ACTIVE` | `SUSPENDED`) en el módulo de Tickets según los DTOs reales del backend:
  - En sesión `MSP`, la vista inicial de `/tickets` muestra **todos los clientes agregados** (`organizationId` omitido en `GET /api/tickets`) con selector opcional de cliente.
  - El estado `ACTIVE` | `SUSPENDED` de la organización asociada a cada ticket se obtiene **directamente de `ticket.organization.status`** (`TicketOrganizationSummaryDto`, presente en todo `TicketResponseDto` devuelto por `GET /api/tickets`, `GET /api/tickets/:id`, `POST /api/tickets` y `PATCH /api/tickets/:id`), tanto en el listado agregado como en el detalle, para todos los roles (`MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER`).
  - Para `MSP_ADMIN`, el selector opcional de cliente reutiliza `TargetOrganizationPickerDialog` / `useTargetOrganizationsList` sobre `GET /api/organizations` (filtrado a `CLIENT`), y al filtrar por un cliente específico puede además consultar `GET /api/organizations/:id` para conocer su `status` incluso si el listado viene vacío.
  - Para `MSP_TECHNICIAN` (que recibe `403` en `GET /api/organizations` y `GET /api/organizations/:id`), el selector opcional de cliente y el selector de alta se alimentan exclusivamente de `authStore.organizations` (`OrganizationOption[]`, proveniente de `GET /api/auth/session` / `GET /api/auth/organizations`) filtrado a `type === 'CLIENT'`. Dado que `OrganizationOptionDto` no incluye `status` y `SessionService.getSelectableOrganizations` solo retorna organizaciones `ACTIVE`, en la vista filtrada/agregada de `MSP_TECHNICIAN` el estado `ACTIVE` | `SUSPENDED` por ticket se toma exclusivamente de `ticket.organization.status`.
  - En sesión `CLIENT`, la organización es siempre `activeOrganization` y no se muestra selector de cliente; cuando hay tickets cargados o detalle abierto, el estado verificado de la organización se lee de `ticket.organization.status` (mientras no se haya cargado un ticket, `targetOrganization.status` permanece `null` —estado no verificado en sesión— como en SPEC 15).
- Página `/tickets` (`TicketsPage`) reemplazando el `PlaceholderPage` en `AppRouter`, siguiendo obligatoriamente la identidad visual oficial del Dashboard (`doc/ui/references/02-dashboard/dashboard.png` y `doc/ui/visual-guidelines.md`):
  - Tema claro principal, fondo de área de contenido claro, superficies blancas con bordes discretos y sombras moderadas, tipografía limpia y consistente con `AppShell` (sidebar azul marino + topbar de 56 px).
  - Encabezado con `<h1>Tickets</h1>` en azul marino oscuro y subtítulo descriptivo discreto, acompañado por el botón primario de creación en azul eléctrico a la derecha, renderizando `<h1>Tickets</h1>` desde el primer frame (también en carga/error) para preservar `app-router.spec.tsx`.
  - Toolbar con búsqueda por texto (debounce `300 ms`), filtro opcional de empresa cliente (solo MSP), filtros de `status`, `priority` y `category`, y filtro de asignación para MSP (`Todos` | `Sin asignar` | `Mis tickets`), sincronizados con `URLSearchParams` (`?organizationId=&page=&search=&status=&priority=&category=&assignment=`).
  - Tabla paginada (`limit = 20`) sobre superficie blanca con bordes sutiles, badges tipo pill consistentes para estado y prioridad, código (`TKT-XXXX`), título, cliente (en vista MSP, indicando badge si `ticket.organization.status === 'SUSPENDED'`), categoría, responsable asignado, fecha de creación y acciones por fila según permisos, más estados `EmptyState`, carga, error (`ErrorBanner` / `Alert`) y página fuera de rango.
  - Drawer de detalle (`TicketDetailSheet`) consumiendo `GET /api/tickets/:id` y `GET /api/tickets/:id/comments`:
    - Muestra metadatos completos del ticket (código, estado, prioridad, categoría, organización y aviso explícito si `ticket.organization.status === 'SUSPENDED'`, solicitante, creador, técnico asignado, activo vinculado con su etiqueta y estado, `createdAt`, `updatedAt`, `resolvedAt`, `closedAt`).
    - Hilo cronológico de comentarios con paginación incremental («Cargar más comentarios» o paginación por página sobre `limit = 20`) y badge diferenciado para notas internas (`isInternal = true`, solo visibles para MSP).
    - Formulario append-only para agregar comentario (deshabilitado cuando `ticket.status === 'CLOSED'` o `ticket.organization.status === 'SUSPENDED'`), con switch/checkbox «Nota interna (solo visible para el MSP)» habilitado únicamente para `MSP_ADMIN` y `MSP_TECHNICIAN`.
    - Acciones explícitas para `CLIENT_ADMIN` y `CLIENT_USER` cuando `ticket.status === 'RESOLVED'`, `ticket.organization.status !== 'SUSPENDED'` y `canTransitionTicketAsClient(ctx, ticket, currentUserId)` es `true`: «Confirmar cierre» (`RESOLVED -> CLOSED`) y «Reabrir ticket» (`RESOLVED -> OPEN`), con diálogo de confirmación simple.
  - Modal de alta (`TicketCreateDialog`):
    - En sesión MSP: selector obligatorio de empresa cliente (`CLIENT` activa; si ya hay una `CLIENT` seleccionada en el filtro y no está `SUSPENDED` se preselecciona).
    - Campos `title`, `description`, `category`, `priority` (default `MEDIUM`).
    - `assetId` (selector paginado sobre `GET /api/assets` filtrado a la `CLIENT` elegida, disponible para `MSP_ADMIN`, `MSP_TECHNICIAN` y `CLIENT_*`).
    - `assignedToId` y `requesterId`:
      - Para `MSP_ADMIN`: pickers paginados sobre `GET /api/users` (técnicos activos `MSP_ADMIN`/`MSP_TECHNICIAN` de su `MSP` para `assignedToId`; usuarios activos `CLIENT_ADMIN`/`CLIENT_USER` de la `CLIENT` elegida para `requesterId`).
      - Para `MSP_TECHNICIAN` (que recibe `403` en `GET /api/users`): selector simplificado de asignación («Sin asignar» | «Asignarme a mí» usando `auth.user.id`) y sin selector de `requesterId` (se omite / `null`).
      - Para `CLIENT_*`: no se envían `requesterId` ni `assignedToId` (los fija el backend).
  - Modal de edición (`TicketEditDialog`, exclusivo `MSP_ADMIN` y `MSP_TECHNICIAN` cuando `canEditTicket(ctx, ticket, currentUserId)` es `true`): permite editar `title`, `description`, `priority`, `category`, `status`, `assignedToId` y `assetId` enviando solo el delta en `PATCH /api/tickets/:id`.
  - Diálogo de baja lógica (`TicketDeleteDialog`, exclusivo `MSP_ADMIN` cuando `canDeleteTicket(ctx, ticket, currentUserId)` es `true`): confirmación reforzada escribiendo el código exacto del ticket (`TKT-XXXX`) antes de ejecutar `DELETE /api/tickets/:id`.
- Etiquetas y formateadores de dominio en español (`src/features/tickets/lib/ticket-formatters.ts` y `src/lib/ticket-labels.ts`) para estados, prioridades y categorías.
- Pruebas unitarias y de integración en Vitest + Testing Library y verificaciones finales en el paso final del plan.

**Fuera del alcance (specs futuras):**

- Cualquier modificación en `backend/` (controladores, servicios, DTOs, guards o migraciones).
- Instalación de dependencias npm adicionales.
- Creación/edición de rutas dedicadas `/tickets/:id` (se usa drawer lateral consistente con SPEC 13–15).
- Filtros avanzados en toolbar por `requesterId` o `assetId` arbitrarios.
- Adjuntos de archivos, menciones, SLA timers, historial dedicado de cambios fuera de `AuditLog` (SPEC 10), o sincronización multi-pestaña (`BroadcastChannel`).
- Integración de tickets con mantenimiento preventivo (SPEC 08) o métricas del dashboard (SPEC 09).
- Edición o eliminación de comentarios (el contrato del backend es estrictamente append-only).

## Decisiones heredadas que no se reabren

- El backend es la única autoridad de autorización, aislamiento multi-tenant, numeración `TKT-XXXX`, validación de `requesterId`/`assignedToId`/`assetId` y transiciones de estado.
- `PLATFORM_ADMIN` no accede a `/api/tickets` (`403`); el enlace de navegación permanece oculto.
- `CLOSED` es estrictamente terminal: en la UI se deshabilitan edición, transiciones y creación de comentarios sobre tickets `CLOSED`.
- `CLIENT_ADMIN` y `CLIENT_USER` solo pueden transicionar `RESOLVED -> CLOSED` o `RESOLVED -> OPEN` (sin editar otros campos ni crear notas internas); `CLIENT_USER` solo ve y opera sobre tickets propios (`requesterId === auth.userId`).
- `DELETE /api/tickets/:id` es exclusivo de `MSP_ADMIN` (no disponible para `MSP_TECHNICIAN` ni `CLIENT_*`).
- Lectura permitida sobre una `CLIENT` `SUSPENDED`; toda mutación sobre `SUSPENDED` responde `409` en backend y se deshabilita en la UI con aviso explícito usando el estado real `ticket.organization.status`.
- `GET /api/organizations` y `GET /api/users` están restringidos en backend (`MSP_ADMIN` para organizaciones; `MSP_ADMIN`/`CLIENT_ADMIN` para usuarios): el frontend no debe disparar llamadas que produzcan `403` para `MSP_TECHNICIAN` o `CLIENT_USER`.
- La implementación visual de Tickets sigue obligatoriamente `doc/ui/visual-guidelines.md` y la referencia `doc/ui/references/02-dashboard/dashboard.png` (tema claro, superficies blancas con bordes discretos, azul marino en navegación y títulos, azul eléctrico en acción primaria, badges consistentes, accesibilidad WCAG 2.2 AA y responsive).
- Prohibido `any` (`strict: true`, `noUncheckedIndexedAccess: true`).
- Todos los identificadores de código en inglés; todos los textos visibles, etiquetas accesibles y mensajes de error en español.
- No se introducen cambios manuales en `src/api/generated/openapi.ts`.

## Modelo de datos y contratos del cliente

### 1. Re-exports OpenAPI (`src/api/generated/index.ts`)

```ts
export type TicketStatus = RawSchemas['TicketResponseDto']['status'];
export type TicketPriority = RawSchemas['TicketResponseDto']['priority'];
export type TicketCategory = RawSchemas['TicketResponseDto']['category'];
export type TicketOrganizationSummary =
  RawSchemas['TicketOrganizationSummaryDto'];
export type TicketUserSummary = RawSchemas['TicketUserSummaryDto'];
export type TicketAssetSummary = RawSchemas['TicketAssetSummaryDto'];
export type TicketResponse = RawSchemas['TicketResponseDto'];
export type TicketListMeta = RawSchemas['TicketListMetaDto'];
export type TicketListResponse = RawSchemas['TicketListResponseDto'];
export type CreateTicketRequest = RawSchemas['CreateTicketDto'];
export type UpdateTicketRequest = RawSchemas['UpdateTicketDto'];
export type ListTicketsQuery = NonNullable<
  operations['TicketsController_findAll']['parameters']['query']
>;
export type TicketCommentResponse = RawSchemas['TicketCommentResponseDto'];
export type TicketCommentListResponse =
  RawSchemas['TicketCommentListResponseDto'];
export type CreateTicketCommentRequest = RawSchemas['CreateTicketCommentDto'];
export type ListTicketCommentsQuery = NonNullable<
  operations['TicketsController_listComments']['parameters']['query']
>;
```

### 2. Query keys (`src/lib/query-keys.ts`)

Se mantiene `queryKeys.tickets` (`all`, `list`, `detail`) y se agrega:

```ts
comments: (scopeKey: string, id: string, params?: Record<string, unknown>) =>
  ['tickets', scopeKey, 'detail', id, 'comments', params ?? {}] as const,
```

### 3. Fuente real del estado organizacional en Tickets

- **`TicketResponseDto.organization` (`TicketOrganizationSummaryDto`)**: `{ id, name, slug, status }`, donde `status` es `OrganizationStatus` (`'ACTIVE' | 'SUSPENDED'`). Se incluye en todos los items de `GET /api/tickets` (incluido el listado agregado MSP sin `organizationId`) y en `GET /api/tickets/:id`, `POST /api/tickets` y `PATCH /api/tickets/:id`. Es la fuente autoritativa por ticket para todos los roles, incluido `MSP_TECHNICIAN`.
- **`authStore.organizations` (`OrganizationOptionDto`)**: `{ id, name, slug, type, mspId, role }`. **No contiene `status`** y `SessionService.getSelectableOrganizations` excluye organizaciones `SUSPENDED` o eliminadas. Se utiliza únicamente como catálogo de clientes activos seleccionables para `MSP_TECHNICIAN`, nunca como fuente de `OrganizationStatus`.
- **`GET /api/organizations/:id` (`OrganizationResponseDto`)**: disponible solo para `MSP_ADMIN` (403 para `MSP_TECHNICIAN`). Se utiliza opcionalmente cuando `MSP_ADMIN` filtra explícitamente por un `organizationId` en la URL para detectar el estado `SUSPENDED` de esa organización aun cuando la lista de tickets esté vacía.

### 4. Ampliación RBAC (`src/permissions/permissions.ts`)

```ts
export type TicketAction =
  | 'read'
  | 'create'
  | 'edit'
  | 'delete'
  | 'comment'
  | 'internalNote'
  | 'clientTransition';
```

Reglas de `canAccessTickets(ctx, action)` con `target = ctx.targetOrganization`:

- `PLATFORM_ADMIN` (`PLATFORM`) o `ctx.scope === 'NONE'`: `false` para toda acción.
- Sin `targetOrganization` (navegación, `RequirePermission` y vista agregada MSP):
  - `read`: `true` para `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER`.
  - `create`: `true` en sesión `MSP` (`MSP_ADMIN`, `MSP_TECHNICIAN`) para habilitar el botón de alta (el modal exigirá elegir una `CLIENT` activa) y en sesión `CLIENT` (`CLIENT_ADMIN`, `CLIENT_USER`).
  - `edit`, `delete`, `comment`, `internalNote`, `clientTransition`: requieren ticket/organización objetivo resuelta (`false` si `target === null`).
- Con `targetOrganization`:
  - Si `target.type !== 'CLIENT'`: `false` para toda acción.
  - Si `target.status === 'SUSPENDED'`: solo `read` es `true`; todas las acciones de mutación (`create`, `edit`, `delete`, `comment`, `internalNote`, `clientTransition`) son `false`.
  - `read`, `create`, `comment`: `true` para `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER`.
  - `edit`, `internalNote`: `true` para `MSP_ADMIN` y `MSP_TECHNICIAN`; `false` para `CLIENT_ADMIN` y `CLIENT_USER`.
  - `delete`: `true` exclusivamente para `MSP_ADMIN`; `false` para `MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER`.
  - `clientTransition`: `true` para `CLIENT_ADMIN` y `CLIENT_USER`; `false` para `MSP_*` (que usan `edit`).

Helpers por instancia de ticket en `permissions.ts`:

```ts
export interface TicketPermissionSubject {
  organizationId: string;
  organization: Pick<TicketOrganizationSummary, 'id' | 'status'>;
  status: TicketStatus;
  requesterId: string | null;
}
```

Función interna común `canAccessTicketInstance(ctx, ticket, currentUserId, action)`:
1. Si `ctx.scope === 'NONE'` o `ctx.scope === 'PLATFORM'`, retorna `false`.
2. Si `ctx.scope === 'CLIENT'` y `ctx.organizationId !== ticket.organizationId`, retorna `false` (aislamiento de organización en cliente).
3. Si `ctx.scope === 'CLIENT'` y `ctx.role === 'CLIENT_USER'`: exige `Boolean(currentUserId) && ticket.requesterId === currentUserId`. Si no coincide (incluido `requesterId === null`), retorna `false` para **cualquier** acción (`read`, `comment`, `clientTransition`, `edit`, `delete`, `internalNote`).
4. Construye `ticketCtx` con `targetOrganization: { id: ticket.organization.id, type: 'CLIENT', status: ticket.organization.status }` y retorna `can(ticketCtx, 'tickets', action)`.

Helpers exportados sobre `canAccessTicketInstance`:

- `canViewTicket(ctx, ticket, currentUserId)`: `canAccessTicketInstance(ctx, ticket, currentUserId, 'read')`.
- `canEditTicket(ctx, ticket, currentUserId)`: `ticket.status !== 'CLOSED' && canAccessTicketInstance(ctx, ticket, currentUserId, 'edit')`.
- `canDeleteTicket(ctx, ticket, currentUserId)`: `canAccessTicketInstance(ctx, ticket, currentUserId, 'delete')`.
- `canCommentOnTicket(ctx, ticket, currentUserId)`: `ticket.status !== 'CLOSED' && canAccessTicketInstance(ctx, ticket, currentUserId, 'comment')`.
- `canAddInternalNoteOnTicket(ctx, ticket, currentUserId)`: `ticket.status !== 'CLOSED' && canAccessTicketInstance(ctx, ticket, currentUserId, 'internalNote')`.
- `canTransitionTicketAsClient(ctx, ticket, currentUserId)`: `ticket.status === 'RESOLVED' && canAccessTicketInstance(ctx, ticket, currentUserId, 'clientTransition')`.

### 5. Capa API (`src/features/tickets/api/tickets-api.ts`)

- `TICKETS_PAGE_SIZE = 20` y `TICKET_COMMENTS_PAGE_SIZE = 20`.
- `AssignmentFilter = 'ALL' | 'UNASSIGNED' | 'MINE'` (solo usado en UI MSP: `'UNASSIGNED'` mapea a `unassigned: true`; `'MINE'` mapea a `assignedToId: currentUserId`; nunca se combinan `assignedToId` y `unassigned`).
- `listTickets(query, signal)` -> `GET /api/tickets`
- `getTicket(id, signal)` -> `GET /api/tickets/:id`
- `createTicket(payload)` -> `POST /api/tickets`
- `updateTicket(id, payload)` -> `PATCH /api/tickets/:id`
- `deleteTicket(id)` -> `DELETE /api/tickets/:id`
- `listTicketComments(id, query, signal)` -> `GET /api/tickets/:id/comments`
- `addTicketComment(id, payload)` -> `POST /api/tickets/:id/comments`

### 6. Esquemas Zod (`src/features/tickets/schemas/ticket-schema.ts`)

- Constantes alineadas al backend:
  - `TITLE`: `3..160` caracteres, sin caracteres de control (`/^[^\p{Cc}]+$/u`).
  - `DESCRIPTION`: `1..5000` caracteres, sin caracteres de control salvo `\n`, `\r`, `\t` (`/^(?:[^\p{Cc}]|[\n\r\t])+$/u`).
  - `COMMENT_BODY`: `1..5000` caracteres, misma regex de descripción.
- `createTicketFormSchema`: valida `organizationId` (opcional en schema y exigido en submit cuando `scope === 'MSP'`), `title`, `description`, `category`, `priority`, `requesterId`, `assignedToId`, `assetId`.
- `editTicketFormSchema`: valida `title`, `description`, `category`, `priority`, `status`, `assignedToId`, `assetId`. En `PATCH`, solo se envían los campos modificados respecto al snapshot original (envío delta).
- `createTicketCommentSchema`: valida `body` e `isInternal` (`boolean`).

## Plan de implementación

1. **Contratos y permisos base:** Agregar los re-exports OpenAPI en `frontend/src/api/generated/index.ts`, ampliar `queryKeys.tickets.comments` en `frontend/src/lib/query-keys.ts` e implementar `TicketAction`, `canAccessTickets`, `canAccessTicketInstance` y los helpers por ticket en `frontend/src/permissions/permissions.ts`.
2. **Capa API, esquemas y formateadores:** Implementar `src/lib/ticket-labels.ts`, `src/features/tickets/lib/ticket-formatters.ts`, `src/features/tickets/api/tickets-api.ts` y `src/features/tickets/schemas/ticket-schema.ts`.
3. **Hooks de datos y resolución de cliente MSP:** Implementar `src/features/tickets/hooks/use-tickets.ts`, `use-ticket-comments.ts` y `use-tickets-client-filter.ts` (manejo de cliente opcional por rol `MSP_ADMIN` vs `MSP_TECHNICIAN` sin disparar `403`, y hooks de opciones para técnicos/solicitantes/activos respetando permisos).
4. **Componentes de listado y detalle:** Implementar `TicketsToolbar`, `TicketsTable` y `TicketDetailSheet` siguiendo `doc/ui/visual-guidelines.md` y la referencia `doc/ui/references/02-dashboard/dashboard.png` (superficies blancas, bordes discretos, badges de estado/prioridad, estados vacío/error, hilo de comentarios paginado con notas internas MSP, formulario de nuevo comentario y acciones de cierre/reapertura para clientes en `RESOLVED`).
5. **Diálogos de alta, edición y baja:** Implementar `TicketCreateDialog`, `TicketEditDialog` (envío delta) y `TicketDeleteDialog` (confirmación con código `TKT-XXXX`) respetando la línea visual y accesibilidad WCAG 2.2 AA.
6. **Integración de página y enrutamiento:** Implementar `TicketsPage` (encabezado `<h1>Tickets</h1>` en azul marino desde el primer frame, botón primario en azul eléctrico, filtros sincronizados en `URLSearchParams` y vista responsive) y conectarla en `src/app/router/app-router.tsx` reemplazando el `PlaceholderPage` de `/tickets`.
7. **Creación de pruebas y verificación final:** Crear y actualizar todas las suites de pruebas (`permissions.spec.ts`, `ticket-formatters.spec.ts`, `tickets-api.spec.ts`, `ticket-schema.spec.ts`, specs de hooks y `src/features/tickets/__tests__/tickets-page.spec.tsx` cubriendo todos los roles, aislamiento `CLIENT_USER` sobre tickets ajenos, `SUSPENDED` desde `ticket.organization.status`, `CLOSED`, errores HTTP y filtros en URL) y ejecutar `npx tsc --noEmit`, `npm run lint` y `npm test` en `frontend/` hasta obtener 0 errores y 100 % de pruebas aprobadas.

## Criterios de aceptación

- [x] `PLATFORM_ADMIN` no ve «Tickets» en la navegación y recibe acceso denegado en `/tickets`.
- [x] En sesión `MSP`, `/tickets` carga por defecto el listado agregado de todas las organizaciones `CLIENT` sin exigir `organizationId`, y permite filtrar opcionalmente por cliente (`MSP_ADMIN` vía `/api/organizations`, `MSP_TECHNICIAN` vía `authStore.organizations` sin disparar `403`).
- [x] En todos los roles (incluidos `MSP_ADMIN` y `MSP_TECHNICIAN` en listado agregado o filtrado), el estado `ACTIVE` | `SUSPENDED` de la organización de cada ticket se obtiene directamente desde `ticket.organization.status` (`TicketOrganizationSummaryDto`) sin inventar campos en `OrganizationOption`.
- [x] En sesión `CLIENT`, `/tickets` opera sobre `activeOrganization` sin selector de empresa; `CLIENT_USER` ve únicamente sus propios tickets y los helpers RBAC por ticket (`canViewTicket`, `canCommentOnTicket`, `canTransitionTicketAsClient`, `canEditTicket`, `canDeleteTicket`, `canAddInternalNoteOnTicket`) devuelven `false` ante cualquier ticket con `requesterId !== currentUserId` o de otra `organizationId`.
- [x] La toolbar sincroniza `?organizationId=&page=&search=&status=&priority=&category=&assignment=` con `URLSearchParams`, aplicando debounce de `300 ms` en búsqueda y evitando combinar `assignedToId` con `unassigned`.
- [x] `MSP_ADMIN` y `MSP_TECHNICIAN` pueden crear tickets seleccionando una `CLIENT` activa; `MSP_ADMIN` puede seleccionar solicitante (`CLIENT`) y técnico asignado (`MSP`), mientras que `MSP_TECHNICIAN` puede auto-asignarse sin disparar `GET /api/users`.
- [x] `MSP_ADMIN` y `MSP_TECHNICIAN` pueden editar tickets no cerrados (campos generales, asignación, activo y transiciones entre `OPEN`, `IN_PROGRESS`, `WAITING_CLIENT`, `RESOLVED` y `CLOSED`) con envío delta en `PATCH`.
- [x] `CLIENT_ADMIN` y `CLIENT_USER` (solo en tickets propios) únicamente pueden confirmar cierre (`RESOLVED -> CLOSED`) o reabrir (`RESOLVED -> OPEN`) cuando `ticket.status === 'RESOLVED'` y `ticket.organization.status !== 'SUSPENDED'`.
- [x] En `TicketDetailSheet`, el hilo de comentarios se muestra en orden cronológico, las notas internas muestran badge distintivo solo para MSP, y se puede agregar comentarios (y notas internas solo para MSP) mientras `ticket.status !== 'CLOSED'` y `ticket.organization.status !== 'SUSPENDED'`.
- [x] Tickets en estado `CLOSED` deshabilitan edición, transiciones y comentarios en la UI (manteniendo la baja lógica disponible exclusivamente para `MSP_ADMIN` si la organización no está `SUSPENDED`); tickets con `ticket.organization.status === 'SUSPENDED'` muestran estado de solo lectura y deshabilitan edición, transiciones, comentarios y eliminación.
- [x] Solo `MSP_ADMIN` visualiza y ejecuta la baja lógica (`DELETE /api/tickets/:id`) mediante confirmación con el código `TKT-XXXX`.
- [x] La interfaz de `/tickets` respeta la identidad visual del Dashboard (`doc/ui/references/02-dashboard/dashboard.png`) y `doc/ui/visual-guidelines.md` (tema claro, superficies blancas con bordes discretos, azul marino en títulos/navegación, azul eléctrico en acción primaria, badges consistentes, WCAG 2.2 AA y responsive).
- [x] Todas las pruebas unitarias y de integración (`tickets-page.spec.tsx`, permisos, API, esquemas, formateadores y hooks) más `npx tsc --noEmit`, `npm run lint` y `npm test` en `frontend/` pasan en el paso final sin errores ni modificaciones en `backend/` ni en `openapi.ts`.

## Decisiones tomadas y descartadas

- **Vista inicial agregada en MSP con filtro opcional de cliente (tomada):** A diferencia de Inventario (SPEC 15), `GET /api/tickets` soporta listado agregado multi-cliente sin `organizationId`. Se descartó exigir la selección previa de cliente porque dificulta la operación diaria de mesa de ayuda MSP.
- **Resolución diferenciada de clientes para `MSP_TECHNICIAN` vía `authStore.organizations` y estado por ticket desde `ticket.organization.status` (tomada):** Evita errores `403` contra `GET /api/organizations` (restringido por `OrganizationAccessGuard` a `MSP_ADMIN`) sin modificar el backend, y utiliza `ticket.organization.status` del contrato `TicketResponseDto` como fuente real del estado `ACTIVE`/`SUSPENDED`.
- **Degradación segura de pickers de usuario para `MSP_TECHNICIAN` (tomada):** Como `GET /api/users` devuelve `403` para `MSP_TECHNICIAN`, se ofrece auto-asignación («Asignarme a mí») y se omite el picker de `requesterId` en lugar de introducir inputs de UUID manuales o modificar el backend.
- **Detalle y comentarios en `Drawer` lateral (tomada):** Mantiene consistencia visual y de navegación con SPEC 13, SPEC 14 y SPEC 15, evitando introducir subrutas `/tickets/:id` en esta etapa.

## Riesgos identificados

- **Desincronización de `authStore.organizations` para `MSP_TECHNICIAN` si se crea o suspende una organización `CLIENT` durante una sesión abierta:** Mitigado porque la sesión refresca organizaciones al cambiar de contexto, el estado por ticket siempre se lee de `ticket.organization.status`, y `POST /api/tickets` valida el estado real en backend devolviendo `404`/`409` manejados por `formatApiErrorMessage`.
- **Filtro directo por `organizationId` de una `CLIENT` `SUSPENDED` sin tickets para `MSP_TECHNICIAN`:** Como `MSP_TECHNICIAN` recibe `403` en `GET /api/organizations/:id` y `authStore.organizations` excluye organizaciones `SUSPENDED`, si una URL trae un `organizationId` suspendido con 0 tickets la UI no podrá mostrar el nombre/aviso previo de esa organización (sí lo mostrará en cuanto exista al menos un ticket vía `ticket.organization.status`).
- **Limitación funcional de `MSP_TECHNICIAN` al no poder listar técnicos ni solicitantes vía `/api/users`:** Documentado explícitamente como restricción del contrato actual del backend; si en el futuro se requiere asignación a terceros o selección de solicitante por técnicos, deberá habilitarse en una spec dedicada de backend.
