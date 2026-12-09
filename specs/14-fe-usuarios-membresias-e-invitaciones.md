# SPEC 14 — Gestión de usuarios, membresías, roles e invitaciones en el frontend

> **Estado:** Approved
> **Depende de:** SPEC 01, SPEC 05, SPEC 11, SPEC 12, SPEC 13
> **Fecha:** 2026-12-06
> **Rama sugerida:** `spec-14-fe-usuarios-membresias-e-invitaciones`
> **Objetivo:** Implementar en `frontend/` la gestión autenticada de usuarios, memberships, roles e invitaciones sobre `/api/users` y `/api/invitations`, con selector de organización objetivo, filtros en URL, drawer de detalle, modales de acción y sincronización de caché, sin modificar el backend.

## Historial de cambios

- **v1 (2026-12-06):** Versión inicial en estado `Draft`. Acotada a la gestión autenticada de usuarios e invitaciones; la aceptación pública de invitaciones y la autogestión de perfil se difieren a specs futuras (decisión explícita del propietario).
- **v2 (2026-12-06):** Revisión técnica H1–H5. Se explicita que `targetOrganization: null` solo habilita lectura y navegación; se derivan las opciones de rol del tipo de organización objetivo; se documenta la ubicación real de `organizationId` por operación (query, body o ausente); se alinea la revocación con el contrato `200` + `InvitationResponseDto` e idempotencia real; y se reemplaza el selector limitado a `100` por un selector con búsqueda server-side y paginación de resultados. El estado vuelve a `Draft` para revisión.

## Por qué existe esta spec

La SPEC 05 implementó en el backend los endpoints de `/api/users` y `/api/invitations`: listado y detalle de miembros, cambio de rol/estado de membership, baja lógica, listado/creación/revocación de invitaciones y autogestión de cuenta. La SPEC 11 construyó la infraestructura HTTP, el RBAC y el `AppShell`; la SPEC 12 cerró autenticación, sesión y protección de rutas; la SPEC 13 habilitó la gestión de organizaciones y fijó el patrón de UI (tabla paginada + toolbar + drawer + diálogos).

Las rutas `/users` e `/invitations` siguen mostrando `PlaceholderPage`. Esta spec las convierte en módulos operativos, reutilizando el patrón de la SPEC 13, el motor `can(ctx, resource, action)`, la capa `apiClient`, el aislamiento de caché por `scopeKey` y los primitivos UI ya existentes.

## Alcance

**Incluido:**

- Re-exportación de tipos OpenAPI faltantes en `frontend/src/api/generated/index.ts` (usuarios, memberships e invitaciones) sin editar `openapi.ts`.
- Ampliación de `frontend/src/permissions/permissions.ts` con `UserAction` (`read` | `updateMembership` | `delete`) e `InvitationAction` (`read` | `create` | `revoke`), las matrices `canAccessUsers` / `canAccessInvitations` y los helpers `canManageUser` / `canRevokeInvitation`, manteniendo intactas las reglas de `organizations` de la SPEC 13. `targetOrganization: null` (navegación y guardia de ruta) solo habilita `read`; las mutaciones requieren organización objetivo resuelta. Se actualiza `permissions.spec.ts`.
- Selector de organización objetivo reutilizable (`TargetOrganizationSelector` + `TargetOrganizationPickerDialog`) y su hook, alimentado por `GET /api/organizations` con paginación server-side (`limit = 20`) y búsqueda por nombre/slug, compartido por Usuarios e Invitaciones. Permite localizar y seleccionar cualquier organización autorizada aunque existan más de `100` resultados.
- Página `/users` (`UsersPage`) reemplazando el placeholder en `AppRouter`:
  - Encabezado `<h1>Usuarios</h1>` renderizado desde el primer frame.
  - Selector de organización objetivo (`?organizationId=`), búsqueda por nombre/email (debounce `300 ms`), filtro por rol derivado del tipo de organización objetivo y filtro por estado de membership (`ACTIVE` | `INACTIVE`), sincronizados con `URLSearchParams`.
  - Tabla paginada (`limit = 20`) con badges de rol y estado, acciones por fila según permisos (`ver detalle`, `editar membresía`, `eliminar`), indicación de organización suspendida y estados de carga/vacío/error/página fuera de rango.
  - Drawer de detalle (`UserDetailSheet`) consumiendo `GET /api/users/:id`.
  - Modal de edición de membresía (`UserMembershipDialog`) con rol y estado activo, envío delta y manejo de `400`/`403`/`404`/`409`/`429`/`503`/red.
  - Diálogo de baja (`UserDeleteDialog`) con confirmación reforzada escribiendo el email exacto del usuario.
  - Deshabilitación de acciones sobre el propio usuario autenticado con texto explicativo.
- Página `/invitations` (`InvitationsPage`) reemplazando el placeholder en `AppRouter`:
  - Encabezado `<h1>Invitaciones</h1>` renderizado desde el primer frame.
  - Selector de organización objetivo (`?organizationId=`), filtro por estado (`PENDING` | `ACCEPTED` | `REVOKED` | `EXPIRED`) y paginación (`limit = 20`) sincronizados con `URLSearchParams`.
  - Tabla paginada con email, rol, estado, expiración, creación y acciones (`revocar` solo para `PENDING`).
  - Modal de creación (`InvitationCreateDialog`) con email y rol, cuyas opciones se derivan del tipo de organización objetivo y del rol del actor.
  - Modal de token (`InvitationTokenDialog`) que muestra el token una única vez con botón «Copiar» y advertencia de que no se volverá a mostrar. **No** se renderiza enlace de aceptación (flujo diferido).
  - Diálogo de revocación (`InvitationRevokeDialog`) con confirmación simple.
- Pruebas unitarias y de integración en Vitest + Testing Library para permisos, APIs, esquemas, páginas y flujos de punta a punta contra mocks HTTP.

**Fuera del alcance (specs futuras):**

- Aceptación pública de invitaciones (`POST /api/invitations/preview` y `POST /api/invitations/accept`), ruta sin sesión, token en URL y política de contraseña. Va en su propia spec.
- Autogestión de perfil (`PATCH /api/users/me` y `PATCH /api/users/me/password`); `/profile` permanece como `PlaceholderPage`.
- Cualquier modificación en `backend/` (controladores, servicios, DTOs, guards o migraciones).
- Instalación de dependencias npm adicionales.
- Cambio inline de rol/estado en la tabla (se usa modal).
- Rutas anidadas por organización (`/organizations/:id/users`, `/organizations/:id/invitations`).
- Gestión de cuentas `PLATFORM_ADMIN` (crear/listar/desactivar admins de plataforma).
- Envío real de correos o generación de enlaces de invitación.
- Consulta, filtros y retención de `AuditLog` (SPEC 10).
- Sincronización multi-pestaña de cambios de usuarios/invitaciones.

## Decisiones heredadas que no se reabren

