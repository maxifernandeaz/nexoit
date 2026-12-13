# SPEC 15 — Inventario IT de activos en el frontend

> **Estado:** implementado
> **Depende de:** SPEC 01, SPEC 06, SPEC 11, SPEC 12, SPEC 13, SPEC 14
> **Fecha:** 2026-12-08
> **Rama sugerida:** `spec-15-inventario-it`
> **Objetivo:** Implementar en `frontend/` la gestión autenticada del inventario IT de las organizaciones `CLIENT` sobre `/api/assets`, con selección de empresa cliente, listado paginado con filtros en URL, alta, edición (datos, estado y responsable), detalle en drawer y baja lógica con confirmación, sin modificar el backend.

## Historial de cambios

- **v1 (2026-12-08):** Versión inicial en estado `Draft`. Alcance CRUD completo sobre `/api/assets` reutilizando el patrón de SPEC 13/14 (tabla paginada, filtros en URL, drawer y modales), selección de empresa cliente obligatoria para sesiones MSP, edición de `specifications` con editor clave/valor y asignación de responsable acotada a roles con acceso a `/api/users`.

## Por qué existe esta spec

La SPEC 06 implementó en el backend el módulo de inventario (`/api/assets`), la entidad `Asset` y sus reglas de asignación, estado y unicidad. La SPEC 11 construyó la infraestructura HTTP, el motor RBAC `can(ctx, resource, action)` y el `AppShell`; la SPEC 12 cerró autenticación y protección de rutas; la SPEC 13 fijó el patrón de módulos operativos (tabla paginada `limit = 20`, filtros en `URLSearchParams`, drawer de detalle y diálogos); la SPEC 14 introdujo el selector de organización objetivo reutilizable y los patrones de permisos por fila.

La ruta `/assets` sigue mostrando `PlaceholderPage`. Esta spec la convierte en un módulo operativo que consume el contrato real de `/api/assets`, reutilizando `apiClient`, los tipos OpenAPI, `queryKeys.assets`, el aislamiento por `scopeKey`, el patrón de manejo de errores de SPEC 13/14 y los primitivos UI existentes.

## Alcance

**Incluido:**

- Re-exportación de tipos OpenAPI de inventario en `frontend/src/api/generated/index.ts` (`AssetCategory`, `AssetStatus`, `AssetResponse`, `AssetOrganizationSummary`, `AssetAssignedUserSummary`, `AssetListMeta`, `AssetListResponse`, `CreateAssetRequest`, `UpdateAssetRequest`, `ListAssetsQuery`) sin editar `openapi.ts`.
- Ampliación de `frontend/src/permissions/permissions.ts` con `AssetAction` (`read` | `create` | `edit` | `delete`), la matriz `canAccessAssets` y el helper `canAssignAsset`, manteniendo intactas las reglas de `organizations`, `users` e `invitations`. Se actualiza `permissions.spec.ts`.
- Extensión no disruptiva del selector de organización objetivo (`TargetOrganizationSelector`, `TargetOrganizationPickerDialog`) con un filtro opcional por tipo de organización para reutilizarlo en Inventario sin alterar Usuarios ni Invitaciones.
- Resolución de empresa cliente objetivo para Inventario:
  - Roles `CLIENT` (`CLIENT_ADMIN`, `CLIENT_USER`): la empresa cliente es su `activeOrganization`; el selector es una etiqueta estática y se ignoran valores de `organizationId` ajenos.
  - Roles MSP (`MSP_ADMIN`, `MSP_TECHNICIAN`) en sesión `MSP`: **sin default**; el usuario debe seleccionar una empresa `CLIENT` de su MSP (selector filtrado a `CLIENT`). Hasta resolverla no se consulta `/api/assets` y se muestra un estado que invita a seleccionar una empresa cliente.
- Capa API de inventario (`src/features/assets/api/assets-api.ts`) sobre `apiClient` (`listAssets`, `getAsset`, `createAsset`, `updateAsset`, `deleteAsset`) con los parámetros y ubicación de `organizationId` según el contrato real.
- Validación de formularios con `react-hook-form` + `zod` (`src/features/assets/schemas/asset-schema.ts`) alineada con `CreateAssetDto`/`UpdateAssetDto`, normalización de campos textuales y helper de `specifications`.
- Hooks de TanStack Query (`src/features/assets/hooks/use-assets.ts`) con `scopeKey` reactivo (`deriveScopeKey`), `enabled: status === 'authenticated' && !isTransitioningContext` y `organizationId` objetivo cuando aplica, propagación de `AbortSignal`, invalidación de lista y `removeQueries` del detalle tras `delete`.
- Página `/assets` (`AssetsPage`) reemplazando el placeholder en `AppRouter`:
  - Encabezado `<h1>Inventario IT</h1>` renderizado desde el primer frame (también en carga/error) para no romper `app-router.spec.tsx`.
  - Toolbar con selector de empresa cliente (solo MSP), búsqueda por texto (debounce `300 ms`), filtro de categoría, filtro de estado y filtro de asignación (`Todos` | `Asignados` | `Sin asignar`), sincronizados con `URLSearchParams` (`?organizationId=&page=&search=&category=&status=&assignment=`).
  - Tabla paginada (`limit = 20`) con nombre/etiqueta del activo, categoría, estado, responsable, ubicación y acciones por fila según permisos, más estados de carga, vacío, error y página fuera de rango.
  - Drawer de detalle (`AssetDetailSheet`) consumiendo `GET /api/assets/:id`.
  - Modal de alta y edición (`AssetFormDialog`) con datos generales, categoría, estado, responsable y `specifications`; envío delta en `PATCH`.
  - Diálogo de baja lógica (`AssetDeleteDialog`) con confirmación reforzada escribiendo el `assetTag` exacto (o el `name` si no hay `assetTag`).
  - Aviso y solo lectura cuando la empresa cliente objetivo está `SUSPENDED`.
