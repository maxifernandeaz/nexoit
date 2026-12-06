# SPEC 13 — Gestión de organizaciones en el frontend

> **Estado:** Implemented
> **Depende de:** SPEC 01, SPEC 04, SPEC 11, SPEC 12
> **Fecha:** 2026-12-06
> **Rama sugerida:** `spec-13-fe-gestion-de-organizaciones`
> **Objetivo:** Implementar en `frontend/` la gestión completa de organizaciones (`MSP` y `CLIENT`) sobre `/api/organizations`, incluyendo listado paginado con filtros en URL, creación, edición (también en estado `SUSPENDED`), detalle en drawer lateral, suspensión, reactivación, baja lógica con confirmación reforzada y sincronización local de `OrgSwitcher`.

## Historial de cambios

- **v1 (2026-12-06):** Versión inicial en estado `Draft`, alineada con `SPEC 04`, `SPEC 11` y `SPEC 12`.
- **v2 (2026-12-06):** Incorpora ajustes de revisión técnica: reemplazo de `refreshSession()` por `authApi.getOrganizations()` + actualización local de `activeOrganization` sin rotar `nexo_rt`, contrato completo de las 5 precondiciones `409` de `DELETE`, matriz cerrada de `canAccessOrganizations`, algoritmo de `slugifyOrganizationName`, envío de delta en `PATCH` con botón «Guardar» deshabilitado sin cambios, filtro `<select>` nativo accesible sin nuevas dependencias, re-exports tipados en `src/api/generated/index.ts` y reglas explícitas de caché, errores (`404`/`429`/`503`/red), paginación fuera de rango y compatibilidad con `app-router.spec.tsx`.

## Por qué existe esta spec

Con las SPECs 11 y 12 completadas, el frontend dispone de `AppShell`, RBAC base (`can(ctx, resource, action)`), capa HTTP con `apiClient`, aislamiento de caché por `scopeKey`, autenticación completa y `OrgSwitcher`. Sin embargo, la ruta `/organizations` continúa mostrando un `PlaceholderPage`.

Esta especificación habilita el primer módulo operativo del frontend para administrar organizaciones según el ámbito del usuario autenticado (`PLATFORM_ADMIN` sobre organizaciones `MSP`, y `MSP_ADMIN` en sesión `MSP` sobre su propia organización `MSP` y sus empresas `CLIENT`), manteniendo coherencia estricta con el contrato vigente de `/api/organizations` en `main` (`SPEC 04` y precondiciones agregadas por `SPECs 06–08`).

## Alcance

**Incluido:**