- El backend es la única autoridad de autorización, aislamiento multi-tenant, unicidad/precondiciones y cálculo de estados de invitación.
- `organizationId` se envía según el contrato real de cada operación (query, body o ausente) y siempre lo valida el backend; nunca se confía en el valor del frontend sin la validación del servidor. `DELETE /api/invitations/:id` no recibe `organizationId`.
- Las opciones de rol dependen del tipo de organización objetivo: una `MSP` solo admite roles `MSP_*` y una `CLIENT` solo admite roles `CLIENT_*`. `PLATFORM_ADMIN` solo invita `MSP_ADMIN`; `CLIENT_ADMIN` solo opera con `CLIENT_USER`.
- El selector de organización objetivo no asume que la primera página o una única búsqueda agota el conjunto autorizado: usa paginación server-side y búsqueda por nombre/slug sobre `/api/organizations`.
- `PLATFORM_ADMIN` no accede a `/api/users`; solo gestiona invitaciones `MSP_ADMIN` sobre organizaciones `MSP` (bootstrap).
- `CLIENT_ADMIN` opera siempre sobre su `CLIENT` activa y solo sobre `CLIENT_USER`.
- `MSP_ADMIN` con sesión activa en una `CLIENT` no accede a Usuarios ni Invitaciones.
- Lectura permitida sobre organización objetivo `SUSPENDED`; mutaciones sobre `SUSPENDED` responden `409` en backend y se deshabilitan en la UI.
- Prohibido `any` (`strict: true`, `noUncheckedIndexedAccess: true`).
- Todos los identificadores de código en inglés; todos los textos visibles, etiquetas accesibles y mensajes de error en español.
- No se introducen cambios manuales en `src/api/generated/openapi.ts`.
- El patrón de UI de la SPEC 13 (toolbar + tabla paginada `limit = 20` + drawer + diálogos + filtros en URL) se reutiliza sin nuevas dependencias.

## Modelo de datos y contratos del cliente

### 1. Re-exports OpenAPI (`src/api/generated/index.ts`)

Se agregan los siguientes re-exports derivados de `openapi.ts`:

```ts
export type MembershipRole = RawSchemas['UserMembershipDto']['role'];
export type UserMembership = RawSchemas['UserMembershipDto'];
export type UserMemberResponse = RawSchemas['UserMemberResponseDto'];
export type UserListMeta = RawSchemas['UserListMetaDto'];
export type UserListResponse = RawSchemas['UserListResponseDto'];
export type UpdateMembershipRequest = RawSchemas['UpdateMembershipDto'];
export type ListUsersQuery = NonNullable<
  operations['UsersController_list']['parameters']['query']
>;

export type InvitationStatus = RawSchemas['InvitationResponseDto']['status'];
export type InvitationResponse = RawSchemas['InvitationResponseDto'];
export type CreateInvitationRequest = RawSchemas['CreateInvitationDto'];
export type CreateInvitationResponse = RawSchemas['CreateInvitationResponseDto'];
export type InvitationListMeta = RawSchemas['InvitationListMetaDto'];
export type InvitationListResponse = RawSchemas['InvitationListResponseDto'];
export type ListInvitationsQuery = NonNullable<
  operations['InvitationsController_list']['parameters']['query']
>;
```

### 2. Ampliación RBAC (`src/permissions/permissions.ts`)

```ts
export type UserAction = 'read' | 'updateMembership' | 'delete';
export type InvitationAction = 'read' | 'create' | 'revoke';
export type PermissionAction =
  | OrganizationAction
  | UserAction
  | InvitationAction
  | RouteAccessAction;
```

`can(ctx, resource, action)` delega, antes del guard `if (action !== 'read') return false`, a:

- `canAccessUsers(ctx, action)` cuando `resource === 'users'`.
- `canAccessInvitations(ctx, action)` cuando `resource === 'invitations'`.

`can()` conserva primero el guard `ctx.scope === 'NONE'` y evalúa las matrices de usuarios e invitaciones para cualquier acción, incluidas las de mutación. Esto es necesario porque las mutaciones ya no caen en el guard genérico `action !== 'read'`.

Reglas de contexto:

- `targetOrganization: null` representa navegación, enlace de menú y guardia de ruta antes de resolver la organización. Solo habilita `read` para los roles autorizados; `updateMembership`, `delete`, `create` y `revoke` devuelven `false`.
- `getVisibleNavigation` y `RequirePermission` evalúan `can(sessionCtx, resource, 'read')` con `targetOrganization: null`; no se modifica `navigation.ts`.
- Cada página construye un `targetCtx` con la organización objetivo ya resuelta y usa ese contexto para las acciones por fila y de toolbar. Mientras la organización no esté resuelta, las mutaciones permanecen deshabilitadas.
- `canManageUser` siempre recibe el `targetCtx` resuelto; con `targetOrganization: null` devuelve `false` porque la matriz de usuarios no autoriza `updateMembership` ni `delete` en ese contexto.

Matriz de `canAccessUsers(ctx, action)` (target = `ctx.targetOrganization`):

| Contexto de sesión | `targetOrganization` | `read` | `updateMembership` | `delete` |
| --- | --- | --- | --- | --- |
| `PLATFORM_ADMIN` (`PLATFORM`) | cualquiera | `false` | `false` | `false` |
| `MSP_ADMIN` (`MSP`) | `null` (nav/ruta) | `true` | `false` | `false` |
| `MSP_ADMIN` (`MSP`) | `MSP` propia (`ACTIVE`) | `true` | `true` | `true` |
| `MSP_ADMIN` (`MSP`) | `CLIENT` (`ACTIVE`) | `true` | `true` | `true` |
| `MSP_ADMIN` (`MSP`) | `MSP`/`CLIENT` (`SUSPENDED`) | `true` | `false` | `false` |
| `CLIENT_ADMIN` (`CLIENT`) | `null` (nav/ruta) | `true` | `false` | `false` |
| `CLIENT_ADMIN` (`CLIENT`) | `CLIENT` propia (`ACTIVE`) | `true` | `true` | `true` |
| `CLIENT_ADMIN` (`CLIENT`) | `CLIENT` propia (`SUSPENDED`) | `true` | `false` | `false` |
| Cualquier otro rol/ámbito | cualquiera | `false` | `false` | `false` |

Matriz de `canAccessInvitations(ctx, action)`:

| Contexto de sesión | `targetOrganization` | `read` | `create` | `revoke` |
| --- | --- | --- | --- | --- |
| `PLATFORM_ADMIN` (`PLATFORM`) | `null` (nav/ruta) | `true` | `false` | `false` |
| `PLATFORM_ADMIN` (`PLATFORM`) | `MSP` (`ACTIVE`) | `true` | `true` | `true` |
| `PLATFORM_ADMIN` (`PLATFORM`) | `MSP` (`SUSPENDED`) | `true` | `false` | `false` |
| `PLATFORM_ADMIN` (`PLATFORM`) | `CLIENT` (cualquier estado) | `false` | `false` | `false` |
| `MSP_ADMIN` (`MSP`) | `null` (nav/ruta) | `true` | `false` | `false` |
| `MSP_ADMIN` (`MSP`) | `MSP` propia (`ACTIVE`) | `true` | `true` | `true` |
| `MSP_ADMIN` (`MSP`) | `CLIENT` (`ACTIVE`) | `true` | `true` | `true` |
| `MSP_ADMIN` (`MSP`) | `MSP`/`CLIENT` (`SUSPENDED`) | `true` | `false` | `false` |
| `CLIENT_ADMIN` (`CLIENT`) | `null` (nav/ruta) | `true` | `false` | `false` |
| `CLIENT_ADMIN` (`CLIENT`) | `CLIENT` propia (`ACTIVE`) | `true` | `true` | `true` |
| `CLIENT_ADMIN` (`CLIENT`) | `CLIENT` propia (`SUSPENDED`) | `true` | `false` | `false` |
| Cualquier otro rol/ámbito | cualquiera | `false` | `false` | `false` |