- Editor de `specifications` clave/valor (`AssetSpecificationsEditor`) limitado a valores `string | number | boolean` y a las restricciones del backend (máx. 30 claves, 8 KB, claves prohibidas).
- Selector de responsable (`AssetAssigneePicker`) alimentado por `GET /api/users` filtrado a la empresa cliente objetivo y a memberships activas; disponible solo cuando el actor puede leer usuarios de esa empresa.
- Pruebas unitarias y de integración en Vitest + Testing Library para permisos, API, esquemas, editor de especificaciones, picker de responsable, página y flujos de punta a punta contra mocks HTTP.

**Fuera del alcance (specs futuras):**

- Cualquier modificación en `backend/` (controladores, servicios, DTOs, guards o migraciones).
- Instalación de dependencias npm adicionales.
- Integración de activos con tickets (SPEC 07), mantenimiento preventivo (SPEC 08) o KPIs del dashboard (SPEC 09).
- Importación/exportación masiva, adjuntos, códigos QR o etiquetas imprimibles.
- Historial dedicado de asignaciones y restauración de activos con baja lógica.
- Activos lógicos de software, licencias o suscripciones, y activos de la propia organización `MSP`.
- Sincronización multi-pestaña de cambios de inventario (`BroadcastChannel`).
- Vista agregada "todos los clientes" para MSP, acciones masivas y ordenamiento por columnas distintas del orden del backend.

## Decisiones heredadas que no se reabren

- El backend es la única autoridad de autorización, aislamiento multi-tenant, validación de `assignedUserId`, unicidad de `assetTag` y transiciones de estado.
- `PLATFORM_ADMIN` no accede a `/api/assets` (`403`); el enlace de navegación permanece oculto.
- Los activos solo pertenecen a organizaciones `CLIENT`; no existen activos de una `MSP`.
- `CLIENT_USER` es de solo lectura sobre todos los activos de su `CLIENT`.
- `MSP_TECHNICIAN` puede `read`, `create` y `edit`, pero no `delete`.
- `DELETE /api/assets/:id` lo realizan exclusivamente `MSP_ADMIN` y `CLIENT_ADMIN`.
- Lectura permitida sobre una `CLIENT` `SUSPENDED`; toda mutación sobre `SUSPENDED` responde `409` en backend y se deshabilita en la UI.
- `organizationId` se envía según el contrato real: en query para `list`; en body para `create`; ausente en `update` (inmutable) y en `delete`. Siempre lo valida el backend.
- Prohibido `any` (`strict: true`, `noUncheckedIndexedAccess: true`).
- Todos los identificadores de código en inglés; todos los textos visibles, etiquetas accesibles y mensajes de error en español.
- No se introducen cambios manuales en `src/api/generated/openapi.ts`.
- El patrón de UI de SPEC 13/14 (toolbar + tabla paginada `limit = 20` + drawer + diálogos + filtros en URL) se reutiliza sin nuevas dependencias.

## Modelo de datos y contratos del cliente

### 1. Re-exports OpenAPI (`src/api/generated/index.ts`)

```ts
export type AssetCategory = RawSchemas['AssetResponseDto']['category'];
export type AssetStatus = RawSchemas['AssetResponseDto']['status'];
export type AssetOrganizationSummary = RawSchemas['AssetOrganizationSummaryDto'];
export type AssetAssignedUserSummary =
  RawSchemas['AssetAssignedUserSummaryDto'];
export type AssetResponse = RawSchemas['AssetResponseDto'];
export type AssetListMeta = RawSchemas['AssetListMetaDto'];
export type AssetListResponse = RawSchemas['AssetListResponseDto'];
export type CreateAssetRequest = RawSchemas['CreateAssetDto'];
export type UpdateAssetRequest = RawSchemas['UpdateAssetDto'];
export type ListAssetsQuery = NonNullable<
  operations['InventoryController_findAll']['parameters']['query']
>;
```

### 2. Ampliación RBAC (`src/permissions/permissions.ts`)

```ts
export type AssetAction = 'read' | 'create' | 'edit' | 'delete';
export type PermissionAction =
  | OrganizationAction
  | UserAction
  | InvitationAction
  | AssetAction
  | RouteAccessAction;
```

`can(ctx, resource, action)` delega a `canAccessAssets(ctx, action)` cuando `resource === 'assets'` y `action` es `read | create | edit | delete`. Se conserva primero el guard `ctx.scope === 'NONE'`.

Reglas de `canAccessAssets(ctx, action)` con `target = ctx.targetOrganization`:

- `PLATFORM_ADMIN` (`PLATFORM`): `false` para toda acción.
- Sin `targetOrganization` (navegación y `RequirePermission`): `read` es `true` para `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER` en sesión de tenant; `create`, `edit` y `delete` son `false`.
- Con `targetOrganization`: si `target.type !== 'CLIENT'`, `false` para toda acción.
- Con `targetOrganization` de tipo `CLIENT`:
  - Si `target.status === 'SUSPENDED'`: solo `read` es `true` para los roles autorizados; `create`, `edit` y `delete` son `false`.
  - `read`: `true` para `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER`.
  - `create` y `edit`: `true` para `MSP_ADMIN`, `MSP_TECHNICIAN` y `CLIENT_ADMIN`; `false` para `CLIENT_USER`.
  - `delete`: `true` para `MSP_ADMIN` y `CLIENT_ADMIN`; `false` para `MSP_TECHNICIAN` y `CLIENT_USER`.

Matriz de `canAccessAssets(ctx, action)` (target = `ctx.targetOrganization`):