- Re-exportación de tipos OpenAPI faltantes en `frontend/src/api/generated/index.ts` (`CreateOrganizationRequest`, `UpdateOrganizationRequest`, `OrganizationListMeta` y `ListOrganizationsQuery`) sin editar `openapi.ts`.
- Primitivos UI reutilizables en `frontend/src/components/ui/`: `dialog.tsx` (sobre `@radix-ui/react-dialog` ya instalado) y `table.tsx` (tabla semántica estilizada con Tailwind v4). No se instalan paquetes npm nuevos.
- Ajuste puntual de `frontend/src/permissions/permissions.ts` (y `permissions.spec.ts`) para incorporar `'create' | 'edit' | 'suspend'` en `OrganizationAction` y habilitar `'edit'` también cuando `targetOrganization.status === 'SUSPENDED'` (alineado con `PATCH /api/organizations/:id`), manteniendo `'mutate'` por compatibilidad con `SPEC 11` y conservando los límites por rol/tipo (`MSP_ADMIN` no puede suspender, reactivar ni eliminar su propia `MSP`).
- Capa API de organizaciones (`src/features/organizations/api/organizations-api.ts`) sobre `apiClient` (`listOrganizations`, `getOrganization`, `createOrganization`, `updateOrganization`, `suspendOrganization`, `reactivateOrganization`, `deleteOrganization`).
- Validación de formularios con `react-hook-form` + `zod` (`src/features/organizations/schemas/organization-schema.ts`) alineada con `CreateOrganizationDto` y `UpdateOrganizationDto`, más helper puro `slugifyOrganizationName`.
- Hooks de TanStack Query (`src/features/organizations/hooks/use-organizations.ts`) con `scopeKey` reactivo (`deriveScopeKey`), `enabled: status === 'authenticated' && !isTransitioningContext`, propagación de `AbortSignal`, limpieza segura tras `DELETE` (`removeQueries` del detalle antes/junto con `invalidateQueries` de la lista) y sincronización local de `OrgSwitcher` para `MSP_ADMIN` mediante `authApi.getOrganizations()` (más actualización de `activeOrganization.name` y `activeOrganization.slug` en `useAuthStore` cuando se edita la `MSP` activa, sin rotar `nexo_rt`).
- Página `/organizations` (`OrganizationsPage`) reemplazando el placeholder en `AppRouter` (`src/app/router/app-router.tsx`):
  - Encabezado `<h1>Organizaciones</h1>` siempre renderizado desde el primer frame (incluso en estado de carga o error) para garantizar compatibilidad con `app-router.spec.tsx` y accesibilidad.
  - Barra de herramientas con búsqueda por nombre/slug (con debounce de `300 ms`) y filtro por estado (`ALL` | `ACTIVE` | `SUSPENDED`) mediante un `<select>` nativo accesible con `<Label>` estilizado con tokens existentes (`--input`, `--border`, `--ring`), sincronizados con `URLSearchParams` (`?page=&status=&search=`).
  - Tabla responsiva paginada (`limit = 20` fijo) con navegación Anterior/Siguiente, indicador de página y total, badges de tipo (`MSP` / `CLIENT`) y estado (`ACTIVE` / `SUSPENDED`), indicador visual de organización activa en la sesión, menú de acciones por fila filtrado por `can(...)`, y estado vacío específico con botón «Volver a la página 1» cuando `meta.totalPages > 0 && page > meta.totalPages`.
  - Modal de creación y edición (`OrganizationFormDialog`): autogenera `slug` desde `name` solo al crear hasta que el usuario edite `slug` manualmente; al editar conserva `slug` salvo modificación explícita, deshabilita «Guardar» si los valores normalizados coinciden con los iniciales y envía en `PATCH` únicamente los campos modificados; muestra errores `409` en el campo `slug` y errores generales/transitorios (`400`, `429` con `retryAfterSeconds`, `503`, red) en alerta accesible.
  - Drawer lateral de detalle (`OrganizationDetailSheet`) consumiendo `GET /api/organizations/:id`, mostrando aviso `Alert` warning dentro del propio drawer cuando `status === 'SUSPENDED'` (sin alterar `ContextBanner` global), fechas formateadas en español, `mspId: null` representado como `—`, y accesos rápidos a acciones permitidas.
  - Diálogos de confirmación (`OrganizationActionDialogs`) para Suspender, Reactivar y Eliminar, exigiendo escribir el `slug` exacto de la organización en el modal de baja lógica para habilitar el botón destructivo, y mostrando el mensaje `error.message` de `ApiError` ante cualquiera de las cinco precondiciones `409` del backend.
- Pruebas unitarias y de integración en Vitest + Testing Library para esquema, API, permisos actualizados y flujos completos de `OrganizationsPage`.

**Fuera del alcance (specs futuras):**

- Cualquier modificación en `backend/` (controladores, servicios, DTOs, guards o migraciones).
- Instalación de dependencias npm adicionales (`@radix-ui/react-select` u otras).
- Ampliación de `AuthBroadcastEvent` (`session-coordinator.ts`) o sincronización automática entre pestañas de cambios en `/organizations` (las mutaciones actualizan la pestaña actual).
- Ruta dedicada `/organizations/:id` o pestañas cruzadas de usuarios, invitaciones, inventario o tickets dentro del detalle de organización.
- Creación de usuarios o envío de invitaciones al crear una `MSP` o `CLIENT`.
- Selección de tamaño de página configurable (`10 / 20 / 50`), exportación CSV/PDF, ordenamiento por columnas adicionales o acciones masivas/por lote.
- Activación del `ContextBanner` global de `AppShell` al abrir el drawer de una organización `SUSPENDED`.

## Decisiones heredadas que no se reabren