Helper de restricción por fila para `CLIENT_ADMIN`:

```ts
export function canManageUser(
  targetCtx: PermissionContext,
  targetMembershipRole: MembershipRole,
  action: 'updateMembership' | 'delete',
): boolean {
  if (!can(targetCtx, 'users', action)) {
    return false;
  }
  if (targetCtx.scope === 'CLIENT' && targetCtx.role === 'CLIENT_ADMIN') {
    return targetMembershipRole === 'CLIENT_USER';
  }
  return true;
}
```

Helper de restricción por fila para revocar invitaciones:

```ts
export function canRevokeInvitation(
  targetCtx: PermissionContext,
  invitationRole: MembershipRole,
): boolean {
  if (!can(targetCtx, 'invitations', 'revoke')) {
    return false;
  }
  if (targetCtx.scope === 'PLATFORM' && targetCtx.platformRole === 'PLATFORM_ADMIN') {
    return invitationRole === 'MSP_ADMIN';
  }
  if (targetCtx.scope === 'CLIENT' && targetCtx.role === 'CLIENT_ADMIN') {
    return invitationRole === 'CLIENT_USER';
  }
  return true;
}
```

Reglas adicionales:

- `canManageUser` se aplica por fila y en el drawer. `CLIENT_ADMIN` solo puede modificar o dar de baja miembros con `membership.role === 'CLIENT_USER'`.
- `canRevokeInvitation` se aplica por fila. `PLATFORM_ADMIN` solo revoca invitaciones `MSP_ADMIN`; `CLIENT_ADMIN` solo `CLIENT_USER`; `MSP_ADMIN` queda cubierto por la validación de tipo de organización del backend. La lista de `CLIENT_ADMIN` ya viene filtrada a `CLIENT_USER`, pero el helper mantiene la coherencia con el contrato.
- La auto-modificación y la protección del último `MSP_ADMIN` activo son reglas del backend (`409`); la UI no las recalcula. La fila del propio actor se deshabilita con explicación.
- El guard de ruta y el nav usan `can(sessionCtx, 'users' | 'invitations', 'read')` con `targetOrganization: null`, sin cambios en `navigation.ts`.

### 3. Organización objetivo (`src/features/organizations/hooks/use-target-organizations.ts`, `src/features/organizations/components/target-organization-selector.tsx` y `target-organization-picker-dialog.tsx`)

```ts
export const TARGET_ORGANIZATIONS_PAGE_SIZE = 20;
export const TARGET_ORGANIZATIONS_SEARCH_MAX_LENGTH = 100;

export interface TargetOrganizationContext {
  id: string;
  name: string;
  slug: string;
  type: OrganizationType;
  status: OrganizationStatus;
}

export interface TargetOrganizationsQuery {
  page: number;
  limit: number;
  search?: string;
}
```

Fuente de datos:

- `MSP_ADMIN`: `GET /api/organizations?page=&limit=20&search=` devuelve su `MSP` y sus `CLIENT` (todos los estados), paginado y ordenado por el backend (`name ASC, id ASC`).
- `PLATFORM_ADMIN`: el mismo endpoint devuelve todas las organizaciones `MSP`, paginado.
- `CLIENT_ADMIN`: no se invoca el endpoint (`403`). La organización objetivo es `activeOrganization` de la sesión; `status` se asume `ACTIVE` porque la sesión activa solo existe sobre organizaciones activas.

Contrato verificado de `GET /api/organizations`:

- `page` entero `>= 1`; `limit` entero entre `1` y `100` (máximo real del backend). El selector usa `TARGET_ORGANIZATIONS_PAGE_SIZE = 20`.
- `search` opcional: se recorta, se omite si `trim() === ''` y se limita a `100` caracteres. El backend busca por nombre o slug con coincidencia parcial.
- `status` existe en el backend pero el selector no lo envía.
- La respuesta es `OrganizationListResponse` (`items` + `meta { page, limit, total, totalPages }`). No existe un endpoint que devuelva «todas» las organizaciones sin paginar.

Mecanismo de selección:

- `TargetOrganizationSelector` muestra la organización objetivo actual (nombre, `ScopeBadge` y estado) en un botón accesible. Para `CLIENT_ADMIN` es una etiqueta estática sin interacción.
- El botón abre `TargetOrganizationPickerDialog`, que reutiliza los primitivos existentes (`dialog`, `input`, `button`, `badge`, `skeleton`):
  - input de búsqueda con debounce `300 ms`; cada cambio reinicia el picker a la página `1`;
  - listado paginado de resultados del backend con `limit = 20`, botones «Anterior»/«Siguiente», indicador «X–Y de N» y estados de carga, vacío y error;
  - cada resultado es un botón seleccionable con nombre, tipo (`MSP`/`CLIENT`) y estado textual (`ACTIVE`/`SUSPENDED`).
- La paginación y la búsqueda del picker son independientes de la paginación y los filtros de las tablas de Usuarios/Invitaciones; no se escriben en `URLSearchParams` y se reinician al abrir el picker.
- Si la primera consulta sin búsqueda devuelve `meta.total <= 1`, el selector se muestra como etiqueta estática y no abre el picker (no hay elección posible). Los resultados filtrados por búsqueda nunca cambian esta decisión.
- La organización seleccionada se muestra siempre en el disparador aunque no pertenezca a la página actual del picker; en ese caso se resuelve con `GET /api/organizations/:id`.
- Al seleccionar una organización: se cierra el picker, se actualiza `organizationId` en la URL, se reinicia `page` a `1` y, en Usuarios, se limpia el filtro `role`. Los demás filtros se conservan.

Resolución del `organizationId` objetivo:

1. Se lee `organizationId` de `URLSearchParams`. Si no es un UUID v4 válido, se ignora.
2. `CLIENT_ADMIN`: solo se acepta `activeOrganization.id`; cualquier otro valor se descarta.
3. `MSP_ADMIN` / `PLATFORM_ADMIN`: si el id está en las opciones ya cargadas, se usa esa entrada (`OrganizationResponse` con `status`). Si no está, se consulta `GET /api/organizations/:id`; ante `404`/`403` se muestra `toast.error` y se aplica el default. Ante `503`/red se muestra un estado de error recuperable con «Reintentar» y no se reemplaza silenciosamente la selección.
4. Default cuando no hay `organizationId` válido:
   - `MSP_ADMIN`: `activeOrganization.id` (resuelto vía `GET /api/organizations/:id` para conocer `status` y `type`).
   - `PLATFORM_ADMIN`: primera `MSP` de la página `1` (orden `name ASC`). Si no hay ninguna, la página muestra estado vacío «No hay organizaciones MSP disponibles».
5. Al cambiar de organización objetivo: se actualiza `organizationId` en la URL, se reinicia `page` a `1` y, en Usuarios, se limpia el filtro `role` (sus valores dependen del tipo de organización). Los demás filtros se conservan.

### 4. Capa API de usuarios (`src/features/users/api/users-api.ts`)