| Contexto de sesión | `targetOrganization` | `read` | `create` | `edit` | `delete` |
| --- | --- | --- | --- | --- | --- |
| `PLATFORM_ADMIN` (`PLATFORM`) | cualquiera | `false` | `false` | `false` | `false` |
| `MSP_ADMIN` (`MSP`) | `null` (nav/ruta) | `true` | `false` | `false` | `false` |
| `MSP_ADMIN` (`MSP`) | `CLIENT` (`ACTIVE`) | `true` | `true` | `true` | `true` |
| `MSP_ADMIN` (`MSP`) | `CLIENT` (`SUSPENDED`) | `true` | `false` | `false` | `false` |
| `MSP_ADMIN` (`MSP`) | `MSP` | `false` | `false` | `false` | `false` |
| `MSP_TECHNICIAN` (`MSP`) | `null` (nav/ruta) | `true` | `false` | `false` | `false` |
| `MSP_TECHNICIAN` (`MSP`) | `CLIENT` (`ACTIVE`) | `true` | `true` | `true` | `false` |
| `MSP_TECHNICIAN` (`MSP`) | `CLIENT` (`SUSPENDED`) | `true` | `false` | `false` | `false` |
| `MSP_ADMIN` / `MSP_TECHNICIAN` (`CLIENT`) | `null` (nav/ruta) | `true` | `false` | `false` | `false` |
| `MSP_ADMIN` (`CLIENT`) | `CLIENT` propia (`ACTIVE`) | `true` | `true` | `true` | `true` |
| `MSP_TECHNICIAN` (`CLIENT`) | `CLIENT` propia (`ACTIVE`) | `true` | `true` | `true` | `false` |
| `CLIENT_ADMIN` (`CLIENT`) | `null` (nav/ruta) | `true` | `false` | `false` | `false` |
| `CLIENT_ADMIN` (`CLIENT`) | `CLIENT` propia (`ACTIVE`) | `true` | `true` | `true` | `true` |
| `CLIENT_ADMIN` (`CLIENT`) | `CLIENT` propia (`SUSPENDED`, defensivo) | `true` | `false` | `false` | `false` |
| `CLIENT_USER` (`CLIENT`) | `null` (nav/ruta) | `true` | `false` | `false` | `false` |
| `CLIENT_USER` (`CLIENT`) | `CLIENT` propia (`ACTIVE`) | `true` | `false` | `false` | `false` |
| Cualquier otro rol/ámbito | cualquiera | `false` | `false` | `false` | `false` |

Restricción de asignación de responsable:

```ts
export function canAssignAsset(ctx: PermissionContext): boolean {
  return can(ctx, 'assets', 'edit') && can(ctx, 'users', 'read');
}
```

`canAssignAsset` es `true` solo para `MSP_ADMIN` en sesión `MSP` y para `CLIENT_ADMIN` en sesión `CLIENT`. Es `false` para `MSP_TECHNICIAN` y para `MSP_ADMIN` en sesión `CLIENT` (ambos reciben `403` en `GET /api/users`), por lo que el responsable es de solo lectura para ellos.

### 3. Capa API de inventario (`src/features/assets/api/assets-api.ts`)

```ts
export const ASSETS_PAGE_SIZE = 20;
export const MAX_SEARCH_LENGTH = 100;

export type AssignmentFilter = 'ALL' | 'ASSIGNED' | 'UNASSIGNED';

export interface ListAssetsParams {
  organizationId: string;
  page: number;
  limit: number;
  category?: AssetCategory;
  status?: AssetStatus;
  unassigned?: boolean;
  search?: string;
}

export type CreateAssetPayload = CreateAssetRequest;
export type UpdateAssetPayload = UpdateAssetRequest;
```

Operaciones sobre `apiClient`:

- `listAssets(params, signal)`: `GET /assets` con `organizationId`, `page`, `limit`, `category?`, `status?`, `unassigned?`, `search?`. `search` se recorta a `100` y se omite si `trim() === ''`; `unassigned` solo se envía como `true`/`false` cuando el filtro de asignación no es `ALL`.
- `getAsset(id, signal)`: `GET /assets/:id`.
- `createAsset(payload)`: `POST /assets` con body `CreateAssetDto` (`organizationId` de la empresa cliente objetivo incluido).
- `updateAsset(id, payload)`: `PATCH /assets/:id` con body delta `UpdateAssetDto` (sin `organizationId`).
- `deleteAsset(id)`: `DELETE /assets/:id` (`204 No Content`, sin query ni body).

Ubicación de `organizationId` por operación (contrato verificado en backend):

| Operación | Endpoint | Ubicación | Observaciones |
| --- | --- | --- | --- |
| `listAssets` | `GET /api/assets` | query | Obligatorio en la UI (empresa cliente objetivo resuelta). En sesión `CLIENT` coincide con `auth.orgId`. |
| `getAsset` | `GET /api/assets/:id` | ausente | El backend deriva el ámbito del activo. |
| `createAsset` | `POST /api/assets` | body | Obligatorio en sesión `MSP`; en sesión `CLIENT` coincide con `auth.orgId`. |
| `updateAsset` | `PATCH /api/assets/:id` | ausente | `organizationId` es inmutable; enviarlo produce `400`. |
| `deleteAsset` | `DELETE /api/assets/:id` | ausente | El backend deriva el ámbito del activo. |

### 4. Esquemas de validación (`src/features/assets/schemas/`)

Límites alineados con `CreateAssetDto`/`UpdateAssetDto` (SPEC 06):

```ts
export const ASSET_NAME_MIN = 2;
export const ASSET_NAME_MAX = 120;
export const ASSET_TAG_MAX = 64;
export const ASSET_BRAND_MAX = 100;
export const ASSET_MODEL_MAX = 100;
export const ASSET_SERIAL_MAX = 120;
export const ASSET_LOCATION_MAX = 160;
export const ASSET_NOTES_MAX = 2000;

export const ASSET_CATEGORIES = [
  'WORKSTATION',
  'LAPTOP',
  'SERVER',
  'NETWORK',
  'PRINTER',
  'PERIPHERAL',
  'MOBILE',
  'OTHER',
] as const;

export const ASSET_STATUSES = [
  'ACTIVE',
  'IN_STOCK',
  'IN_MAINTENANCE',
  'RETIRED',
] as const;

export const CREATE_ASSET_STATUSES = ['ACTIVE', 'IN_STOCK', 'IN_MAINTENANCE'] as const;
```

Normalización (idéntica al backend):