- El backend es la única autoridad de autorización, aislamiento multi-tenant y validación de unicidad/precondiciones.
- `Organization.type` y `Organization.mspId` son inmutables y nunca se envían ni editan desde el frontend.
- `PLATFORM_ADMIN` opera exclusivamente sobre organizaciones `MSP`; `MSP_ADMIN` en sesión `MSP` opera sobre su propia `MSP` (solo lectura y edición de `name`/`slug`) y sus `CLIENT`; `MSP_ADMIN` en sesión `CLIENT`, `MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER` no tienen acceso al módulo (`403` / `ForbiddenPage`).
- No se amplía `AuthBroadcastEvent` ni se modifica la coordinación multi-pestaña de sesión cerrada en `SPEC 12`.
- Prohibido `any` en TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`).
- Todos los identificadores de código se escriben en inglés; todos los textos visibles, etiquetas accesibles y mensajes de error se escriben en español.
- No se introducen cambios manuales en `src/api/generated/openapi.ts`.

## Modelo de datos y contratos del cliente

### 1. Re-exports OpenAPI (`src/api/generated/index.ts`)

Se incorporan los siguientes re-exports derivados de `openapi.ts`:

```ts
export type OrganizationListMeta = RawSchemas['OrganizationListMetaDto'];
export type CreateOrganizationRequest = RawSchemas['CreateOrganizationDto'];
export type UpdateOrganizationRequest = RawSchemas['UpdateOrganizationDto'];
export type ListOrganizationsQuery = NonNullable<
  operations['OrganizationsController_list']['parameters']['query']
>;
```

### 2. Extensión de acciones RBAC (`src/permissions/permissions.ts`)

```ts
export type OrganizationAction =
  | 'read'
  | 'create'
  | 'edit'
  | 'suspend'
  | 'reactivate'
  | 'delete'
  | 'mutate';
```

> Nota: `'mutate'` se conserva exclusivamente por retrocompatibilidad con los tests y consumidores de `SPEC 11` (`targetOrganization.status !== 'SUSPENDED'`). Los controles de la UI de `/organizations` consultan siempre acciones específicas (`read`, `create`, `edit`, `suspend`, `reactivate`, `delete`). En otros recursos distintos de `'organizations'`, `can()` mantiene `if (action !== 'read') return false`.

Matriz completa de `canAccessOrganizations(ctx, action)`:

| Contexto de sesión | `targetOrganization` | `read` | `create` | `edit` | `suspend` | `reactivate` | `delete` | `mutate` *(compat)* |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `PLATFORM_ADMIN` (`PLATFORM`) | `null` | `true` | `true` | `false` | `false` | `false` | `false` | `true` |
| `PLATFORM_ADMIN` (`PLATFORM`) | `MSP` (`ACTIVE`) | `true` | `true` | `true` | `true` | `false` | `true` | `true` |
| `PLATFORM_ADMIN` (`PLATFORM`) | `MSP` (`SUSPENDED`) | `true` | `true` | `true` | `false` | `true` | `true` | `false` |
| `PLATFORM_ADMIN` (`PLATFORM`) | `CLIENT` (cualquier estado) | `true` | `true` | `false` | `false` | `false` | `false` | `false` |
| `MSP_ADMIN` (`MSP`) | `null` | `true` | `true` | `false` | `false` | `false` | `false` | `true` |
| `MSP_ADMIN` (`MSP`) | `MSP` (`ACTIVE`) *(propia)* | `true` | `true` | `true` | `false` | `false` | `false` | `true` |
| `MSP_ADMIN` (`MSP`) | `MSP` (`SUSPENDED`) *(defensivo)* | `true` | `true` | `true` | `false` | `false` | `false` | `false` |
| `MSP_ADMIN` (`MSP`) | `CLIENT` (`ACTIVE`) | `true` | `true` | `true` | `true` | `false` | `true` | `true` |
| `MSP_ADMIN` (`MSP`) | `CLIENT` (`SUSPENDED`) | `true` | `true` | `true` | `false` | `true` | `true` | `false` |
| Cualquier otro rol o ámbito (`CLIENT`, `MSP_TECHNICIAN`, `NONE`) | cualquiera | `false` | `false` | `false` | `false` | `false` | `false` | `false` |

Mapeo explícito en componentes de UI:

- Botón «Nueva organización» (`OrganizationsToolbar`): `can(sessionCtx, 'organizations', 'create')`.
- Acción «Ver detalle» (`OrganizationRow` / `OrganizationsTable`): disponible para cualquier fila listada cuando el usuario tiene `can(sessionCtx, 'organizations', 'read')`.
- Acción «Editar» (fila y drawer): `can(targetCtx, 'organizations', 'edit')`.
- Acción «Suspender» (fila y drawer): `can(targetCtx, 'organizations', 'suspend')`.
- Acción «Reactivar» (fila y drawer): `can(targetCtx, 'organizations', 'reactivate')`.
- Acción «Eliminar» (fila y drawer): `can(targetCtx, 'organizations', 'delete')`.

### 3. Parámetros de listado y URL (`src/features/organizations/api/organizations-api.ts`)

```ts
export type OrganizationStatusFilter = 'ALL' | OrganizationStatus;