```ts
export const USERS_PAGE_SIZE = 20;
export const MAX_SEARCH_LENGTH = 100;

export type MembershipStatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

export interface ListUsersParams {
  organizationId: string;
  page: number;
  limit: number;
  role?: MembershipRole;
  isActive?: boolean;
  search?: string;
}

export interface UpdateMembershipPayload {
  organizationId: string;
  role?: MembershipRole;
  isActive?: boolean;
}
```

Operaciones sobre `apiClient`:

- `listUsers(params, signal)`: `GET /users` con `organizationId`, `page`, `limit`, `role?`, `isActive?`, `search?` (recortado a `100` y omitido si `trim() === ''`).
- `getUserMember(id, organizationId, signal)`: `GET /users/:id?organizationId=`.
- `updateUserMembership(id, payload)`: `PATCH /users/:id/membership` con body `{ organizationId, role?, isActive? }` (delta: solo campos modificados).
- `deleteUser(id, organizationId)`: `DELETE /users/:id?organizationId=` (`204 No Content`).

### 5. Capa API de invitaciones (`src/features/invitations/api/invitations-api.ts`)

```ts
export const INVITATIONS_PAGE_SIZE = 20;

export type InvitationStatusFilter = 'ALL' | InvitationStatus;

export interface ListInvitationsParams {
  organizationId: string;
  page: number;
  limit: number;
  status?: InvitationStatus;
}

export interface CreateInvitationPayload {
  organizationId: string;
  email: string;
  role: MembershipRole;
}
```

Operaciones sobre `apiClient`:

- `listInvitations(params, signal)`: `GET /invitations` con `organizationId`, `page`, `limit`, `status?` (todos como query).
- `createInvitation(payload)`: `POST /invitations` con body `{ organizationId, email, role }` (email normalizado `trim().toLowerCase()`).
- `revokeInvitation(id): Promise<InvitationResponse>`: `DELETE /invitations/:id` (`200 OK` con `InvitationResponse`), sin body ni query. La operación es idempotente: si la invitación ya estaba `REVOKED`, el backend responde `200` con `status: 'REVOKED'` sin auditar de nuevo.

Ubicación de `organizationId` por operación (contrato verificado en backend):

| Operación | Endpoint | Ubicación | Obligatoriedad y observaciones |
| --- | --- | --- | --- |
| `listUsers` | `GET /api/users` | query | Opcional en backend (default: organización de la sesión). El frontend envía la organización objetivo resuelta. |
| `getUserMember` | `GET /api/users/:id` | query | Opcional en backend. El frontend envía la organización objetivo resuelta. |
| `updateUserMembership` | `PATCH /api/users/:id/membership` | body | Opcional en backend. El frontend envía `organizationId` en el body junto con el delta (`role?`/`isActive?`). |
| `deleteUser` | `DELETE /api/users/:id` | query | Opcional en backend. El frontend envía la organización objetivo resuelta. |
| `listInvitations` | `GET /api/invitations` | query | Obligatorio para `PLATFORM_ADMIN`; opcional para `MSP_ADMIN` y `CLIENT_ADMIN`. El frontend siempre envía la organización objetivo resuelta. |
| `createInvitation` | `POST /api/invitations` | body | Obligatorio para `PLATFORM_ADMIN`; opcional para `MSP_ADMIN` y `CLIENT_ADMIN`. El frontend siempre envía la organización objetivo resuelta. |
| `revokeInvitation` | `DELETE /api/invitations/:id` | no se envía | El backend deriva la organización de la invitación y valida ámbito y rol. Enviar `organizationId` no forma parte del contrato. |

`organizationId` no se envía en el path ni en headers. Para `CLIENT_ADMIN` coincide con su `CLIENT` activa; para `MSP_ADMIN` puede ser su `MSP` o un `CLIENT`; para `PLATFORM_ADMIN` es obligatorio en listado/creación de invitaciones y debe ser una `MSP`.

### 6. Esquemas de validación (`src/features/users/schemas/` y `src/features/invitations/schemas/`)

```ts
// membership-schema.ts
export const ORGANIZATION_ROLES = [
  'MSP_ADMIN',
  'MSP_TECHNICIAN',
  'CLIENT_ADMIN',
  'CLIENT_USER',
] as const;

export const updateMembershipSchema = z.object({
  role: z.enum(ORGANIZATION_ROLES),
  isActive: z.boolean(),
});

// invitation-schema.ts
export const createInvitationSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Ingresá el correo electrónico')
    .email('Ingresá un correo electrónico válido')
    .max(254, 'El correo no puede superar los 254 caracteres')
    .transform((value) => value.toLowerCase()),
  role: z.enum(ORGANIZATION_ROLES),
});
```

Opciones de rol por contexto. La fuente única es un helper compartido (`src/lib/role-options.ts`):

```ts
export function getOrganizationRoleOptions(
  actor: { platformRole: PlatformRole | null; role: Role | null },
  organizationType: OrganizationType,
): readonly MembershipRole[] {
  if (actor.platformRole === 'PLATFORM_ADMIN') {
    return organizationType === 'MSP' ? ['MSP_ADMIN'] : [];
  }
  if (actor.role === 'MSP_ADMIN') {
    return organizationType === 'MSP'
      ? ['MSP_ADMIN', 'MSP_TECHNICIAN']
      : ['CLIENT_ADMIN', 'CLIENT_USER'];
  }
  if (actor.role === 'CLIENT_ADMIN') {
    return organizationType === 'CLIENT' ? ['CLIENT_USER'] : [];
  }
  return [];
}
```

| Actor | Tipo de organización objetivo | Roles ofrecidos |
| --- | --- | --- |
| `PLATFORM_ADMIN` | `MSP` | `MSP_ADMIN` (única opción) |
| `MSP_ADMIN` | `MSP` (propia) | `MSP_ADMIN`, `MSP_TECHNICIAN` |
| `MSP_ADMIN` | `CLIENT` | `CLIENT_ADMIN`, `CLIENT_USER` |
| `CLIENT_ADMIN` | `CLIENT` (propia) | `CLIENT_USER` (única opción) |
| Cualquier otro actor o combinación | cualquiera | sin opciones (no debería renderizarse el formulario) |

`ORGANIZATION_ROLES` sigue siendo el enum completo del contrato y los esquemas Zod validan el valor final contra él. La UI restringe las opciones con `getOrganizationRoleOptions` según el tipo de organización objetivo; el backend vuelve a validar la combinación. Las opciones se usan tanto en `UserMembershipDialog` como en `InvitationCreateDialog` y en el filtro de rol de Usuarios.

### 7. Filtros y URL

Parámetros comunes: `organizationId` (UUID) y `page` (entero `>= 1`; valores inválidos hacen fallback a `1`).

Usuarios:

- `search`: texto recortado; se omite si `trim() === ''`; se recorta a `100` antes de la petición.
- `role`: ausente = todos. Las opciones se derivan del tipo de organización objetivo con `getOrganizationRoleOptions`:
  - target `MSP`: `MSP_ADMIN` | `MSP_TECHNICIAN`;
  - target `CLIENT`: `CLIENT_ADMIN` | `CLIENT_USER`;
  - `CLIENT_ADMIN`: el filtro no se ofrece (el backend lista solo `CLIENT_USER`).
  Nunca se ofrecen roles `MSP_*` sobre una `CLIENT` ni roles `CLIENT_*` sobre una `MSP`.