- `name`: `trim()`, longitud `2..120`, sin caracteres de control (`\p{Cc}`).
- `assetTag`: `trim().toUpperCase()`, `1..64`, sin `\p{Cc}`; vacío se normaliza a `null`.
- `brand` / `model`: `trim()`, `1..100`, sin `\p{Cc}`; vacío → `null`.
- `serialNumber`: `trim()`, `1..120`, sin `\p{Cc}`; vacío → `null`.
- `location`: `trim()`, `1..160`, sin `\p{Cc}`; vacío → `null`.
- `notes`: `trim()`, `1..2000`, admite `\n`, `\r` y `\t`; vacío → `null`.
- `category`: enum `ASSET_CATEGORIES`.
- `status`: enum `ASSET_STATUSES`; en creación solo `CREATE_ASSET_STATUSES`.
- `assignedUserId`: UUID v4 o `null`.

Reglas de estado y asignación en el formulario:

- En creación, el estado por defecto es `ACTIVE` y el responsable es opcional.
- Si el estado es `IN_STOCK` o `RETIRED`, el responsable debe quedar vacío: el picker se deshabilita y el valor se limpia.
- En edición, si el estado actual es `RETIRED`, el estado queda bloqueado en `RETIRED` (terminal) y el responsable se muestra vacío; solo se editan datos generales.
- Al cambiar el estado a `IN_STOCK` o `RETIRED`, se limpia el responsable.
- El responsable solo es editable cuando `canAssignAsset(targetCtx) === true`; en caso contrario se muestra el responsable actual como texto de solo lectura.

Envío delta en `PATCH`:

- Se comparan los valores normalizados contra los iniciales y se envía solo lo modificado.
- Los campos textuales anulables se envían como `null` cuando se limpian.
- `assignedUserId` se envía solo si cambió (UUID o `null`).
- `specifications` se envía solo si cambió (objeto completo o `null`).
- Si no hay cambios, «Guardar» permanece deshabilitado y no se envía la petición.

### 5. `specifications` (editor clave/valor)

```ts
export type AssetSpecificationValue = string | number | boolean | null;
export type AssetSpecifications = Record<string, AssetSpecificationValue>;

export const SPECIFICATIONS_MAX_KEYS = 30;
export const SPECIFICATIONS_MAX_BYTES = 8192;
export const SPECIFICATION_KEY_MAX = 64;
export const SPECIFICATION_STRING_MAX = 500;

export function parseAssetSpecifications(input: unknown): AssetSpecifications | null;
```

Reglas del editor:

- Cada fila tiene `key`, `type` (`text` | `number` | `boolean`) y `value`.
- La clave se recorta, no puede quedar vacía, mide `1..64`, no admite `\p{Cc}` y no puede repetirse tras normalizar.
- Claves prohibidas: `__proto__`, `constructor`, `prototype`.
- Texto: máximo `500` caracteres sin `\p{Cc}`. Número: finito (`Number.isFinite`). Booleano: `true`/`false`.
- Máximo `30` claves y `8192` bytes UTF-8 del objeto serializado (`new TextEncoder().encode(JSON.stringify(...)).length`).
- `parseAssetSpecifications` convierte el `unknown` de la respuesta OpenAPI al tipo tipado sin `any`; descarta objetos anidados y arrays (no deberían existir según el contrato).

### 6. Filtros y URL (`src/features/assets/`)

Parámetros comunes: `organizationId` (UUID) y `page` (entero `>= 1`; inválido hace fallback a `1`).

- `search`: texto recortado; se omite si `trim() === ''`; se recorta a `100` antes de la petición.
- `category`: `ASSET_CATEGORIES`; ausente = todas.
- `status`: `ASSET_STATUSES`; ausente = todos.
- `assignment`: `ALL` | `ASSIGNED` | `UNASSIGNED`; `ASSIGNED` → `unassigned=false`, `UNASSIGNED` → `unassigned=true`, `ALL` → se omite.
- `limit` fijo en `20` (`ASSETS_PAGE_SIZE`).
- Modificar `search`, `category`, `status` o `assignment` reinicia `page` a `1`.
- Cambiar de empresa cliente actualiza `organizationId` y reinicia `page` a `1`; conserva `search`, `category`, `status` y `assignment`.
- Cuando `meta.totalPages > 0 && page > meta.totalPages`, se muestra estado vacío con acción «Volver a la página 1».
- Valores de `category`, `status` o `assignment` desconocidos se descartan (equivalen a «todos»).

### 7. Etiquetas y formateadores (`src/features/assets/lib/asset-formatters.ts`, `src/lib/asset-labels.ts`)

```ts
export const ASSET_CATEGORY_LABELS: Record<AssetCategory, string> = {
  WORKSTATION: 'Estación de trabajo',
  LAPTOP: 'Portátil',
  SERVER: 'Servidor',
  NETWORK: 'Red',
  PRINTER: 'Impresora',
  PERIPHERAL: 'Periférico',
  MOBILE: 'Móvil',
  OTHER: 'Otro',
};

export const ASSET_STATUS_LABELS: Record<AssetStatus, string> = {
  ACTIVE: 'Activo',
  IN_STOCK: 'En stock',
  IN_MAINTENANCE: 'En mantenimiento',
  RETIRED: 'Retirado',
};

export function formatAssetCategory(category: AssetCategory): string;
export function formatAssetStatus(status: AssetStatus): string;
export function assetStatusBadgeVariant(status: AssetStatus): 'active' | 'warning' | 'neutral' | 'danger';
export function formatAssetDate(value: string | null | undefined): string;
```

- `formatAssetDate` formatea en español con `Intl.DateTimeFormat('es', { dateStyle: 'medium' })`; un valor inválido o ausente devuelve `—`.
- `assetStatusBadgeVariant`: `ACTIVE` → `active`, `IN_STOCK` → `neutral`, `IN_MAINTENANCE` → `warning`, `RETIRED` → `danger`.

### 8. Manejo uniforme de errores HTTP (reutiliza `formatApiErrorMessage`)