export interface ListOrganizationsParams {
  page: number; // entero >= 1, default 1
  limit: number; // fijo 20
  status?: OrganizationStatus; // omitido si filtro es 'ALL'
  search?: string; // omitido si trim() === ''
}
```

Sincronización con `URLSearchParams`:

- `page`: entero positivo (`>= 1`); valores ausentes, no numéricos, decimales o `< 1` hacen fallback a `1`.
- `status`: solo `'ACTIVE'` o `'SUSPENDED'`; cualquier otro valor o ausencia equivale a `'ALL'` (se omite el parámetro `status` en la URL y en la query HTTP).
- `search`: texto normalizado con `trim()`. Si tras `trim()` resulta `""`, se omite de la URL y de la query HTTP; si supera `100` caracteres, se recorta a `100` antes de enviar la petición HTTP (`MAX_SEARCH_LENGTH = 100` en backend).
- Modificar `search` o `status` reinicia `page` a `1` (eliminando `page=1` o fijándolo consistentemente sin romper navegación atrás/adelante).

### 4. Validación, normalización y delta (`src/features/organizations/schemas/organization-schema.ts`)

```ts
export const ORGANIZATION_NAME_MIN = 2;
export const ORGANIZATION_NAME_MAX = 120;
export const ORGANIZATION_SLUG_MIN = 3;
export const ORGANIZATION_SLUG_MAX = 60;
export const ORGANIZATION_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const NO_CONTROL_CHARACTERS_REGEX = /^[^\p{Cc}]+$/u;
```

Reglas de validación y transformación:

- `name`: `string`, aplica `trim()`, longitud entre `2` y `120` tras `trim()`, y debe cumplir `NO_CONTROL_CHARACTERS_REGEX`.
- `slug`: `string`, aplica `trim().toLowerCase()`, longitud entre `3` y `60` tras normalizar, y debe cumplir `ORGANIZATION_SLUG_REGEX`.
- Helper `slugifyOrganizationName(name: string): string`:
  1. Normaliza con `.normalize('NFD').replace(/[\u0300-\u036f]/g, '')`.
  2. Convierte a minúsculas (`.toLowerCase()`).
  3. Reemplaza cualquier secuencia de caracteres fuera de `[a-z0-9]` por un guion `'-'`.
  4. Elimina guiones al inicio y al final (`.replace(/^-+|-+$/g, '')`).
  5. Trunca a `ORGANIZATION_SLUG_MAX` (`60`) caracteres y vuelve a recortar un posible guion final colgante (`.replace(/-+$/, '')`).
- Comportamiento en `OrganizationFormDialog`:
  - **Modo creación:** `slug` se autogenera mediante `slugifyOrganizationName(name)` mientras el usuario no haya editado manualmente el campo `slug` durante la sesión abierta del modal. Si el usuario edita `slug` (incluso si lo deja vacío), se marca como editado manualmente y deja de sobreescribirse desde `name` hasta cerrar/reabrir el modal.
  - **Modo edición:** `slug` inicia con el valor actual y nunca se autogenera desde `name`. Se comparan `name.trim()` y `slug.trim().toLowerCase()` contra los valores iniciales normalizados; el botón «Guardar» permanece deshabilitado mientras no exista al menos un campo modificado. Al enviar, `PATCH /api/organizations/:id` recibe únicamente el objeto delta con los campos modificados (`{ name }`, `{ slug }` o `{ name, slug }`).

### 5. Precondiciones de `DELETE` y manejo de errores HTTP

En `DELETE /api/organizations/:id`, el backend puede responder `409 Conflict` con cualquiera de cinco mensajes de precondición:

- `No se puede eliminar la organización porque tiene empresas cliente asociadas`
- `No se puede eliminar la organización porque tiene memberships activas`
- `No se puede eliminar la organización porque tiene activos de inventario no eliminados`
- `No se puede eliminar la organización porque tiene tickets asociados no eliminados`
- `No se puede eliminar la organización porque tiene tareas de mantenimiento asociadas no eliminadas`

Reglas uniformes de manejo de errores (`ApiError`):

- **`409 Conflict` en crear/editar:** mostrar `error.message` (`"El slug ya está en uso"`) directamente como error del campo `slug` mediante `setError('slug', { message })`.
- **`409 Conflict` en eliminar:** mostrar `error.message` dentro de un `Alert` destructivo en el diálogo de eliminación sin cerrar el diálogo.
- **`404 Not Found` en detalle/editar/suspender/reactivar/eliminar:** mostrar `toast.error(error.message || 'Organización no encontrada')`, cerrar el modal o drawer afectado e invalidar `queryKeys.organizations.all(scopeKey)` para retirar el registro obsoleto de la tabla.
- **`429 Too Many Requests`:** mostrar mensaje de espera en español; si `error.retryAfterSeconds` es un entero positivo, incluir `"Esperá ${seconds} segundos antes de volver a intentar."`.
- **`403 Forbidden`, `503 Service Unavailable`, error de red o timeout:** mostrar `error.message` en `Alert` dentro del modal/drawer o en estado de error con botón «Reintentar» en el listado. (`401` continúa delegado al interceptor de `apiClient` + `SessionBridge`).

### 6. Sincronización de `OrgSwitcher` sin rotar `nexo_rt`

Cuando un actor `MSP_ADMIN` completa con éxito `create`, `update`, `suspend`, `reactivate` o `delete`:

1. Si la mutación fue `update` sobre la organización actualmente seleccionada (`updated.id === useAuthStore.getState().activeOrganization?.id`), actualizar `activeOrganization` en `useAuthStore` preservando `id`, `type`, `mspId`, `role` y aplicando los nuevos `name` y `slug`.
2. Consultar `authApi.getOrganizations()` (`GET /api/auth/organizations`) y actualizar `organizations` en `useAuthStore` si la petición tiene éxito (envolviendo en `try/catch` no bloqueante para que un fallo secundario al refrescar el topbar no revierta ni oculte el éxito de la mutación CRUD ya persistida).
3. No invocar `refreshSession()`, no rotar `nexo_rt`, no incrementar `sessionEpoch` y no emitir eventos por `BroadcastChannel`.

## Plan de implementación

1. Re-exportar `OrganizationListMeta`, `CreateOrganizationRequest`, `UpdateOrganizationRequest` y `ListOrganizationsQuery` en `frontend/src/api/generated/index.ts`.
2. Actualizar `frontend/src/permissions/permissions.ts` y `frontend/src/permissions/permissions.spec.ts` implementando la matriz cerrada de `OrganizationAction` (`read`, `create`, `edit`, `suspend`, `reactivate`, `delete`, `mutate`), habilitando `'edit'` sobre `SUSPENDED` y conservando el comportamiento de `'mutate'`.
3. Crear los primitivos UI `frontend/src/components/ui/dialog.tsx` (sobre `@radix-ui/react-dialog`) y `frontend/src/components/ui/table.tsx` con accesibilidad WCAG 2.2 AA y tokens de `globals.css`.
4. Implementar `frontend/src/features/organizations/schemas/organization-schema.ts` (`createOrganizationSchema`, `updateOrganizationSchema`, `slugifyOrganizationName`) y sus pruebas unitarias en `organization-schema.spec.ts`.
5. Implementar `frontend/src/features/organizations/api/organizations-api.ts` con las siete operaciones tipadas sobre `apiClient`, más `organizations-api.spec.ts`.
6. Implementar `frontend/src/features/organizations/hooks/use-organizations.ts`:
   - `useOrganizationsList(params)` y `useOrganizationDetail(id | null)` con `scopeKey` reactivo, `enabled: status === 'authenticated' && !isTransitioningContext` y `AbortSignal`.
   - `useCreateOrganization`, `useUpdateOrganization`, `useSuspendOrganization`, `useReactivateOrganization` y `useDeleteOrganization`, ejecutando `removeQueries` del detalle eliminado al completar `delete`, invalidando `queryKeys.organizations.all(scopeKey)` y ejecutando la sincronización local de `OrgSwitcher` para `MSP_ADMIN`.
7. Construir los componentes de UI del módulo en `frontend/src/features/organizations/components/`:
   - `organizations-toolbar.tsx` (búsqueda con debounce de `300 ms`, `<select>` nativo accesible con `<Label>` para `ALL | ACTIVE | SUSPENDED`, botón de creación según permiso `create`).
   - `organizations-table.tsx` (tabla responsiva con estados de carga `Skeleton`/vacío/error/página fuera de rango `page > meta.totalPages`, paginación fija `limit = 20`, badges de tipo y estado, marca de organización activa y menú de acciones por fila según `can(...)`).
   - `organization-form-dialog.tsx` (modal Crear/Editar con autogeneración de `slug` solo en creación, botón «Guardar» deshabilitado sin cambios normalizados, envío delta en `PATCH`, mapeo de `409` al campo `slug` y `429`/`503`/red en alerta).
   - `organization-detail-sheet.tsx` (drawer lateral con `GET /api/organizations/:id`, `Alert` warning interno cuando `status === 'SUSPENDED'`, fechas en español, `mspId: null` como `—` y botones de acciones permitidas).
   - `organization-action-dialogs.tsx` (confirmaciones para Suspender, Reactivar y Eliminar exigiendo escribir el `slug` exacto en baja lógica, mostrando cualquier `409` de precondición en `Alert` destructivo).
8. Integrar `OrganizationsPage` (`frontend/src/features/organizations/pages/organizations-page.tsx`) manteniendo `<h1>Organizaciones</h1>` siempre visible desde el primer render, sincronizado con `URLSearchParams`, y conectarla en `frontend/src/app/router/app-router.tsx`.
9. Escribir pruebas de integración en `frontend/src/features/organizations/__tests__/organizations-page.spec.tsx` cubriendo `PLATFORM_ADMIN`, `MSP_ADMIN`, filtros en URL, página fuera de rango, creación, edición en `ACTIVE` y `SUSPENDED` (delta y botón deshabilitado), suspensión, reactivación, eliminación con confirmación por `slug` (y limpieza de detalle), errores `409` (los casos de precondición), `404`, `429` y actualización de `OrgSwitcher` vía `getOrganizations()`.

## Criterios de aceptación

- [x] `PLATFORM_ADMIN` accede a `/organizations`, ve el listado de `MSP`s y puede crear, editar (incluso `SUSPENDED`), ver detalle, suspender, reactivar y eliminar `MSP`s.
- [x] `MSP_ADMIN` en sesión `MSP` accede a `/organizations`, ve su propia `MSP` y sus `CLIENT`s, puede crear `CLIENT`s, editar su `MSP` o cualquier `CLIENT` (incluso `SUSPENDED`), y suspender, reactivar o eliminar únicamente `CLIENT`s (nunca su propia `MSP`).
- [x] Roles sin permiso (`MSP_ADMIN` en sesión `CLIENT`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER`) no ven el enlace en la navegación y al visitar `/organizations` reciben `403` (`ForbiddenPage`).
- [x] `OrganizationsPage` renderiza `<h1>Organizaciones</h1>` desde el primer render (sin romper `app-router.spec.tsx`).
- [x] Los parámetros `page`, `status` (`<select>` accesible) y `search` se sincronizan con `URLSearchParams`, sobreviven a la recarga y reinician `page` a `1` al modificar `search` o `status`; cuando `meta.totalPages > 0 && page > meta.totalPages`, se muestra estado vacío con acción para volver a la página `1`.
- [x] En creación, `slug` se autogenera con `slugifyOrganizationName` (incluyendo normalización de acentos y truncado a `60` caracteres sin guion final) hasta edición manual; en edición, `slug` no se autogenera, el botón «Guardar» permanece deshabilitado mientras los valores normalizados no cambien y `PATCH` envía solo los campos modificados.
- [x] Los errores `409` de slug duplicado se muestran en el campo `slug`; cualquier `409` de precondición al eliminar se muestra con su mensaje real en el diálogo de eliminación; los `404` cierran el modal/drawer, notifican e invalidan el listado; los `429` informan el tiempo de espera cuando exista `retryAfterSeconds`.
- [x] El botón de confirmar en el diálogo de eliminación permanece deshabilitado hasta que el usuario escribe el `slug` exacto; al confirmar con éxito, se cierra el drawer y se limpia la query de detalle sin disparar un refetch `404`.
- [x] El drawer de detalle muestra un `Alert` warning cuando la organización está `SUSPENDED` sin activar `ContextBanner` global, formatea fechas en español y muestra `—` cuando `mspId` es `null`.
- [x] Tras mutar organizaciones como `MSP_ADMIN`, se invalida la caché de `organizations`, se actualiza `useAuthStore.organizations` vía `authApi.getOrganizations()` (sin rotar `nexo_rt`) y se refleja el nuevo `name`/`slug` en `activeOrganization` si editó su propia `MSP`.
- [x] `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` y `npm run build` pasan sin errores ni `any` en `frontend/`. *(Nota: `prettier` aplicado a los archivos nuevos de la spec; `format:check` global en Windows reporta diferencias de fin de línea `CRLF` preexistentes en el repositorio.)*

