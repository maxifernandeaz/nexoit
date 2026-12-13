# SPEC 17 — Mantenimiento preventivo en el frontend

> **Estado:** Approved
> **Depende de:** SPEC 01, SPEC 08, SPEC 11, SPEC 12, SPEC 13, SPEC 14, SPEC 15, SPEC 16
> **Fecha:** 2026-12-13
> **Rama sugerida:** `spec-17-mantenimiento-preventivo`
> **Objetivo:** Implementar en `frontend/` la gestión autenticada de tareas de mantenimiento preventivo sobre `/api/maintenance`, con tabla paginada (`limit = 20`), vista agregada o filtrada por cliente en MSP, filtros sincronizados en URL, drawer de detalle, acciones rápidas de ciclo de vida con notas de cierre/cancelación y modales de alta, edición y baja lógica, sin modificar el backend.

## Historial de cambios

- **v1 (2026-12-13):** Versión inicial en estado `Draft`. Alcance completo en `frontend/` sobre los 5 endpoints reales de `/api/maintenance` (SPEC 08), reutilizando la arquitectura de SPEC 15 y SPEC 16 (tabla paginada `limit = 20`, filtros en `URLSearchParams`, drawer de detalle, modales de alta/edición/baja, pickers degradados de forma segura para `MSP_TECHNICIAN` sin disparar `403`, acciones rápidas de transición de estado con captura de `completionNotes`/`cancellationReason`, manejo de `scheduledAt` en `datetime-local` convertido a ISO 8601 UTC, aviso de recurrencia al completar y respeto obligatorio de `doc/ui/references/02-dashboard/dashboard.png` y `doc/ui/visual-guidelines.md`).

## Por qué existe esta spec

La SPEC 08 implementó en el backend el módulo de mantenimiento preventivo (`/api/maintenance`), su numeración secuencial independiente por MSP (`MNT-XXXX`), el ciclo de vida de 4 estados (`SCHEDULED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`), la recurrencia automática en UTC al completar tareas periódicas (`WEEKLY`, `MONTHLY`, `QUARTERLY`, `YEARLY`), el cálculo en tiempo de lectura de tareas vencidas (`isOverdue` / `?overdue=`), y la vinculación opcional con activos del inventario y técnicos del MSP.

En `frontend/`, los tipos OpenAPI de `/api/maintenance` ya están generados en `src/api/generated/openapi.ts` y `queryKeys.maintenance` ya existe en `src/lib/query-keys.ts`, pero la ruta `/maintenance` sigue mostrando `PlaceholderPage` y `permissions.ts` solo contempla el permiso genérico `read`. Esta spec convierte `/maintenance` en un módulo operativo alineado al contrato real del backend y a los patrones visuales y técnicos de SPEC 15 y SPEC 16.

## Alcance

**Incluido:**

- Re-exportación de tipos OpenAPI de mantenimiento en `frontend/src/api/generated/index.ts` (`MaintenanceStatus`, `MaintenancePriority`, `MaintenanceFrequency`, `MaintenanceOrganizationSummary`, `MaintenanceUserSummary`, `MaintenanceAssetSummary`, `MaintenanceTaskResponse`, `MaintenanceTaskListMeta`, `MaintenanceTaskListResponse`, `CreateMaintenanceTaskRequest`, `UpdateMaintenanceTaskRequest`, `ListMaintenanceTasksQuery`) sin editar `openapi.ts`.
- Ampliación de `frontend/src/permissions/permissions.ts` con `MaintenanceAction` (`'read' | 'create' | 'edit' | 'delete'`), la matriz `canAccessMaintenance(ctx, action)` y helpers por instancia de tarea (`canViewMaintenanceTask`, `canEditMaintenanceTask`, `canDeleteMaintenanceTask`) respaldados por `canAccessMaintenanceTaskInstance`, bloqueando mutaciones cuando `task.organization.status === 'SUSPENDED'` y bloqueando edición cuando `task.status === 'COMPLETED' || task.status === 'CANCELLED'`.
- Capa API de mantenimiento (`src/features/maintenance/api/maintenance-api.ts`) sobre `apiClient`:
  - `listMaintenanceTasks` (`GET /api/maintenance`)
  - `getMaintenanceTask` (`GET /api/maintenance/:id`)
  - `createMaintenanceTask` (`POST /api/maintenance`)
  - `updateMaintenanceTask` (`PATCH /api/maintenance/:id`)
  - `deleteMaintenanceTask` (`DELETE /api/maintenance/:id`)