- **`400`:** validación del backend (por ejemplo asignación inválida o combinación estado/responsable); mostrar `error.message` en `Alert` dentro del modal.
- **`403`:** acceso denegado; mostrar `error.message` en `Alert`.
- **`404`:** el activo o la empresa cliente desapareció; `toast.error(error.message || '...')`, cerrar modal/drawer e invalidar la lista.
- **`409`:** conflicto de estado o unicidad:
  - `assetTag` duplicado en la empresa cliente → mostrar `error.message` como error del campo `assetTag` (`setError`).
  - Activo `RETIRED` que intenta reactivarse, u organización `SUSPENDED` → mostrar `error.message` en `Alert` sin cerrar el modal.
- **`429`:** `formatApiErrorMessage` con `retryAfterSeconds` cuando exista.
- **`503` / red / timeout:** `Alert` recuperable con «Reintentar» en el listado o mensaje en el modal.
- **`401`:** delegado al interceptor de `apiClient` + `SessionBridge` (SPEC 11/12); no se maneja localmente.

## Flujos funcionales

### 1. Resolución de empresa cliente objetivo

1. **`CLIENT_ADMIN` y `CLIENT_USER`:** la empresa cliente es `activeOrganization`; el selector es una etiqueta estática (`TargetOrganizationSelector` con `canSelect=false`). Cualquier `organizationId` de la URL distinto se ignora; no se llama a `/api/organizations`.
2. **`MSP_ADMIN` y `MSP_TECHNICIAN` (sesión `MSP`):** no hay default.
   - Se lee `organizationId` de `URLSearchParams`; si es un UUID v4 válido se resuelve con `GET /api/organizations/:id`.
   - Si el id es inválido, no existe (`404`/`403`), o corresponde a una organización `MSP`, se descarta con `toast.error` cuando aplique y se muestra el estado «Seleccioná una empresa cliente».
   - Si no hay empresa cliente seleccionada no se consulta `/api/assets`.
   - La selección se hace con el picker filtrado a `CLIENT` (§2). Al elegir, se actualiza `organizationId` en la URL y se reinicia `page` a `1`.
3. Un fallo transitorio (`503`/red) al resolver la empresa cliente muestra `Alert` recuperable con «Reintentar» y no reemplaza la selección.

### 2. Selector de empresa cliente (MSP)

1. Reutiliza `TargetOrganizationSelector` y `TargetOrganizationPickerDialog` con las extensiones no disruptivas:
   - `typeFilter?: OrganizationType`: cuando es `'CLIENT'`, el picker excluye de la grilla las organizaciones `MSP`.
   - `emptyLabel?: string`: texto mostrado cuando no hay selección (por defecto `Sin organización seleccionada`; en Inventario, `Seleccioná una empresa cliente`).
   - `autoSelectSingle` por defecto `true` en Usuarios/Invitaciones; en Inventario se usa `false` para no seleccionar automáticamente.
2. El picker mantiene búsqueda server-side (debounce `300 ms`) y paginación (`limit = 20`) sobre `GET /api/organizations`.
3. Si la primera consulta sin búsqueda devuelve `meta.total === 0`, se muestra «No hay empresas cliente disponibles» y no se abre el picker.
4. Si no hay ninguna `CLIENT` autorizada, la página muestra el estado vacío «No hay empresas cliente disponibles».
5. La extensión del filtro por tipo es opcional y su valor por defecto (`undefined`) preserva el comportamiento actual de Usuarios e Invitaciones.

### 3. Página `/assets` (`src/features/assets/pages/assets-page.tsx`)

1. Accesible para `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER` vía `RequirePermission resource="assets"`. `PLATFORM_ADMIN` recibe `403` (`ForbiddenPage`) y no ve el enlace.
2. `<h1>Inventario IT</h1>` se renderiza siempre, incluso en carga/error, para no romper `app-router.spec.tsx`.
3. Toolbar: selector de empresa cliente (solo MSP), búsqueda con debounce `300 ms`, filtro de categoría (todas + `ASSET_CATEGORIES`), filtro de estado (todos + `ASSET_STATUSES`) y filtro de asignación (`Todos` | `Asignados` | `Sin asignar`).
4. Botón «Nuevo activo» visible cuando `can(targetCtx, 'assets', 'create')`.
5. Si la empresa cliente objetivo está `SUSPENDED`: `Alert` warning y deshabilitados «Nuevo activo», «Editar» y «Eliminar»; la lectura (listado y detalle) permanece habilitada.
6. Tabla: `Activo` (nombre; `assetTag` como `font-mono`), `Categoría`, `Estado` (badge), `Responsable` (`assignedUser.fullName` o `—`), `Ubicación` (`location` o `—`), `Creado` y `Acciones`.
7. Acciones por fila: «Ver detalle», «Editar» (`can(targetCtx, 'assets', 'edit')`) y «Eliminar» (`can(targetCtx, 'assets', 'delete')`).
8. La fila/nombre abre el drawer de detalle; los controles de acción usan el `targetCtx` resuelto.
9. Estados: carga (`Skeleton`), error (`Alert` + «Reintentar»), vacío por filtros, vacío sin activos, página fuera de rango (`page > meta.totalPages`) y organización no seleccionada.

### 4. Alta de activo (`AssetFormDialog`, modo creación)

1. Campos: `name` (requerido), `assetTag`, `category` (requerido), `status` (`ACTIVE` | `IN_STOCK` | `IN_MAINTENANCE`), `assignedUserId` (opcional, si `canAssignAsset`), `brand`, `model`, `serialNumber`, `location`, `notes` y `specifications`.
2. Valida con `zodResolver(createAssetSchema)`; normaliza campos según §4 del modelo de datos.
3. Al enviar: `POST /api/assets` con `organizationId` de la empresa cliente objetivo y los campos completos. El botón se deshabilita mientras `isPending`.
4. En éxito (`201`): `toast.success`, cerrar modal, abrir el detalle del activo creado (opcional) e invalidar `queryKeys.assets.all(scopeKey)`.
5. `409` de `assetTag` → `setError('assetTag', { message })`. `400`/`403`/`409` generales → `Alert` interno sin cerrar. `404` → `toast.error`, cerrar e invalidar. `429`/`503`/red → `Alert` con `formatApiErrorMessage`.

