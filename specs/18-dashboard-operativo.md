# SPEC 18 — Dashboard operativo en el frontend

> **Estado:** Approved
> **Depende de:** SPEC 01, SPEC 09, SPEC 11, SPEC 12, SPEC 13, SPEC 14, SPEC 15, SPEC 16, SPEC 17
> **Fecha:** 2026-12-15
> **Objetivo:** Implementar en `frontend/` la vista operativa `/dashboard` sobre `GET /api/dashboard` con KPIs, desgloses visuales, filtro opcional por cliente en MSP y enlaces rápidos filtrados según RBAC.

## Historial de cambios

- **v1 (2026-12-15):** Versión inicial en estado `Draft`, ajustada a la estructura y reglas de `/spec`.

## Por qué existe esta spec

La SPEC 09 implementó `GET /api/dashboard` en el backend y sus tipos ya están generados en `frontend/src/api/generated/openapi.ts`, pero la ruta `/dashboard` todavía muestra `PlaceholderPage`. Además, `doc/ui/references/02-dashboard/dashboard.png` incluye gráficos temporales y estado de servicios que no existen en `SPEC 09`, por lo que hace falta fijar cómo adaptar el diseño visual a los contadores snapshot reales sin inventar métricas.

## Alcance

**Incluido:**

- Re-exportar en `frontend/src/api/generated/index.ts` los subtipos faltantes de `DashboardResponseDto` y `GetDashboardQuery` (`DashboardResponse` ya existe en ese archivo).
- Crear la capa API de solo lectura `frontend/src/features/dashboard/api/dashboard-api.ts` sobre `apiClient` consumiendo `GET /api/dashboard`.
- Crear helpers puros de navegación en `frontend/src/features/dashboard/lib/dashboard-links.ts` para enlazar a `/organizations`, `/assets`, `/tickets` y `/maintenance` con filtros en `URLSearchParams` compatibles con cada página destino.
- Crear los hooks `frontend/src/features/dashboard/hooks/use-dashboard.ts` (sobre `queryKeys.dashboard.summary`) y `frontend/src/features/dashboard/hooks/use-dashboard-client-filter.ts` (sincronización de `?organizationId=` en sesión `MSP`, usando `TargetOrganizationSelector` para `MSP_ADMIN` y `authStore.organizations` para `MSP_TECHNICIAN`).
- Implementar los componentes visuales en `frontend/src/features/dashboard/components/` siguiendo `doc/ui/visual-guidelines.md` y `doc/ui/references/02-dashboard/dashboard.png` (tema claro, superficies blancas, bordes discretos, sin librerías externas de gráficos):
  - Fila superior de 4 tarjetas KPI adaptadas al ámbito (`MSP` agregado vs `CLIENT`).
  - Bloques de desglose con barras proporcionales y badges para `tickets` (`byStatus`, `byPriority`), `maintenance` (`overdue`, `upcoming7d`, `unassigned`, `byStatus`, `byPriority`), `assets` (`unassigned`, `byStatus`, `byCategory`) y `organizations` (solo cuando `organizations !== null`).
  - Aviso contextual cuando la organización cliente visualizada está `SUSPENDED` y nota discreta para `CLIENT_USER` indicando que sus métricas de tickets reflejan solo sus tickets solicitados.
  - Estados explícitos de carga (`DashboardSkeleton`), error recuperable (`Alert` con botón `Reintentar` usando `formatApiErrorMessage`) y recuperación automática ante `404` por `?organizationId=` inválido o fuera de ámbito.
- Implementar `frontend/src/features/dashboard/pages/dashboard-page.tsx` y reemplazar `PlaceholderPage` en `frontend/src/app/router/app-router.tsx` para la ruta `ROUTE_PATHS.DASHBOARD`.

**Fuera del alcance (specs futuras):**

- Cualquier modificación en `backend/` o en `frontend/src/api/generated/openapi.ts`.
- Instalación de dependencias npm adicionales (por ejemplo, librerías externas de gráficos).
- Gráficos de series temporales, actividad reciente, estado de servicios o selector de rango de fechas.
- Auto-refresco por polling, botón de actualización manual o exportación CSV/PDF.
- Módulo de Auditoría en `/audit-logs` (SPEC 19) y perfil en `/profile`.

## Decisiones heredadas que no se reabren

- `PLATFORM_ADMIN` (`scope === 'PLATFORM'`) recibe `403` en `GET /api/dashboard`; `can(ctx, 'dashboard', 'read')` en `frontend/src/permissions/permissions.ts` ya devuelve `false` y la ruta sigue protegida por `RequirePermission`.
- `MSP_TECHNICIAN` nunca dispara `GET /api/organizations` (`403`); resuelve clientes únicamente desde `authStore.organizations` filtrado por `type === 'CLIENT'`.
- En sesión `CLIENT`, el usuario opera siempre sobre `activeOrganization` sin selector de cliente e ignorando `?organizationId=` en la URL.
- Prohibido `any` (`strict: true`, `noUncheckedIndexedAccess: true`), prohibido editar `openapi.ts` a mano y todos los textos visibles deben estar en español con identificadores en inglés.