- Validación de formularios con `react-hook-form` + `zod` (`src/features/maintenance/schemas/maintenance-schema.ts`) alineada con `CreateMaintenanceTaskDto` y `UpdateMaintenanceTaskDto`:
  - `title`: 3..160 caracteres tras `trim()`, sin caracteres de control (`/^[^\p{Cc}]+$/u`).
  - `description`, `completionNotes`, `cancellationReason`: 1..4000 caracteres tras `trim()`, sin caracteres de control salvo `\n`, `\r`, `\t` (`/^(?:[^\p{Cc}]|[\n\r\t])+$/u`), normalizando vacío a `null`.
  - `scheduledAt`: capturado mediante `<input type="datetime-local">` y validado/convertido a ISO 8601 UTC (`YYYY-MM-DDTHH:mm:ss.sssZ`).
  - Esquemas dedicados para alta, edición general y diálogos de transición rápida (`Completar tarea` y `Cancelar tarea`).
- Hooks de TanStack Query (`src/features/maintenance/hooks/use-maintenance.ts`, `use-maintenance-client-filter.ts`) con `scopeKey` reactivo (`deriveScopeKey`), `enabled: status === 'authenticated' && !isTransitioningContext`, propagación de `AbortSignal`, invalidación de `queryKeys.maintenance.all(scopeKey)` tras mutaciones y `removeQueries` del detalle tras `delete`.
- Resolución de organización cliente y de su estado (`ACTIVE` | `SUSPENDED`) según los contratos reales del backend (idéntico al patrón verificado de SPEC 16):
  - En sesión `MSP`, la vista inicial de `/maintenance` muestra **todos los clientes agregados** (`organizationId` omitido en `GET /api/maintenance`) con selector opcional de cliente.
  - El estado `ACTIVE` | `SUSPENDED` de la organización asociada a cada tarea se obtiene directamente de `task.organization.status` (`MaintenanceOrganizationSummaryDto`).
  - `MSP_ADMIN` utiliza `TargetOrganizationPickerDialog` / `useTargetOrganizationsList` sobre `GET /api/organizations` (y opcionalmente `GET /api/organizations/:id` al filtrar por un `organizationId` específico para detectar `SUSPENDED` aun con lista vacía).
  - `MSP_TECHNICIAN` utiliza exclusivamente `authStore.organizations` filtrado a `type === 'CLIENT'` sin disparar `GET /api/organizations` (`403`).
  - En sesión `CLIENT`, la organización es siempre `activeOrganization` sin selector de empresa.