### 5. Edición de activo (`AssetFormDialog`, modo edición)

1. Valores iniciales desde el `AssetResponse` seleccionado (o desde el detalle).
2. `organizationId`, `createdAt` y `updatedAt` no se editan. La categoría y el estado se editan sujetos a las reglas de §4 del modelo de datos.
3. El botón «Guardar» permanece deshabilitado mientras no haya cambios normalizados; al enviar, se calcula el delta (`name`, `assetTag`, `category`, `status`, `assignedUserId`, `brand`, `model`, `serialNumber`, `location`, `notes`, `specifications`) y se envía solo lo modificado con `PATCH /api/assets/:id`.
4. En éxito (`200`): `toast.success`, `queryClient.setQueryData` del detalle, cerrar modal e invalidar `queryKeys.assets.all(scopeKey)`.
5. `409` de activo `RETIRED` o empresa cliente `SUSPENDED` → `Alert` interno sin cerrar e invalidar la lista para reflejar el estado real. `404` → `toast.error`, cerrar e invalidar. `400`/`403` → `Alert`.

### 6. Detalle de activo (`AssetDetailSheet`)

1. Consume `GET /api/assets/:id` al abrir.
2. Muestra: nombre, `assetTag`, categoría, estado, responsable (nombre + email), `brand`, `model`, `serialNumber`, `location`, `notes`, `specifications` (lista clave/valor), `createdAt`/`updatedAt` e identificadores (`id`, `organizationId`) en monoespaciado.
3. Si el activo está `RETIRED` o la empresa cliente está `SUSPENDED`, muestra un `Alert` warning.
4. Acciones del footer (editar, eliminar) filtradas por `can(targetCtx, 'assets', ...)`.
5. `404` al abrir: `toast.error`, cerrar drawer e invalidar la lista.

### 7. Baja de activo (`AssetDeleteDialog`)

1. Confirmación reforzada: se debe escribir el `assetTag` exacto; si el activo no tiene `assetTag`, se escribe el `name` exacto.
2. Al confirmar: `DELETE /api/assets/:id` (sin body ni query).
3. En éxito (`204`): `toast.success`, cerrar drawer/diálogo, `removeQueries` del detalle e invalidar `queryKeys.assets.all(scopeKey)`.
4. `409` de empresa cliente `SUSPENDED` → `Alert` interno sin cerrar. `404` → `toast.error`, cerrar e invalidar. `403` → `Alert`. `429`/`503`/red → `Alert` con `formatApiErrorMessage`.

### 8. Responsable (`AssetAssigneePicker`)

1. Disponible solo cuando `canAssignAsset(targetCtx) === true`.
2. Fuente de datos: `usersApi.listUsers({ organizationId: empresaClienteObjetivo, page, limit: 20, isActive: true, search })` con debounce `300 ms`.
3. Muestra `fullName` y `email`; solo permite seleccionar usuarios con `userIsActive === true`. La paginación es server-side (`limit = 20`) con búsqueda por texto.
4. Al seleccionar: fija `assignedUserId` y muestra el nombre; botón «Quitar asignación» que fija `null`.
5. Si el activo ya tiene responsable y el actor no puede asignar, el responsable se muestra como texto de solo lectura (con `assignedUser.fullName`).

## Estructura de archivos

Archivos nuevos o modificados en `frontend/`:

```text
frontend/
└── src/
    ├── api/
    │   └── generated/
    │       └── index.ts                          # Re-exports de inventario
    ├── lib/
    │   └── asset-labels.ts                        # NUEVO: etiquetas de categoría/estado
    ├── permissions/
    │   ├── permissions.ts                         # AssetAction + canAccessAssets + canAssignAsset
    │   └── permissions.spec.ts                    # Tests de matriz de assets
    ├── app/
    │   └── router/
    │       └── app-router.tsx                     # Reemplaza el placeholder de /assets
    └── features/
        ├── organizations/
        │   ├── hooks/
        │   │   └── use-target-organizations.ts    # (sin cambios) reutilizado por assets
        │   └── components/
        │       ├── target-organization-selector.tsx    # Props opcionales typeFilter/emptyLabel/autoSelectSingle
        │       └── target-organization-picker-dialog.tsx # Filtro opcional por tipo
        └── assets/
            ├── api/
            │   ├── assets-api.ts                  # NUEVO
            │   └── assets-api.spec.ts             # NUEVO
            ├── schemas/
            │   ├── asset-schema.ts                # NUEVO: validación/normalización
            │   ├── asset-schema.spec.ts           # NUEVO
            │   ├── asset-specifications.ts        # NUEVO: parser + validación de specs
            │   └── asset-specifications.spec.ts   # NUEVO
            ├── lib/
            │   └── asset-formatters.ts            # NUEVO: fechas y variantes de badge
            ├── hooks/
            │   ├── use-assets.ts                  # NUEVO: list/detail/create/update/delete
            │   ├── use-assets-target-organization.ts # NUEVO: resolución de CLIENT objetivo
            │   └── use-assignee-options.ts        # NUEVO: miembros activos de la CLIENT
            ├── components/
            │   ├── assets-toolbar.tsx             # NUEVO
            │   ├── assets-table.tsx               # NUEVO
            │   ├── asset-form-dialog.tsx          # NUEVO
            │   ├── asset-detail-sheet.tsx         # NUEVO
            │   ├── asset-delete-dialog.tsx        # NUEVO
            │   ├── asset-specifications-editor.tsx # NUEVO
            │   └── asset-assignee-picker.tsx      # NUEVO
            ├── pages/
            │   └── assets-page.tsx                # NUEVO
            └── __tests__/
                └── assets-page.spec.tsx           # NUEVO
```

No se crean primitivos UI nuevos: se reutilizan `dialog`, `sheet`, `table`, `input`, `label`, `alert`, `badge`, `button`, `dropdown-menu` y `skeleton` existentes. El editor de especificaciones usa inputs y selects nativos accesibles con `<Label>`.

## Plan de implementación

Cada paso deja el proyecto `frontend/` compilable, formateado y con pruebas ejecutables.