## Decisiones tomadas y descartadas

- **Sí:** Sincronizar `OrgSwitcher` tras mutaciones de `MSP_ADMIN` con `authApi.getOrganizations()` y actualización local de `activeOrganization` (`name`, `slug`) en `useAuthStore`, sin ampliar `AuthBroadcastEvent`. Evita rotaciones innecesarias de `nexo_rt` y riesgos de expulsión si fallara el refresco secundario, manteniendo cerrada la capa de coordinación multi-pestaña de `SPEC 12`.
- **No:** Invocar `refreshSession()` en cada mutación CRUD de organizaciones o agregar nuevos eventos a `BroadcastChannel`.
- **Sí:** Lista en `/organizations` + Modales + Drawer lateral (`Sheet`) para detalle. Evita proliferación de rutas en el MVP manteniendo inspección rápida sin perder el contexto de filtros/paginación.
- **No:** Ruta dedicada `/organizations/:id`.
- **Sí:** Incorporar `'create' | 'edit' | 'suspend'` en `permissions.ts` habilitando `'edit'` en `SUSPENDED` y conservando `'mutate'` para compatibilidad con `SPEC 11`.
- **No:** Bloquear edición de suspendidas en UI o eliminar `'mutate'` rompiendo tests existentes.
- **Sí:** Deshabilitar «Guardar» sin cambios normalizados y enviar únicamente los campos modificados (delta) en `PATCH`.
- **No:** Permitir envío sin cambios o cerrar silenciosamente en submit.
- **Sí:** Usar `<select>` nativo accesible con `<Label>` para filtrar por estado. Cumple WCAG 2.2 AA y evita instalar `@radix-ui/react-select`.
- **No:** Instalar dependencias adicionales de UI para un único selector.
- **Sí:** Confirmación reforzada escribiendo el `slug` exacto para `DELETE`, con `removeQueries` sobre el detalle eliminado antes/junto con `invalidateQueries`.
- **No:** Confirmación simple con un clic para `DELETE`.