- Página `/maintenance` (`MaintenancePage`) reemplazando el `PlaceholderPage` en `AppRouter`, siguiendo obligatoriamente `doc/ui/references/02-dashboard/dashboard.png` y `doc/ui/visual-guidelines.md`:
  - Tema claro principal, fondo claro en el área de contenido, superficies blancas con bordes discretos y sombras moderadas, consistente con `AppShell` (sidebar azul marino + topbar de 56 px).
  - Encabezado con `<h1>Mantenimiento preventivo</h1>` en azul marino oscuro y subtítulo descriptivo discreto, acompañado por el botón primario de creación en azul eléctrico a la derecha (visible para `MSP_ADMIN` y `MSP_TECHNICIAN`), renderizando `<h1>Mantenimiento preventivo</h1>` desde el primer frame (incluyendo carga y error).
  - Toolbar con búsqueda por texto (debounce `300 ms`), selector opcional de cliente (solo MSP), filtros de `status`, `priority`, `frequency`, `overdue` (`Todos` | `Vencidas` | `Al día`) y asignación para MSP (`Todos` | `Sin asignar` | `Mis tareas`), sincronizados con `URLSearchParams` (`?organizationId=&page=&search=&status=&priority=&frequency=&overdue=&assignment=`).
  - Tabla paginada (`limit = 20`, respetando el orden determinístico del backend `scheduledAt ASC, id ASC`) sobre superficie blanca con bordes sutiles: código (`MNT-XXXX`), título, cliente (en vista MSP, con badge si `task.organization.status === 'SUSPENDED'`), estado (badge pill + indicador visual claro cuando `task.isOverdue === true`), prioridad, frecuencia, fecha programada (`scheduledAt`), técnico asignado, activo vinculado y acciones por fila según permisos, más estados `EmptyState`, carga, error (`Alert`) y página fuera de rango.
  - Drawer de detalle (`MaintenanceDetailSheet`) consumiendo `GET /api/maintenance/:id`:
    - Muestra metadatos completos: código, título, descripción, estado, badge `Vencida` cuando `isOverdue`, prioridad, frecuencia, organización (y aviso explícito si `SUSPENDED`), fechas (`scheduledAt`, `startedAt`, `completedAt`, `cancelledAt`, `createdAt`, `updatedAt`), creador, técnico asignado, activo vinculado (nombre, etiqueta, categoría y estado), enlace/referencia a `previousTaskId` cuando proviene de recurrencia, y bloques diferenciados para `completionNotes` o `cancellationReason`.
    - Acciones rápidas de ciclo de vida para `MSP_ADMIN` y `MSP_TECHNICIAN` cuando la tarea es editable (`canEditMaintenanceTask(ctx, task)`):
      - En `SCHEDULED`: **Iniciar tarea** (`SCHEDULED -> IN_PROGRESS`), **Completar** (abre diálogo para `completionNotes` opcionales y ejecuta `PATCH` a `COMPLETED`), **Cancelar** (abre diálogo para `cancellationReason` opcional y ejecuta `PATCH` a `CANCELLED`), **Editar** y (solo `MSP_ADMIN`) **Eliminar**.
      - En `IN_PROGRESS`: **Completar**, **Cancelar**, **Volver a programada** (`IN_PROGRESS -> SCHEDULED`), **Editar** y (solo `MSP_ADMIN`) **Eliminar**.
      - En `COMPLETED` o `CANCELLED`: solo lectura para edición/transiciones; (solo `MSP_ADMIN`) **Eliminar** si la organización no está `SUSPENDED`.
    - Al completar una tarea con `frequency !== 'NONE'`, se invalida `queryKeys.maintenance.all(scopeKey)` y se muestra un toast informativo indicando que se programó automáticamente la siguiente instancia recurrente.
  - Modal de alta (`MaintenanceCreateDialog`, exclusivo `MSP_ADMIN` y `MSP_TECHNICIAN`):
    - En sesión `MSP`: selector obligatorio de `CLIENT` activa (preselecciona la `CLIENT` filtrada si está activa).
    - Campos `title`, `description`, `priority` (default `MEDIUM`), `frequency` (default `NONE`), `scheduledAt` (`datetime-local` convertido a ISO UTC), `assetId` (selector paginado sobre `GET /api/assets` filtrado a la `CLIENT` elegida) y `assignedToId` (`MSP_ADMIN` usa picker paginado sobre `GET /api/users` para `MSP_ADMIN`/`MSP_TECHNICIAN` activos; `MSP_TECHNICIAN` usa selector simplificado «Sin asignar» | «Asignarme a mí»).
  - Modal de edición general (`MaintenanceEditDialog`, exclusivo `MSP_ADMIN` y `MSP_TECHNICIAN` cuando `canEditMaintenanceTask(ctx, task)` es `true`):
    - Permite editar `title`, `description`, `priority`, `frequency`, `assignedToId`, `assetId` y `scheduledAt` enviando solo el delta en `PATCH /api/maintenance/:id`.
    - Deshabilita el campo `scheduledAt` con aviso explicativo cuando `task.status !== 'SCHEDULED'` (alineado a la regla `409 Conflict` del backend que solo permite editar `scheduledAt` cuando el estado resultante es `SCHEDULED`).
  - Diálogo de transición terminal (`MaintenanceStatusActionDialog`): captura opcional de `completionNotes` al completar o `cancellationReason` al cancelar antes de enviar `PATCH /api/maintenance/:id`.
  - Diálogo de baja lógica (`MaintenanceDeleteDialog`, exclusivo `MSP_ADMIN` cuando `canDeleteMaintenanceTask(ctx, task)` es `true`): confirmación reforzada escribiendo el código exacto de la tarea (`MNT-XXXX`) antes de ejecutar `DELETE /api/maintenance/:id`.