- `membershipStatus`: `ACTIVE` | `INACTIVE`; ausente = todos. Se mapea a `isActive: true | false`.

Invitaciones:

- `status`: `PENDING` | `ACCEPTED` | `REVOKED` | `EXPIRED`; ausente = todos.

Reglas comunes:

- Modificar `search`, `role`, `membershipStatus` o `status` reinicia `page` a `1`.
- Cambiar `organizationId` reinicia `page` a `1` y, en Usuarios, limpia `role`.
- `limit` fijo en `20` (`USERS_PAGE_SIZE` / `INVITATIONS_PAGE_SIZE`).
- Cuando `meta.totalPages > 0 && page > meta.totalPages`, se muestra estado vacío con acción «Volver a la página 1».

### 8. Formateadores compartidos (`src/lib/role-labels.ts` y `src/lib/format-api-error.ts`)

```ts
export const ROLE_LABELS: Record<MembershipRole, string> = {
  MSP_ADMIN: 'Administrador MSP',
  MSP_TECHNICIAN: 'Técnico MSP',
  CLIENT_ADMIN: 'Administrador Cliente',
  CLIENT_USER: 'Usuario Cliente',
};

export function formatRoleLabel(role: MembershipRole): string {
  return ROLE_LABELS[role] ?? role;
}

export function formatApiErrorMessage(error: unknown, fallback?: string): string;
```

`formatApiErrorMessage` maneja `429` incluyendo `retryAfterSeconds` («Esperá N segundos antes de volver a intentar»), `isNetworkError`, `isTimeout` y mensajes `ApiError`; usa un fallback genérico en español. No refactoriza `organization-formatters.ts` (fuera de alcance).

### 9. Manejo uniforme de errores HTTP

- **`400`:** validación del backend; mostrar `error.message` en `Alert` dentro del modal.
- **`403`:** acceso denegado; mostrar `error.message` en `Alert` y no reintentar automáticamente.
- **`404`:** el recurso/organización desapareció; `toast.error(error.message || '...')`, cerrar modal/drawer e invalidar la lista.
- **`409`:** conflicto de estado (`409` de membership: auto-modificación, último `MSP_ADMIN` activo u organización suspendida; `409` de invitación: organización suspendida, usuario inactivo/de plataforma/eliminado, membership existente, invitación aceptada/expirada). Mostrar `error.message` en un `Alert` dentro del modal sin cerrarlo. En revocación, una invitación ya revocada **no** es `409`: responde `200` idempotente. La suspensión de la organización se evalúa antes que la idempotencia, por lo que una invitación ya revocada en una organización suspendida responde `409`.
- **`429`:** `formatApiErrorMessage` con `retryAfterSeconds` cuando exista.
- **`503` / red / timeout:** `Alert` recuperable con botón «Reintentar» en el listado o mensaje en el modal.
- **`401`:** delegado al interceptor de `apiClient` + `SessionBridge` (SPEC 11/12); no se maneja localmente.

## Flujos funcionales

### 1. Página `/users` (`src/features/users/pages/users-page.tsx`)

1. Accesible para `MSP_ADMIN` (sesión `MSP`) y `CLIENT_ADMIN` (sesión `CLIENT`) vía `RequirePermission resource="users"`. `PLATFORM_ADMIN` recibe `403` (`ForbiddenPage`) y no ve el enlace.
2. `<h1>Usuarios</h1>` se renderiza siempre, incluso en carga/error, para no romper pruebas de router.
3. Toolbar: `TargetOrganizationSelector`, búsqueda (debounce `300 ms`), filtro `role` con las opciones de `getOrganizationRoleOptions` según el tipo de organización objetivo (omitido para `CLIENT_ADMIN`), filtro `membershipStatus`. Texto de ayuda con enlace a `/invitations` cuando el actor tiene `can(ctx, 'invitations', 'create')`: «Para incorporar usuarios, creá una invitación». Las acciones de mutación usan el `targetCtx` resuelto; con `targetOrganization: null` no se habilitan.
4. Si la organización objetivo está `SUSPENDED`, se muestra un `Alert` warning y se deshabilitan «Editar membresía» y «Eliminar»; la lectura (listado y detalle) permanece habilitada.
5. Tabla: `Nombre`, `Email`, `Rol` (`formatRoleLabel`), `Estado` (Activa/Inactiva), `Usuario` (activo/inactivo según `userIsActive`), `Creado`, `Acciones`.
6. Acciones por fila: «Ver detalle», «Editar membresía» (`canManageUser(..., 'updateMembership')`), «Eliminar» (`canManageUser(..., 'delete')`).
7. Fila del propio actor (`member.id === user.id`): acciones deshabilitadas con `title`/texto «No podés modificar tu propia membresía». No se deshabilitan para otros miembros.
8. `CLIENT_ADMIN`: la lista solo contiene `CLIENT_USER`; las acciones se muestran habilitadas salvo organización suspendida.

### 2. Edición de membresía (`UserMembershipDialog`)

1. Campos: `role` (`<select>` con las opciones de `getOrganizationRoleOptions` para el tipo de organización objetivo y el actor) y `isActive` (checkbox nativo con `<Label>`). No se ofrecen roles `MSP_*` sobre una `CLIENT` ni roles `CLIENT_*` sobre una `MSP`; `CLIENT_ADMIN` solo ve `CLIENT_USER`.
2. Valores iniciales: `member.membership.role` y `member.membership.isActive`.
3. El botón «Guardar» permanece deshabilitado mientras no haya cambios.
4. Al enviar, `PATCH /api/users/:id/membership` recibe `{ organizationId, role?, isActive? }` con solo los campos modificados.
5. En éxito: `toast.success`, cerrar modal e invalidar `queryKeys.users.all(scopeKey)` y el detalle del miembro.
6. `409`: mostrar `error.message` dentro del modal (auto-modificación, último `MSP_ADMIN`, organización suspendida). `403`: mostrar `error.message`. `404`: `toast.error`, cerrar e invalidar.

### 3. Detalle de usuario (`UserDetailSheet`)

1. Consume `GET /api/users/:id?organizationId=` al abrir.
2. Muestra: nombre, email, `userIsActive`, rol, estado de membership, `membership.createdAt`/`updatedAt`, `user.createdAt`/`updatedAt`, e identificadores (`userId`, `membershipId`, `organizationId`) en monoespaciado.
3. Si `membership.isActive === false` o la organización objetivo está `SUSPENDED`, muestra un `Alert` warning.
4. Acciones permitidas en el footer (editar membresía, eliminar) filtradas por `canManageUser`; deshabilitadas para el propio actor.
5. `404` al abrir: `toast.error`, cerrar drawer e invalidar la lista.

### 4. Baja de usuario (`UserDeleteDialog`)

1. Confirmación reforzada: el usuario debe escribir el `email` exacto del miembro para habilitar el botón destructivo.
2. Al confirmar: `DELETE /api/users/:id?organizationId=`.
3. En éxito: `toast.success`, cerrar drawer/diálogo, `removeQueries` del detalle e invalidar `queryKeys.users.all(scopeKey)`.
4. `409`: mostrar `error.message` en `Alert` dentro del diálogo sin cerrarlo (memberships fuera de ámbito, último `MSP_ADMIN`, auto-eliminación u organización suspendida).
5. `404`: `toast.error`, cerrar e invalidar.