1. Re-exportar los tipos de inventario en `frontend/src/api/generated/index.ts`.
2. Ampliar `frontend/src/permissions/permissions.ts` con `AssetAction`, `canAccessAssets` y `canAssignAsset`, delegando desde `can()`, y actualizar `permissions.spec.ts` con la matriz de assets y la restricción de asignación.
3. Agregar `src/lib/asset-labels.ts` y `src/features/assets/lib/asset-formatters.ts` con etiquetas, variantes de badge y formato de fechas; añadir pruebas de formateo.
4. Implementar `src/features/assets/schemas/asset-schema.ts` (`createAssetSchema`, `updateAssetSchema`, normalización) y `asset-specifications.ts` (`parseAssetSpecifications`, límites de 30 claves, 8 KB y claves prohibidas) con sus pruebas unitarias.
5. Implementar `src/features/assets/api/assets-api.ts` con las cinco operaciones tipadas sobre `apiClient` y `assets-api.spec.ts` (verificando ubicación de `organizationId`, `unassigned` y `search` recortado).
6. Extender `TargetOrganizationSelector` y `TargetOrganizationPickerDialog` con props opcionales (`typeFilter`, `emptyLabel`, `autoSelectSingle`) sin alterar el comportamiento por defecto; ajustar sus pruebas si existen.
7. Implementar `src/features/assets/hooks/use-assets-target-organization.ts` (resolución forzada de `CLIENT` para MSP, `activeOrganization` para roles `CLIENT`) y `src/features/assets/hooks/use-assets.ts` (`useAssetsList`, `useAssetDetail`, `useCreateAsset`, `useUpdateAsset`, `useDeleteAsset`) con `scopeKey` reactivo, `enabled` por sesión y organización, `AbortSignal`, invalidación de lista y `removeQueries` del detalle.
8. Implementar `src/features/assets/hooks/use-assignee-options.ts` sobre `usersApi.listUsers` (memberships activas, paginación y búsqueda server-side) y `src/features/assets/components/asset-assignee-picker.tsx` (solo habilitado con `canAssignAsset`).
9. Construir `src/features/assets/components/` (`assets-toolbar`, `assets-table`, `asset-specifications-editor`, `asset-form-dialog`, `asset-detail-sheet`, `asset-delete-dialog`) y `src/features/assets/pages/assets-page.tsx` con filtros en URL, selección de CLIENT, estados de suspensión/vacío/error y confirmación por `assetTag`/`name`. Conectar en `app-router.tsx`.
10. Escribir `src/features/assets/__tests__/assets-page.spec.tsx` cubriendo `MSP_ADMIN` (selección de CLIENT, sin default), `MSP_TECHNICIAN` (sin eliminar, responsable read-only), `CLIENT_ADMIN` (CRUD en su CLIENT), `CLIENT_USER` (solo lectura), filtros, alta, edición delta con estado/asignación, `409` de `assetTag` y `RETIRED`, baja con confirmación, `404`/`429`/red y CLIENT `SUSPENDED`.
11. Verificación integral: ejecutar `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` y `npm run build` en `frontend/`; confirmar que `backend/` no fue modificado y actualizar el roadmap de `README.md`.

## Criterios de aceptación

- [x] `MSP_ADMIN` (sesión `MSP`) accede a `/assets`, no tiene empresa cliente por defecto, selecciona una `CLIENT` de su MSP y operar listado, detalle, alta, edición y baja.
- [x] `MSP_TECHNICIAN` (sesión `MSP`) accede a `/assets`, opera listado, detalle, alta y edición sobre la `CLIENT` seleccionada, no ve «Eliminar» y el responsable es de solo lectura.
- [x] `CLIENT_ADMIN` accede a `/assets` sobre su `CLIENT` activa con CRUD completo (incluida baja) y selector de empresa cliente como etiqueta estática.
- [x] `CLIENT_USER` accede a `/assets` en solo lectura: ve listado y detalle de todos los activos de su `CLIENT`, sin «Nuevo activo», «Editar» ni «Eliminar».
- [x] `PLATFORM_ADMIN` no accede a `/assets` (enlace oculto y `ForbiddenPage`).
- [x] `AssetsPage` renderiza `<h1>Inventario IT</h1>` desde el primer render sin romper `app-router.spec.tsx`.
- [x] Para MSP, el selector de empresa cliente lista solo `CLIENT`, no selecciona ninguna por defecto, y hasta resolver una no se consulta `/api/assets`; si no hay `CLIENT`, muestra «No hay empresas cliente disponibles».
- [x] `organizationId`, `page`, `search`, `category`, `status` y `assignment` se sincronizan con `URLSearchParams`; cambiar un filtro reinicia `page` a `1`; `page > meta.totalPages` muestra estado vacío con acción para volver a la página `1`.
- [x] El filtro de asignación mapea `Todos` (sin `unassigned`), `Asignados` (`unassigned=false`) y `Sin asignar` (`unassigned=true`); `search` se recorta a `100` y se omite vacío.
- [x] `organizationId` se envía en query para `GET /assets`, en body para `POST /assets`, y no se envía en `PATCH /assets/:id` ni en `DELETE /assets/:id`.
- [x] El alta envía los campos normalizados y el estado ofrecido se limita a `ACTIVE`/`IN_STOCK`/`IN_MAINTENANCE`; cuando el estado es `IN_STOCK` el responsable queda vacío.
- [x] La edición envía solo el delta, mantiene «Guardar» deshabilitado sin cambios, bloquea el estado cuando el activo es `RETIRED`, limpia el responsable al pasar a `IN_STOCK`/`RETIRED` y muestra inline los `409` de terminalidad o suspensión.
- [x] El `assetTag` normalizado (`trim().toUpperCase()`) que colisiona en la `CLIENT` produce `409` mostrado como error del campo `assetTag`.
- [x] El editor de `specifications` admite filas clave/valor con tipo texto/número/booleano, rechaza claves vacías o repetidas, claves prohibidas, anidamiento, más de `30` claves o más de `8 KB`, y se refleja correctamente en el detalle.
- [x] El responsable se puede asignar a usuarios con membership activa de la empresa cliente objetivo únicamente cuando `canAssignAsset` es `true` (`MSP_ADMIN` en sesión `MSP` y `CLIENT_ADMIN`); en el resto de casos se muestra de solo lectura.
- [x] La baja exige escribir el `assetTag` exacto (o el `name` si no hay `assetTag`), envía `DELETE /api/assets/:id` sin `organizationId`, responde `204`, limpia el detalle e invalida la lista.
- [x] Con la empresa cliente objetivo `SUSPENDED`, Inventario permite lectura y muestra aviso, pero deshabilita «Nuevo activo», «Editar» y «Eliminar».
- [x] `400`, `403`, `404`, `409`, `429` (con `retryAfterSeconds`), `503` y errores de red se manejan según la sección de errores, sin `any` en `frontend/`.
- [x] `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` y `npm run build` pasan sin errores, y `backend/` no registra cambios.