- Etiquetas y formateadores de dominio en español (`src/lib/maintenance-labels.ts` y `src/features/maintenance/lib/maintenance-formatters.ts`) para estados, prioridades, frecuencias y conversión de fechas `datetime-local` <-> ISO UTC.
- Pruebas unitarias y de integración en Vitest + Testing Library y verificaciones finales (`npx tsc --noEmit`, `npm run lint`, `npm test`) en el paso final del plan.

**Fuera del alcance (specs futuras):**

- Cualquier modificación en `backend/` (controladores, servicios, DTOs, guards o migraciones).
- Instalación de dependencias npm adicionales.
- Vista de calendario/agenda visual o tablero Kanban en `/maintenance`.
- Rutas dedicadas `/maintenance/:id` (se usa drawer lateral consistente con SPEC 13–16).
- Filtros avanzados en toolbar por `assetId` arbitrario o rango de fechas (`from`/`to`, no soportados actualmente por `ListMaintenanceTasksQueryDto`).
- Creación de tickets desde tareas de mantenimiento, checklists `jsonb` o métricas agregadas del dashboard (SPEC 09).

## Decisiones heredadas que no se reabren

- El backend es la única autoridad de autorización, aislamiento multi-tenant, numeración `MNT-XXXX`, validación de `assignedToId`/`assetId`, cálculo de `isOverdue` y generación automática de instancias recurrentes en UTC.
- `PLATFORM_ADMIN` no accede a `/api/maintenance` (`403`); el enlace de navegación permanece oculto y la ruta protegida por `RequirePermission`.
- `COMPLETED` y `CANCELLED` son estrictamente terminales (`409` en backend): en la UI se deshabilitan edición y transiciones sobre tareas en estos estados.
- `scheduledAt` solo puede modificarse cuando el estado resultante es `SCHEDULED` (`409` en backend si la tarea está `IN_PROGRESS` o transiciona a otro estado).
- `CLIENT_ADMIN` y `CLIENT_USER` tienen acceso de solo lectura (`GET /api/maintenance` y `GET /api/maintenance/:id`) sobre todas las tareas de su `CLIENT` (`403` en `POST`, `PATCH` y `DELETE`).
- `DELETE /api/maintenance/:id` es exclusivo de `MSP_ADMIN` (`403` para `MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER`) y está permitido en cualquier estado (incluidos `COMPLETED` y `CANCELLED`), siempre que la `CLIENT` no esté `SUSPENDED`.
- Lectura permitida sobre una `CLIENT` `SUSPENDED`; toda mutación sobre `SUSPENDED` responde `409` en backend y se deshabilita en la UI usando `task.organization.status`.
- `GET /api/organizations` y `GET /api/users` están restringidos en backend (`MSP_ADMIN` para organizaciones; `MSP_ADMIN`/`CLIENT_ADMIN` para usuarios): el frontend no debe disparar llamadas que produzcan `403` para `MSP_TECHNICIAN` o `CLIENT_USER`.
- La implementación visual de Mantenimiento sigue obligatoriamente `doc/ui/visual-guidelines.md` y `doc/ui/references/02-dashboard/dashboard.png` (tema claro, superficies blancas con bordes discretos, azul marino en navegación y títulos, azul eléctrico en acción primaria, badges consistentes, accesibilidad WCAG 2.2 AA y responsive).
- Prohibido `any` (`strict: true`, `noUncheckedIndexedAccess: true`).
- Todos los identificadores de código en inglés; todos los textos visibles, etiquetas accesibles y mensajes de error en español.
- No se introducen cambios manuales en `src/api/generated/openapi.ts`.