### 5. Página `/invitations` (`src/features/invitations/pages/invitations-page.tsx`)

1. Accesible para `PLATFORM_ADMIN`, `MSP_ADMIN` (sesión `MSP`) y `CLIENT_ADMIN` vía `RequirePermission resource="invitations"`.
2. `<h1>Invitaciones</h1>` siempre renderizado.
3. Toolbar: `TargetOrganizationSelector`, filtro `status`, botón «Nueva invitación» (`can(ctx, 'invitations', 'create')`).
4. `PLATFORM_ADMIN` sin MSP disponibles: estado vacío «No hay organizaciones MSP disponibles». No se llama a la API de invitaciones hasta resolver una organización objetivo.
5. Si la organización objetivo está `SUSPENDED`: `Alert` warning y «Nueva invitación»/«Revocar» deshabilitados; listado habilitado.
6. Tabla: `Email`, `Rol`, `Estado` (badge por `PENDING`/`ACCEPTED`/`REVOKED`/`EXPIRED`), `Expira` (`expiresAt`), `Creada` (`createdAt`), `Acciones`. `invitedById` se muestra como identificador abreviado en monoespaciado (o se omite si no aporta).
7. Acción «Revocar» visible solo cuando `status === 'PENDING'` y `canRevokeInvitation(targetCtx, invitation.role)`. `PLATFORM_ADMIN` no ve «Revocar» sobre invitaciones que no sean `MSP_ADMIN`; `CLIENT_ADMIN` solo sobre `CLIENT_USER` (la lista ya viene filtrada).

### 6. Creación de invitación (`InvitationCreateDialog` + `InvitationTokenDialog`)

1. Campos: `email` y `role` (opciones de `getOrganizationRoleOptions` según el tipo de organización objetivo y el actor; nunca roles de otro tipo de organización).
2. Valida con `zodResolver(createInvitationSchema)`; normaliza `email` a minúsculas.
3. Al enviar: `POST /api/invitations` con `{ organizationId, email, role }`; deshabilitar el botón mientras `isPending`.
4. En éxito (`201`): cerrar el formulario, abrir `InvitationTokenDialog` con el `invitationToken`, `toast.success` e invalidar `queryKeys.invitations.all(scopeKey)`.
5. `InvitationTokenDialog`: token en un `input` de solo lectura monoespaciado, botón «Copiar» (`navigator.clipboard.writeText` con `toast.success('Token copiado')` y manejo de fallo), advertencia «Este token no se volverá a mostrar; guardalo en un lugar seguro». **No** se renderiza enlace de aceptación.
6. `400`/`403`/`409`: `Alert` dentro del formulario con `error.message`; no cerrar. `404`: `toast.error`, cerrar e invalidar. `429`/`503`/red: `Alert` con `formatApiErrorMessage`.

### 7. Revocación de invitación (`InvitationRevokeDialog`)

1. Confirmación simple mostrando email, rol y organización; botón destructivo «Revocar invitación».
2. Al confirmar: `DELETE /api/invitations/:id`, sin body ni query y sin `organizationId`.
3. En éxito (`200`, incluida la idempotencia de una invitación ya `REVOKED`): `toast.success`, cerrar e invalidar `queryKeys.invitations.all(scopeKey)`. La UI no distingue entre «revocada ahora» y «ya revocada»; usa el `InvitationResponse` devuelto con `status: 'REVOKED'`.
4. `409` de invitación aceptada o expirada: `Alert` con `error.message` sin cerrar e invalidar la lista para refrescar el estado real. `409` de organización suspendida: `Alert` con `error.message` sin cerrar. `403`: `Alert` con `error.message` sin cerrar. `404`: `toast.error`, cerrar e invalidar. `429`/`503`/red: `Alert` con `formatApiErrorMessage` y reintento manual.
5. No se muestra «Revocar» para invitaciones que no estén `PENDING`; si una acción iniciada sobre `PENDING` termina en `200` idempotente o `409`, prevalece el contrato del backend descrito arriba.

## Estructura de archivos

Archivos nuevos o modificados en `frontend/`:

```text
frontend/
└── src/
    ├── api/
    │   └── generated/
    │       └── index.ts                          # Re-exports de usuarios/invitaciones
    ├── lib/
    │   ├── role-labels.ts                         # NUEVO: etiquetas de rol
    │   ├── role-options.ts                        # NUEVO: opciones de rol por actor y tipo de organización
    │   ├── role-options.spec.ts                   # NUEVO: matriz de roles por contexto
    │   └── format-api-error.ts                    # NUEVO: formateo uniforme de ApiError (429/red)
    ├── permissions/
    │   ├── permissions.ts                         # UserAction/InvitationAction + matrices + canManageUser
    │   └── permissions.spec.ts                    # Tests de usuarios/invitaciones
    ├── app/router/
    │   └── app-router.tsx                         # Reemplaza placeholders de /users y /invitations
    ├── features/
    │   ├── organizations/
    │   │   ├── hooks/
    │   │   │   └── use-target-organizations.ts    # NUEVO: lista paginada + detalle de organización objetivo
    │   │   └── components/
    │   │       ├── target-organization-selector.tsx # NUEVO: disparador compartido
    │   │       └── target-organization-picker-dialog.tsx # NUEVO: búsqueda + paginación de organizaciones
    │   ├── users/
    │   │   ├── api/
    │   │   │   ├── users-api.ts                    # NUEVO
    │   │   │   └── users-api.spec.ts               # NUEVO
    │   │   ├── schemas/
    │   │   │   ├── membership-schema.ts            # NUEVO
    │   │   │   └── membership-schema.spec.ts       # NUEVO
    │   │   ├── hooks/
    │   │   │   └── use-users.ts                    # NUEVO
    │   │   ├── components/
    │   │   │   ├── users-toolbar.tsx               # NUEVO
    │   │   │   ├── users-table.tsx                 # NUEVO
    │   │   │   ├── user-membership-dialog.tsx      # NUEVO
    │   │   │   ├── user-detail-sheet.tsx           # NUEVO
    │   │   │   └── user-delete-dialog.tsx          # NUEVO
    │   │   ├── pages/
    │   │   │   └── users-page.tsx                  # NUEVO
    │   │   └── __tests__/
    │   │       └── users-page.spec.tsx             # NUEVO
    │   └── invitations/
    │       ├── api/
    │       │   ├── invitations-api.ts              # NUEVO
    │       │   └── invitations-api.spec.ts         # NUEVO
    │       ├── schemas/
    │       │   ├── invitation-schema.ts            # NUEVO
    │       │   └── invitation-schema.spec.ts       # NUEVO
    │       ├── hooks/
    │       │   └── use-invitations.ts              # NUEVO
    │       ├── components/
    │       │   ├── invitations-toolbar.tsx         # NUEVO
    │       │   ├── invitations-table.tsx           # NUEVO
    │       │   ├── invitation-create-dialog.tsx    # NUEVO
    │       │   ├── invitation-token-dialog.tsx     # NUEVO
    │       │   └── invitation-revoke-dialog.tsx    # NUEVO
    │       ├── pages/
    │       │   └── invitations-page.tsx            # NUEVO
    │       └── __tests__/
    │           └── invitations-page.spec.tsx       # NUEVO
```