## Modelo de datos y contratos del cliente

Esta spec no introduce entidades ni endpoints nuevos en backend; reutiliza `DashboardResponseDto` de `SPEC 09`.

### 1. Re-exports OpenAPI (`frontend/src/api/generated/index.ts`)

`DashboardResponse` ya está exportado. Se agregan:

```ts
export type DashboardScope = DashboardResponse['scope'];
export type DashboardOrganizationsSummary =
  RawSchemas['DashboardOrganizationsSummaryDto'];
export type DashboardAssetsSummary = RawSchemas['DashboardAssetsSummaryDto'];
export type DashboardAssetsByStatus = RawSchemas['DashboardAssetsByStatusDto'];
export type DashboardAssetsByCategory =
  RawSchemas['DashboardAssetsByCategoryDto'];
export type DashboardTicketsSummary = RawSchemas['DashboardTicketsSummaryDto'];
export type DashboardTicketsByStatus =
  RawSchemas['DashboardTicketsByStatusDto'];
export type DashboardTicketsByPriority =
  RawSchemas['DashboardTicketsByPriorityDto'];
export type DashboardMaintenanceSummary =
  RawSchemas['DashboardMaintenanceSummaryDto'];
export type DashboardMaintenanceByStatus =
  RawSchemas['DashboardMaintenanceByStatusDto'];
export type DashboardMaintenanceByPriority =
  RawSchemas['DashboardMaintenanceByPriorityDto'];
export type GetDashboardQuery = NonNullable<
  operations['DashboardController_getSummary']['parameters']['query']
>;
```

### 2. Query keys (`frontend/src/lib/query-keys.ts`)

Reutiliza sin cambios `queryKeys.dashboard.all(scopeKey)` y `queryKeys.dashboard.summary(scopeKey, organizationId)`.

### 3. Contratos internos del módulo (`frontend/src/features/dashboard/`)

```ts
// api/dashboard-api.ts
getDashboardSummary(
  query?: GetDashboardQuery,
  signal?: AbortSignal,
): Promise<DashboardResponse>;

// lib/dashboard-links.ts
buildOrganizationsLink(status?: OrganizationStatus): string;
buildAssetsLink(params?: {
  organizationId?: string | null;
  status?: AssetStatus;
  assignment?: 'UNASSIGNED';
}): string;
buildTicketsLink(params?: {
  organizationId?: string | null;
  status?: TicketStatus;
  assignment?: 'UNASSIGNED';
}): string;
buildMaintenanceLink(params?: {
  organizationId?: string | null;
  overdue?: 'OVERDUE';
  assignment?: 'UNASSIGNED';
}): string;
```

Convenciones de KPIs superiores (4 tarjetas):
- Cuando `data.organizations !== null` (`MSP` agregado): **Clientes** (`organizations.total`), **Activos** (`assets.total`), **Tickets abiertos** (`tickets.open`) y **Mantenimiento** (`maintenance.overdue` y `maintenance.upcoming7d`).
- Cuando `data.organizations === null` (`CLIENT` o `MSP` filtrado por cliente): **Activos totales** (`assets.total`), **Activos sin asignar** (`assets.unassigned`), **Tickets abiertos** (`tickets.open`) y **Mantenimiento** (`maintenance.overdue` y `maintenance.upcoming7d`).

## Plan de implementación

1. **Re-exports y cliente HTTP:** Agregar los re-exports OpenAPI en `frontend/src/api/generated/index.ts`, crear `frontend/src/features/dashboard/api/dashboard-api.ts` y cubrirlo con `dashboard-api.spec.ts`.
2. **Helpers de enlaces rápidos:** Implementar `frontend/src/features/dashboard/lib/dashboard-links.ts` respetando los query params reales de `/organizations`, `/assets`, `/tickets` y `/maintenance`, con pruebas unitarias en `dashboard-links.spec.ts`.
3. **Hooks de consulta y filtro MSP:** Crear `frontend/src/features/dashboard/hooks/use-dashboard.ts` y `frontend/src/features/dashboard/hooks/use-dashboard-client-filter.ts` (con manejo de `?organizationId=`, limpieza ante UUID inválido o `404` y aislamiento de `MSP_TECHNICIAN`), con pruebas unitarias en `use-dashboard.spec.tsx` y `use-dashboard-client-filter.spec.tsx`.
4. **Componentes de tarjetas y desgloses:** Crear en `frontend/src/features/dashboard/components/` los componentes `dashboard-kpi-grid.tsx`, `dashboard-breakdown-card.tsx`, `dashboard-organizations-section.tsx`, `dashboard-tickets-section.tsx`, `dashboard-maintenance-section.tsx`, `dashboard-assets-section.tsx` y `dashboard-skeleton.tsx` reutilizando `src/lib/asset-labels.ts`, `src/lib/ticket-labels.ts` y `src/lib/maintenance-labels.ts`.
5. **Página y enrutamiento:** Implementar `frontend/src/features/dashboard/pages/dashboard-page.tsx` con `PageHeader`, selector opcional de cliente MSP, aviso de organización `SUSPENDED` y estados de error; conectar `DashboardPage` en `frontend/src/app/router/app-router.tsx` reemplazando `PlaceholderPage` en `/dashboard`; agregar `src/features/dashboard/__tests__/dashboard-page.spec.tsx` y actualizar `src/app/router/app-router.spec.tsx`.