## Modelo de datos y contratos del cliente

### 1. Re-exports OpenAPI (`src/api/generated/index.ts`)

```ts
export type MaintenanceStatus =
  RawSchemas['MaintenanceTaskResponseDto']['status'];
export type MaintenancePriority =
  RawSchemas['MaintenanceTaskResponseDto']['priority'];
export type MaintenanceFrequency =
  RawSchemas['MaintenanceTaskResponseDto']['frequency'];
export type MaintenanceOrganizationSummary =
  RawSchemas['MaintenanceOrganizationSummaryDto'];
export type MaintenanceUserSummary = RawSchemas['MaintenanceUserSummaryDto'];
export type MaintenanceAssetSummary = RawSchemas['MaintenanceAssetSummaryDto'];
export type MaintenanceTaskResponse = RawSchemas['MaintenanceTaskResponseDto'];
export type MaintenanceTaskListMeta = RawSchemas['MaintenanceTaskListMetaDto'];
export type MaintenanceTaskListResponse =
  RawSchemas['MaintenanceTaskListResponseDto'];
export type CreateMaintenanceTaskRequest =
  RawSchemas['CreateMaintenanceTaskDto'];
export type UpdateMaintenanceTaskRequest =
  RawSchemas['UpdateMaintenanceTaskDto'];
export type ListMaintenanceTasksQuery = NonNullable<
  operations['MaintenanceController_findAll']['parameters']['query']
>;
```

### 2. Query keys (`src/lib/query-keys.ts`)

`queryKeys.maintenance` ya está definido en `src/lib/query-keys.ts` (`all`, `list`, `detail`) y se reutiliza sin cambios.

### 3. Ampliación RBAC (`src/permissions/permissions.ts`)

```ts
export type MaintenanceAction = 'read' | 'create' | 'edit' | 'delete';
```

Reglas de `canAccessMaintenance(ctx, action)` con `target = ctx.targetOrganization`:

- `PLATFORM_ADMIN` (`PLATFORM`) o `ctx.scope === 'NONE'`: `false` para toda acción.
- `isMspActor`: `(ctx.scope === 'MSP' || ctx.scope === 'CLIENT') && (ctx.role === 'MSP_ADMIN' || ctx.role === 'MSP_TECHNICIAN')`.
- `isClientActor`: `ctx.scope === 'CLIENT' && (ctx.role === 'CLIENT_ADMIN' || ctx.role === 'CLIENT_USER')`.
- Sin `targetOrganization` (navegación, `RequirePermission` y vista agregada MSP):
  - `read`: `true` para `isMspActor || isClientActor`.
  - `create`: `true` para `isMspActor` (el modal exigirá elegir una `CLIENT` activa en sesión `MSP`); `false` para `CLIENT_ADMIN` y `CLIENT_USER`.
  - `edit`, `delete`: `false` cuando `target === null`.
- Con `targetOrganization`:
  - Si `target.type !== 'CLIENT'`: `false` para toda acción.
  - Si `target.status === 'SUSPENDED'`: solo `read` es `true` para `isMspActor || isClientActor`; `create`, `edit` y `delete` son `false`.
  - `read`: `true` para `isMspActor || isClientActor`.
  - `create`, `edit`: `true` para `isMspActor`; `false` para `isClientActor`.
  - `delete`: `true` exclusivamente para `MSP_ADMIN` (`(ctx.scope === 'MSP' || ctx.scope === 'CLIENT') && ctx.role === 'MSP_ADMIN'`); `false` para `MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER`.

Helpers por instancia en `permissions.ts`:

```ts
export interface MaintenancePermissionSubject {
  organizationId: string;
  organization: Pick<MaintenanceOrganizationSummary, 'id' | 'status'>;
  status: MaintenanceStatus;
}
```