No se crean primitivos UI nuevos: se reutilizan `dialog`, `table`, `input`, `label`, `alert`, `badge`, `button`, `dropdown-menu`, `sheet` y `skeleton` existentes. El control de estado activo usa un checkbox nativo accesible.

## Plan de implementación

Cada paso deja el proyecto `frontend/` compilable, formateado y con pruebas ejecutables.

1. Re-exportar `MembershipRole`, `UserMemberResponse`, `UserMembership`, `UserListMeta`, `UserListResponse`, `UpdateMembershipRequest`, `ListUsersQuery`, `InvitationStatus`, `InvitationResponse`, `CreateInvitationRequest`, `CreateInvitationResponse`, `InvitationListMeta`, `InvitationListResponse` y `ListInvitationsQuery` en `frontend/src/api/generated/index.ts`.
2. Ampliar `frontend/src/permissions/permissions.ts` con `UserAction`, `InvitationAction`, `canAccessUsers`, `canAccessInvitations`, `canManageUser` y `canRevokeInvitation`, delegando desde `can()`, y actualizar `permissions.spec.ts` con las matrices de usuarios e invitaciones y las restricciones por fila.
3. Crear `src/lib/role-labels.ts`, `src/lib/role-options.ts`, `src/lib/format-api-error.ts`, `src/features/organizations/hooks/use-target-organizations.ts`, `src/features/organizations/components/target-organization-selector.tsx` y `target-organization-picker-dialog.tsx` (`GET /organizations` con `page`, `limit=20` y búsqueda server-side, resolución de default y detalle puntual vía `GET /organizations/:id`). Añadir pruebas de la matriz de `role-options.ts`.
4. Implementar `src/features/users/schemas/membership-schema.ts`, `src/features/users/api/users-api.ts` y `src/features/users/hooks/use-users.ts` (`useUsersList`, `useUserMember`, `useUpdateUserMembership`, `useDeleteUser`) con `scopeKey` reactivo, `enabled: status === 'authenticated' && !isTransitioningContext`, `AbortSignal`, invalidación de lista y `removeQueries` del detalle. Añadir pruebas unitarias de esquema y API.
5. Construir `src/features/users/components/` (`users-toolbar`, `users-table`, `user-membership-dialog`, `user-detail-sheet`, `user-delete-dialog`) y `src/features/users/pages/users-page.tsx` con filtros en URL, organización objetivo, suspensión, fila propia y confirmación por email. Conectar en `app-router.tsx`.
6. Escribir `src/features/users/__tests__/users-page.spec.tsx` cubriendo `MSP_ADMIN` (MSP y CLIENT), `CLIENT_ADMIN`, selector de organización, filtros, edición de membresía (incluido `409` de último admin), baja con email y errores `404`/`429`.
7. Implementar `src/features/invitations/schemas/invitation-schema.ts`, `src/features/invitations/api/invitations-api.ts` y `src/features/invitations/hooks/use-invitations.ts` (`useInvitationsList`, `useCreateInvitation`, `useRevokeInvitation`) con invalidación de lista. Añadir pruebas unitarias de esquema y API, incluyendo que `revokeInvitation` no envía `organizationId`, consume el `InvitationResponse` `200` y acepta la idempotencia de una invitación ya `REVOKED`.
8. Construir `src/features/invitations/components/` (`invitations-toolbar`, `invitations-table`, `invitation-create-dialog`, `invitation-token-dialog`, `invitation-revoke-dialog`) y `src/features/invitations/pages/invitations-page.tsx` con selector de organización, filtro de estado, roles derivados del tipo de organización, token mostrado una única vez y revocación idempotente. Conectar en `app-router.tsx`.
9. Escribir `src/features/invitations/__tests__/invitations-page.spec.tsx` cubriendo `PLATFORM_ADMIN` (bootstrap `MSP_ADMIN`), `MSP_ADMIN` (MSP y CLIENT), `CLIENT_ADMIN` (solo `CLIENT_USER`), token tras crear, revocación `200` (incluida ya revocada), estados de invitación y errores `409`/`404`/`429`/red.
10. Verificación integral: ejecutar `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` y `npm run build` en `frontend/`; confirmar que `backend/` no fue modificado y actualizar el roadmap de `README.md`.

## Criterios de aceptación

- [ ] `MSP_ADMIN` (sesión `MSP`) accede a `/users`, opera sobre su `MSP` y sus `CLIENT` según el selector de organización objetivo, y puede ver detalle, editar rol/estado de membership y dar de baja miembros.
- [ ] `CLIENT_ADMIN` accede a `/users` sobre su `CLIENT` activa, solo ve miembros con rol `CLIENT_USER` y solo puede editar o eliminar `CLIENT_USER`; no ve filtro de rol y no ve el selector de organización.
- [ ] `PLATFORM_ADMIN` no accede a `/users` (enlace oculto y `ForbiddenPage`), pero sí a `/invitations` sobre organizaciones `MSP`, exclusivamente con rol `MSP_ADMIN` por invitación.
- [ ] `/users` e `/invitations` renderizan su `<h1>` desde el primer render sin romper `app-router.spec.tsx`.
- [ ] `getVisibleNavigation` y `RequirePermission` habilitan solo lectura para los roles autorizados con `targetOrganization: null`; `updateMembership`, `delete`, `create` y `revoke` permanecen deshabilitadas hasta resolver la organización objetivo.
- [ ] `organizationId`, `page`, `search`, `role`, `membershipStatus` y `status` se sincronizan con `URLSearchParams`; modificar un filtro reinicia `page` a `1`; `page > meta.totalPages` muestra estado vacío con acción para volver a la página `1`.
- [ ] El selector de organización objetivo resuelve el default correcto (`activeOrganization` para `MSP_ADMIN`, primera `MSP` para `PLATFORM_ADMIN`), permite buscar y paginar los resultados de `GET /organizations` (`limit = 20`, búsqueda server-side) para localizar y seleccionar cualquier organización autorizada aunque existan más de `100`, y no asume que la primera página contiene la organización buscada. La selección actual se resuelve por `GET /organizations/:id` si no está en la página visible. Aplica fallback seguro ante `organizationId` inválido o fuera de ámbito.
- [ ] Las opciones de rol de filtros, edición de membresía y creación de invitación se derivan del tipo de organización objetivo y del actor; nunca se ofrecen roles `MSP_*` sobre una `CLIENT` ni roles `CLIENT_*` sobre una `MSP`, y `CLIENT_ADMIN` solo ve `CLIENT_USER`.
- [ ] `organizationId` se envía en query para `GET /users`, `GET /users/:id`, `DELETE /users/:id` y `GET /invitations`; en body para `PATCH /users/:id/membership` y `POST /invitations`; y no se envía en `DELETE /invitations/:id`.
- [ ] La edición de membresía envía solo el delta (`role?`/`isActive?`), mantiene «Guardar» deshabilitado sin cambios y muestra inline los `409` de auto-modificación, último `MSP_ADMIN` activo u organización suspendida.
- [ ] La baja de usuario exige escribir el email exacto y muestra inline los `409` de precondición; en éxito limpia el detalle e invalida la lista.
- [ ] Las acciones sobre el propio actor aparecen deshabilitadas con explicación, sin bloquear las acciones sobre otros miembros.
- [ ] Con la organización objetivo `SUSPENDED`, Usuarios e Invitaciones permiten lectura y muestran aviso, pero deshabilitan «Editar membresía», «Eliminar», «Nueva invitación» y «Revocar».
- [ ] Al crear una invitación se muestra el token una única vez en un modal con botón «Copiar» y advertencia, sin enlace de aceptación; el token no se muestra en la tabla ni en listados posteriores.
- [ ] «Revocar» solo aparece para invitaciones `PENDING` y, por fila, según `canRevokeInvitation` (`PLATFORM_ADMIN` solo `MSP_ADMIN`; `CLIENT_ADMIN` solo `CLIENT_USER`); `DELETE /invitations/:id` se envía sin `organizationId`, devuelve `200` con `InvitationResponse` (incluida la idempotencia de una invitación ya `REVOKED`), invalida el listado y muestra inline los `409` de aceptada, expirada u organización suspendida.
- [ ] `400`, `403`, `404`, `409`, `429` (con `retryAfterSeconds`), `503` y errores de red se manejan según la sección de errores, sin `any` en `frontend/`.
- [ ] `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` y `npm run build` pasan sin errores, y `backend/` no registra cambios.