## Decisiones tomadas y descartadas

- **Sí:** CRUD completo sobre `/api/assets` reutilizando el patrón de SPEC 13/14. Mantiene coherencia visual y de arquitectura con Usuarios, Invitaciones y Organizaciones.
- **No:** limitar la spec a solo lectura o excluir la baja; el contrato del backend ya soporta el ciclo completo.
- **Sí:** para MSP, selección de empresa `CLIENT` obligatoria y sin default, con selector filtrado a `CLIENT`. Los activos solo existen en `CLIENT`; la `activeOrganization` del MSP no aplica y un default silencioso a la MSP generaría una vista inválida.
- **No:** vista agregada "todos los clientes" para MSP. Se difiere; agrega complejidad al modelo de objetivo y a las mutaciones, y no sigue el patrón vigente.
- **Sí:** `TargetOrganizationSelector`/Picker extendidos con props opcionales (`typeFilter`, `emptyLabel`, `autoSelectSingle`) con valores por defecto que preservan Usuarios e Invitaciones. Evita duplicar el picker.
- **Sí:** estado y asignación se gestionan en el modal de edición (sin acciones rápidas por fila). Reduce combinaciones inválidas y centraliza la validación estado↔responsable.
- **No:** acciones rápidas de estado por fila. Fragmentan la validación y duplican reglas.
- **Sí:** alto y edición con envío delta en `PATCH` y «Guardar» deshabilitado sin cambios. Consistente con SPEC 13/14 y evita escrituras no-op.
- **Sí:** responsable editable solo cuando `canAssignAsset(ctx)` (`assets.edit` + `users.read`). `MSP_TECHNICIAN` y `MSP_ADMIN` en sesión `CLIENT` reciben `403` en `/api/users`, así que el campo queda de solo lectura para ellos.
- **No:** pedir un UUID manual de responsable: mala UX y propenso a errores. No se fuerza un picker que fallaría con `403`.
- **Sí:** picker de responsable con paginación y búsqueda server-side (`limit = 20`). Evita el límite de una sola página en empresas con muchos miembros.
- **Sí:** editor `specifications` clave/valor con tipo. Refleja el modelo `jsonb` plano y permite validar en cliente sin textarea JSON.
- **No:** editar `specifications` como JSON crudo ni dejarlas de solo lectura; se pierde la gestión técnica del activo.
- **Sí:** baja lógica con confirmación escribiendo `assetTag` exacto (o `name` si falta). Reduce bajas accidentales, coherente con SPEC 13 (`slug`) y SPEC 14 (`email`).
- **Sí:** en creación el estado se limita a `ACTIVE`/`IN_STOCK`/`IN_MAINTENANCE`; `RETIRED` solo se alcanza por edición. Registrar un activo ya retirado no aporta.
- **Sí:** lectura permitida y mutaciones deshabilitadas cuando la empresa cliente está `SUSPENDED`, alineado con el backend (`409` en mutaciones).

## Riesgos identificados

| Riesgo | Mitigación |
| --- | --- |
| `GET /organizations` no filtra por tipo y devuelve la `MSP` propia junto a las `CLIENT` para `MSP_ADMIN` | El picker de Inventario filtra `type === 'CLIENT'`. La `MSP` es como máximo una fila; su exclusión puede reducir en uno los ítems visibles de una página, lo que no afecta la corrección de la selección. |
| El responsable no puede asignarse con `MSP_TECHNICIAN` o `MSP_ADMIN` en sesión `CLIENT` (`GET /api/users` → `403`) | `canAssignAsset` deshabilita el picker para esos casos y muestra el responsable actual como solo lectura; el alta puede crear sin responsable. |
| `specifications` anidadas o arrays devueltos por datos heredados | `parseAssetSpecifications` descarta valores no planos sin `any`; el editor solo genera valores planos válidos. |
| Lista de responsables larga (>20 miembros) | El picker pagina server-side y permite búsqueda; nunca asume que la primera página agota los miembros. |
| Selección de una empresa cliente eliminada o fuera de ámbito | `GET /organizations/:id` resuelve estado y tipo; ante `404`/`403` se descarta la selección con `toast.error` y se vuelve al estado «Seleccioná una empresa cliente». |
| Render inicial de `assets-page` en pruebas de router sin backend | `<h1>Inventario IT</h1>` se renderiza en todos los estados (carga, error, sin selección, con datos). |

## Lo que **no** está en esta spec

- Cambios en `backend/` (código, DTOs, guards o migraciones).
- Dependencias npm nuevas.
- Integración con tickets (SPEC 07), mantenimiento (SPEC 08) o dashboard (SPEC 09).
- Importación/exportación masiva, adjuntos, QR o etiquetas imprimibles.
- Historial de asignaciones y restauración de activos con baja lógica.
- Activos de software, licencias, suscripciones o activos de la propia `MSP`.
- Vista agregada "todos los clientes" para MSP, acciones masivas y ordenamiento distinto de `createdAt DESC`.
- Sincronización multi-pestaña de inventario.

Cada uno de esos puntos, si se implementa, va en su propia spec.