## Criterios de aceptación

- [x] `PLATFORM_ADMIN` mantiene el enlace oculto y el acceso bloqueado en `/dashboard`.
- [x] En sesión `MSP`, `/dashboard` consulta `GET /api/dashboard` sin `organizationId` por defecto y muestra 4 KPIs superiores más los bloques `organizations`, `tickets`, `maintenance` y `assets`.
- [x] En sesión `MSP`, el selector de cliente sincroniza `?organizationId=` en la URL; `MSP_ADMIN` usa `TargetOrganizationSelector` sobre `/api/organizations` y `MSP_TECHNICIAN` usa `authStore.organizations` sin disparar `GET /api/organizations`.
- [x] En sesión `CLIENT`, `/dashboard` no muestra selector de cliente, ignora `?organizationId=` en la URL, oculta el bloque `organizations` y adapta las 4 KPIs superiores.
- [x] En `CLIENT_USER`, el bloque de tickets muestra el aviso aclaratorio de que los contadores reflejan sus tickets solicitados.
- [x] Los enlaces rápidos navegan con `organizationId` propagado (cuando aplica) y filtros válidos hacia `/assets`, `/tickets` y `/maintenance`; los enlaces hacia `/organizations` solo se renderizan cuando `can(ctx, 'organizations', 'read')` es `true`.
- [x] Un `?organizationId=` con formato UUID inválido o respuesta `404` limpia el parámetro de la URL y vuelve a la vista agregada MSP; un fallo `5xx` o de red muestra `Alert` con botón `Reintentar`.
- [x] El diseño respeta `doc/ui/references/02-dashboard/dashboard.png` y `doc/ui/visual-guidelines.md` sin gráficos temporales ni métricas fuera de `DashboardResponseDto`.
- [x] En `frontend/`, `npm run typecheck`, `npm run lint`, `npm test` y `npm run build` pasan con 0 errores sin cambios en `backend/` ni en `openapi.ts`.

## Decisiones tomadas y descartadas

- **Sí — Adaptar `dashboard.png` con barras proporcionales CSS/Tailwind y badges:** Cubre todos los desgloses de `DashboardResponseDto` sin instalar librerías de gráficos ni inventar series temporales.
- **No — Incluir gráficos de líneas temporales, actividad reciente o estado de servicios:** `GET /api/dashboard` (SPEC 09) no provee series ni logs; esos datos corresponden a endpoints inexistentes o a SPEC 10/19.
- **Sí — Selector opcional de cliente MSP sincronizado en URL (`?organizationId=`):** Mantiene consistencia con Inventario (SPEC 15), Tickets (SPEC 16) y Mantenimiento (SPEC 17).
- **No — Mostrar enlaces a `/organizations` para `MSP_TECHNICIAN`:** `MSP_TECHNICIAN` no tiene permiso de lectura sobre `/organizations` (`403`).

## Riesgos identificados

| Riesgo | Mitigación |
| --- | --- |
| Query params desalineados al navegar desde el dashboard | Centralizar la construcción de URLs en `dashboard-links.ts` con tests alineados a los parsers reales de cada módulo |
| Llamadas `403` accidentales de `MSP_TECHNICIAN` a `/api/organizations` | Reutilizar el patrón de hook bifurcado por rol (`MSP_ADMIN` vs `MSP_TECHNICIAN`) y verificarlo con tests de integración |
| Organización `CLIENT` `SUSPENDED` seleccionada vía URL por `MSP_ADMIN` o `MSP_TECHNICIAN` | Mostrar aviso contextual de estado suspendido usando el resumen de la organización seleccionada y el mismo manejo seguro de SPEC 16–17 |

## Qué **no** entra en esta spec

- Cambios en `backend/` ni regeneración manual de `frontend/src/api/generated/openapi.ts`.
- Gráficos temporales, estado de servicios o actividad reciente.
- Auto-refresco periódico, botón de recarga manual en cabecera o exportación de reportes.
- Auditoría (`/audit-logs`) y perfil de usuario (`/profile`).