- `canAccessMaintenanceTaskInstance(ctx, task, action)`: valida `ctx.scope !== 'NONE' && ctx.scope !== 'PLATFORM'`, que en `ctx.scope === 'CLIENT'` se cumpla `ctx.organizationId === task.organizationId`, construye `targetOrganization: { id: task.organization.id, type: 'CLIENT', status: task.organization.status }` y delega a `can(taskCtx, 'maintenance', action)`.
- `canViewMaintenanceTask(ctx, task)`: `canAccessMaintenanceTaskInstance(ctx, task, 'read')`.
- `canEditMaintenanceTask(ctx, task)`: `task.status !== 'COMPLETED' && task.status !== 'CANCELLED' && canAccessMaintenanceTaskInstance(ctx, task, 'edit')`.
- `canDeleteMaintenanceTask(ctx, task)`: `canAccessMaintenanceTaskInstance(ctx, task, 'delete')`.

### 4. Capa API (`src/features/maintenance/api/maintenance-api.ts`)

- `MAINTENANCE_PAGE_SIZE = 20`.
- `MaintenanceAssignmentFilter = 'ALL' | 'UNASSIGNED' | 'MINE'` (solo usado en UI MSP: `'UNASSIGNED'` mapea a `unassigned: true`; `'MINE'` mapea a `assignedToId: currentUserId`; nunca se combinan `assignedToId` y `unassigned`).
- `MaintenanceOverdueFilter = 'ALL' | 'OVERDUE' | 'ON_TIME'` (`'OVERDUE'` mapea a `overdue: true`; `'ON_TIME'` mapea a `overdue: false`).
- `listMaintenanceTasks(query, signal)` → `GET /api/maintenance`
- `getMaintenanceTask(id, signal)` → `GET /api/maintenance/:id`
- `createMaintenanceTask(payload)` → `POST /api/maintenance`
- `updateMaintenanceTask(id, payload)` → `PATCH /api/maintenance/:id`
- `deleteMaintenanceTask(id)` → `DELETE /api/maintenance/:id`

### 5. Esquemas Zod (`src/features/maintenance/schemas/maintenance-schema.ts`)

- Constantes alineadas al backend (`backend/src/modules/maintenance/maintenance.constants.ts`):
  - `TITLE`: `3..160` caracteres tras `trim()`, sin caracteres de control (`/^[^\p{Cc}]+$/u`).
  - `TEXT` (`description`, `completionNotes`, `cancellationReason`): `1..4000` caracteres tras `trim()`, sin caracteres de control salvo `\n`, `\r`, `\t` (`/^(?:[^\p{Cc}]|[\n\r\t])+$/u`).
- `createMaintenanceTaskFormSchema`: valida `organizationId` (exigido en submit cuando `scope === 'MSP'`), `title`, `description`, `priority`, `frequency`, `scheduledAtLocal` (string `datetime-local` válido convertible a ISO 8601 UTC), `assignedToId` y `assetId`.
- `editMaintenanceTaskFormSchema`: valida `title`, `description`, `priority`, `frequency`, `scheduledAtLocal`, `assignedToId` y `assetId`. En `PATCH`, solo se envían los campos modificados respecto al snapshot original (envío delta) y se omite `scheduledAt` si `task.status !== 'SCHEDULED'`.
- `completeMaintenanceTaskSchema` (`completionNotes` opcional) y `cancelMaintenanceTaskSchema` (`cancellationReason` opcional).

## Plan de implementación