## Riesgos identificados

| Riesgo | Mitigación |
| --- | --- |
| Otras pestañas abiertas conservan el listado previo de `OrgSwitcher` tras una mutación de `MSP_ADMIN` | Decisión explícita de no ampliar `BroadcastChannel` (`SPEC 12`); si otra pestaña intenta seleccionar una `CLIENT` ya eliminada/suspendida, `AppShellLayout` maneja el `404` recargando `authApi.getOrganizations()`. |
| Refetch `404` espurio del drawer al eliminar la organización que se está inspeccionando | Cerrar el drawer y ejecutar `queryClient.removeQueries({ queryKey: queryKeys.organizations.detail(scopeKey, id) })` al confirmar `DELETE`. |
| Navegación directa o post-borrado deja `?page=N` mayor que `meta.totalPages` | Detectar `meta.totalPages > 0 && page > meta.totalPages` y renderizar estado vacío con botón «Volver a la página 1». |
| Render inicial en tests de router sin mock HTTP (`app-router.spec.tsx`) | Mantener `<h1>Organizaciones</h1>` renderizado en todos los estados de `OrganizationsPage` (`loading`, `error`, `success`). |

## Lo que NO está en esta spec

- Cambios en `backend/` (código, DTOs, guards o migraciones).
- Instalación de dependencias npm nuevas.
- Sincronización multi-pestaña de mutaciones CRUD de organizaciones (`AuthBroadcastEvent` permanece cerrado en `SPEC 12`).
- Ruta dedicada `/organizations/:id` y vistas cruzadas de usuarios, invitaciones, activos o tickets.
- Selector configurable de cantidad de ítems por página (`limit` distinto de `20`) o acciones masivas/exportación.
- Activación del `ContextBanner` global del `AppShell` al abrir el drawer de detalle de una organización suspendida.