## Decisiones tomadas y descartadas

- **Sí:** acotar esta spec a la gestión autenticada de usuarios y invitaciones. Evita mezclar un flujo público (aceptación, token en URL, contraseña) y autogestión de cuenta con la administración multi-tenant, que tienen ciclos y superficies distintas.
- **No:** incluir aceptación pública ni perfil/cambio de contraseña aquí. Cada uno va en su propia spec.
- **Sí:** selector de organización objetivo en la toolbar sincronizado con `?organizationId=`, alimentado por `GET /organizations` con `limit = 20`, búsqueda server-side y paginación de resultados dentro de un diálogo. Permite a `MSP_ADMIN` operar sobre sus `CLIENT` sin cambiar la organización activa, a `PLATFORM_ADMIN` elegir una `MSP`, y a ambos localizar cualquier organización aunque existan más de `100`.
- **No:** un `<select>` nativo con un único `limit=100`. No garantiza acceso a organizaciones fuera de la primera página y no resuelve el caso de más de `100` resultados.
- **No:** depender solo de la organización activa del `OrgSwitcher` (no permite targeting de `CLIENT`) ni crear rutas anidadas por organización.
- **Sí:** `targetOrganization: null` solo para navegación/guardia de ruta con `read`; las mutaciones exigen el `targetCtx` resuelto. Evita habilitar acciones antes de conocer y validar la organización objetivo.
- **Sí:** opciones de rol derivadas del tipo de organización objetivo mediante un helper compartido. Evita ofrecer roles inválidos que el backend rechazaría y mantiene la restricción de `CLIENT_ADMIN` a `CLIENT_USER`.
- **Sí:** documentar y respetar la ubicación real de `organizationId` por operación (query, body o ausente). Evita contratos inventados, en especial en `DELETE /invitations/:id`, que no recibe `organizationId`.
- **Sí:** tratar la revocación como `200` con `InvitationResponse` e idempotente para una invitación ya `REVOKED`. La UI muestra éxito también en ese caso, en lugar de esperar `204` o tratar la repetición como error.
- **Sí:** dos rutas separadas `/users` e `/invitations` con el patrón de la SPEC 13 (tabla paginada `limit = 20`, filtros en URL, drawer y modales). Coincide con el nav existente y reutiliza primitivos.
- **No:** edición inline en la tabla ni una página única con pestañas.
- **Sí:** modal de edición de membresía con envío delta y «Guardar» deshabilitado sin cambios. Evita escrituras no-op accidentales y facilita el mapeo de errores.
- **Sí:** deshabilitar acciones sobre el propio actor con explicación y exigir el email exacto para la baja. Coherente con la confirmación por slug de la SPEC 13 y reduce errores evitables.
- **No:** delegar únicamente en el `409` del backend para auto-modificación o confiar en una confirmación simple para la baja.
- **Sí:** mostrar el token una única vez en modal con copiar y sin enlace de aceptación. Respeta el contrato de «retornado una única vez» y no inventa funcionalidad diferida.
- **Sí:** lectura permitida y mutaciones deshabilitadas cuando la organización objetivo está `SUSPENDED`, alineado con el backend (`409` en mutaciones).
- **No:** nuevos primitivos de UI ni dependencias npm; el toggle usa checkbox nativo.

## Riesgos identificados

| Riesgo | Mitigación |
| --- | --- |
| `GET /organizations` devuelve como máximo `100` elementos por página y una MSP con muchos `CLIENT` no cabe en una sola página | El selector pagina los resultados (`limit = 20`) y busca server-side por nombre/slug; nunca asume que la primera página agota el conjunto autorizado. |
| La organización seleccionada no está en la página visible del picker o fue eliminada | El disparador resuelve la selección con `GET /organizations/:id`; ante `404`/`403` aplica el default con `toast.error`. |
| Revocación concurrente: la invitación ya fue revocada entre el render y el `DELETE` | El backend responde `200` idempotente con `status: 'REVOKED'`; la UI lo trata como éxito e invalida el listado. |
| Invitación aceptada o expirada entre el render y el `DELETE` | El backend responde `409`; la UI muestra el mensaje inline e invalida la lista para reflejar el estado real. |
| `CLIENT_ADMIN` no puede leer `GET /organizations/:id`, por lo que no conoce el `status` de su `CLIENT` | Se asume `ACTIVE` (la sesión activa solo existe sobre organizaciones activas); si la organización se suspende durante la sesión, se muestra el `409` del backend. |
| Un `organizationId` en la URL es inválido, ajeno al ámbito o fue eliminado | Fallback al default con `toast.error` y reemplazo del parámetro en la URL; `GET /organizations/:id` como verificación puntual. |
| Protección del último `MSP_ADMIN` activo no se puede calcular en el frontend | El backend responde `409` y la UI lo muestra inline sin cerrar el modal; no se intenta replicar la regla localmente. |
| Token de invitación expuesto de forma prolongada en pantalla | Se muestra solo en el modal inmediato posterior a la creación, en un campo de solo lectura y sin persistencia en store, URL ni tabla. |
| Cambios de usuarios/invitaciones no se propagan entre pestañas | Fuera de alcance (igual que la SPEC 13); cada pestaña invalida su propia caché tras mutar. |

## Lo que **no** está en esta spec

- Aceptación pública de invitaciones (`preview`/`accept`), ruta sin sesión y token en URL.
- Autogestión de perfil y cambio de contraseña (`/profile` sigue como placeholder).
- Cambios en `backend/`, DTOs, guards o migraciones.
- Instalación de dependencias npm nuevas o primitivos UI adicionales.
- Cambio inline de rol/estado ni rutas anidadas por organización.
- Gestión de cuentas `PLATFORM_ADMIN`.
- Envío de correos o generación de enlaces de aceptación.
- Consulta o filtrado de `AuditLog` (SPEC 10).
- Sincronización multi-pestaña de mutaciones de usuarios/invitaciones.

Cada uno de esos puntos, si se aborda, va en su propia spec.