1. **Contratos y permisos base:** Agregar los re-exports OpenAPI en `frontend/src/api/generated/index.ts` e implementar `MaintenanceAction`, `canAccessMaintenance`, `canAccessMaintenanceTaskInstance` y los helpers por tarea en `frontend/src/permissions/permissions.ts`.
2. **Capa API, esquemas y formateadores:** Implementar `src/lib/maintenance-labels.ts`, `src/features/maintenance/lib/maintenance-formatters.ts` (incluyendo conversión bidireccional segura entre ISO UTC y `datetime-local`), `src/features/maintenance/api/maintenance-api.ts` y `src/features/maintenance/schemas/maintenance-schema.ts`.
3. **Hooks de datos y resolución de cliente MSP:** Implementar `src/features/maintenance/hooks/use-maintenance.ts` y `src/features/maintenance/hooks/use-maintenance-client-filter.ts` (manejo de cliente opcional por rol `MSP_ADMIN` vs `MSP_TECHNICIAN` sin disparar `403`, y hooks de opciones para técnicos y activos respetando permisos).
4. **Componentes de listado, detalle y transiciones:** Implementar `MaintenanceToolbar`, `MaintenanceTable`, `MaintenanceDetailSheet` y `MaintenanceStatusActionDialog` siguiendo `doc/ui/visual-guidelines.md` y `doc/ui/references/02-dashboard/dashboard.png` (badges de estado, prioridad, frecuencia e `isOverdue`, estados vacío/error, acciones rápidas Iniciar / Volver a programada / Completar / Cancelar con captura de `completionNotes` / `cancellationReason`, y toast informativo al generar recurrencia).
5. **Diálogos de alta, edición y baja:** Implementar `MaintenanceCreateDialog`, `MaintenanceEditDialog` (envío delta y bloqueo de `scheduledAt` cuando `status !== 'SCHEDULED'`) y `MaintenanceDeleteDialog` (confirmación con código `MNT-XXXX`).
6. **Integración de página y enrutamiento:** Implementar `MaintenancePage` (encabezado `<h1>Mantenimiento preventivo</h1>` desde el primer frame, botón primario en azul eléctrico, filtros sincronizados en `URLSearchParams` y vista responsive) y conectarla en `src/app/router/app-router.tsx` reemplazando el `PlaceholderPage` de `/maintenance`.
7. **Creación de pruebas y verificación final:** Crear y actualizar todas las suites de pruebas (`permissions.spec.ts`, `maintenance-formatters.spec.ts`, `maintenance-api.spec.ts`, `maintenance-schema.spec.ts`, specs de hooks, `app-router.spec.tsx` si referencia el placeholder de mantenimiento y `src/features/maintenance/__tests__/maintenance-page.spec.tsx` cubriendo todos los roles, `SUSPENDED`, estados terminales, `isOverdue`, recurrencia, errores HTTP y filtros en URL) y ejecutar `npx tsc --noEmit`, `npm run lint` y `npm test` en `frontend/` hasta obtener 0 errores y 100 % de pruebas aprobadas.

## Criterios de aceptación

- [ ] `PLATFORM_ADMIN` no ve «Mantenimiento» en la navegación y recibe acceso denegado en `/maintenance`.
- [ ] En sesión `MSP`, `/maintenance` carga por defecto el listado agregado de todas las organizaciones `CLIENT` sin exigir `organizationId`, y permite filtrar opcionalmente por cliente (`MSP_ADMIN` vía `/api/organizations`, `MSP_TECHNICIAN` vía `authStore.organizations` sin disparar `403`).
- [ ] En todos los roles, el estado `ACTIVE` | `SUSPENDED` de la organización de cada tarea se obtiene directamente de `task.organization.status` sin inventar campos en `OrganizationOption`.
- [ ] En sesión `CLIENT`, `/maintenance` opera sobre `activeOrganization` sin selector de empresa; `CLIENT_ADMIN` y `CLIENT_USER` ven todas las tareas de su organización en modo estrictamente de solo lectura (sin botones ni acciones de creación, edición, transición o eliminación).
- [ ] La toolbar sincroniza `?organizationId=&page=&search=&status=&priority=&frequency=&overdue=&assignment=` con `URLSearchParams`, aplicando debounce de `300 ms` en búsqueda y evitando combinar `assignedToId` con `unassigned`.
- [ ] La tabla y el detalle muestran un indicador visual claro cuando `task.isOverdue === true` y respetan el orden determinístico recibido del backend (`scheduledAt ASC, id ASC`) con paginación de `limit = 20`.
- [ ] `MSP_ADMIN` y `MSP_TECHNICIAN` pueden crear tareas seleccionando una `CLIENT` activa, `scheduledAt` en hora local convertido a ISO 8601 UTC, activo opcional de esa `CLIENT` y técnico asignado (`MSP_ADMIN` vía picker paginado en `GET /api/users`; `MSP_TECHNICIAN` con «Sin asignar» | «Asignarme a mí» sin disparar `GET /api/users`).
- [ ] `MSP_ADMIN` y `MSP_TECHNICIAN` pueden editar tareas no terminales (`SCHEDULED`, `IN_PROGRESS`) con envío delta en `PATCH`, bloqueando la edición de `scheduledAt` en la UI cuando `task.status !== 'SCHEDULED'`.
- [ ] `MSP_ADMIN` y `MSP_TECHNICIAN` pueden ejecutar transiciones rápidas (`SCHEDULED <-> IN_PROGRESS`, `-> COMPLETED` con `completionNotes` opcionales, `-> CANCELLED` con `cancellationReason` opcional); al completar una tarea con `frequency !== 'NONE'`, se invalida el listado y se muestra un toast indicando la generación automática de la siguiente instancia.
- [ ] Tareas en estado `COMPLETED` o `CANCELLED` deshabilitan edición y transiciones en la UI; tareas con `task.organization.status === 'SUSPENDED'` muestran estado de solo lectura y deshabilitan edición, transiciones y eliminación.
- [ ] Solo `MSP_ADMIN` visualiza y ejecuta la baja lógica (`DELETE /api/maintenance/:id`) mediante confirmación con el código `MNT-XXXX` (disponible en cualquier estado mientras `task.organization.status !== 'SUSPENDED'`).
- [ ] La interfaz de `/maintenance` respeta `doc/ui/references/02-dashboard/dashboard.png` y `doc/ui/visual-guidelines.md` (tema claro, superficies blancas con bordes discretos, azul marino en títulos/navegación, azul eléctrico en acción primaria, badges consistentes, WCAG 2.2 AA y responsive).
- [ ] Todas las pruebas unitarias y de integración (`maintenance-page.spec.tsx`, permisos, API, esquemas, formateadores y hooks) más `npx tsc --noEmit`, `npm run lint` y `npm test` en `frontend/` pasan en el paso final sin errores ni modificaciones en `backend/` ni en `openapi.ts`.

## Decisiones tomadas y descartadas

- **Alcance exclusivo en `frontend/` sobre los 5 endpoints reales de `/api/maintenance` (tomada):** El backend (SPEC 08) y sus tipos OpenAPI ya están completos y verificados; se descartó ampliar el backend en esta spec.
- **Tabla paginada (`limit = 20`) con vista agregada MSP y filtros en URL (tomada):** Mantiene consistencia operativa con Inventario (SPEC 15) y Tickets (SPEC 16), dejando una eventual vista calendario para una spec futura.
- **Acciones rápidas de ciclo de vida en drawer/tabla + diálogo de edición general (tomada):** Separa claramente la captura de `completionNotes` / `cancellationReason` al cerrar o cancelar de la edición de atributos generales, evitando errores `400`/`409` por combinaciones inválidas con `scheduledAt` o notas.
- **Pickers degradados seguros para `MSP_TECHNICIAN` y `datetime-local` nativo convertido a UTC (tomada):** Evita llamadas `403` a `/api/organizations` y `/api/users` por parte de técnicos MSP y evita instalar nuevas dependencias para selección de fecha y hora.

## Riesgos identificados

- **Diferencia de zona horaria entre navegador (`datetime-local`) y backend (UTC):** Mitigado mediante helpers puros y testeados que convierten el valor local de `datetime-local` a ISO 8601 UTC explícito (`toISOString()`) al enviar y lo formatean a hora local del usuario al editar.
- **Desincronización de `authStore.organizations` para `MSP_TECHNICIAN` o filtro URL por `CLIENT` `SUSPENDED` sin tareas:** Mismo comportamiento documentado en SPEC 16; `POST`/`PATCH`/`DELETE` en backend validan el estado real y devuelven `404`/`409` manejados por `formatApiErrorMessage`.
- **Limitación funcional de `MSP_TECHNICIAN` al no poder listar técnicos vía `/api/users`:** Documentado explícitamente como restricción del contrato actual del backend; solo dispone de «Sin asignar» y «Asignarme a mí».
