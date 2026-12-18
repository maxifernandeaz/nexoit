# SPEC 19 — Consulta de auditoría (frontend)

> **Estado:** Approved
> **Depende de:** SPEC 01, SPEC 10, SPEC 11, SPEC 12, SPEC 13, SPEC 14, SPEC 15, SPEC 16, SPEC 17, SPEC 18
> **Fecha:** 2026-12-17
> **Objetivo:** Implementar en `frontend/` la vista de consulta de auditoría de solo lectura `/audit-logs` sobre `GET /api/audit-logs` y `GET /api/audit-logs/:id`, con tabla paginada (`limit = 20`), filtros exactos sincronizados en URL, selector de organización MSP sin excluir la propia MSP ni registros históricos eliminados, filtros rápidos por actor/entidad y drawer de detalle con visibilidad diferenciada por rol.

## Historial de cambios

- **v1 (2026-12-17):** Versión inicial en estado `Draft`, basada en la verificación directa del módulo `backend/src/modules/audit/`, `frontend/src/api/generated/openapi.ts`, la arquitectura de `SPEC 11`–`SPEC 18`, `doc/ui/visual-guidelines.md` y `doc/ui/references/02-dashboard/dashboard.png`.

## Por qué existe esta spec

La SPEC 10 implementó en el backend los endpoints de solo lectura `GET /api/audit-logs` y `GET /api/audit-logs/:id`, la sanitización defensiva por rol (`MSP_ADMIN` vs `CLIENT_ADMIN`), la exclusión de eventos sin `organizationId` y de comentarios internos de tickets para `CLIENT_ADMIN`, y los tipos OpenAPI ya están generados en `frontend/src/api/generated/openapi.ts`. Sin embargo, la ruta `/audit-logs` en `frontend/src/app/router/app-router.tsx` sigue renderizando `PlaceholderPage`, `frontend/src/api/generated/index.ts` aún no re-exporta los DTOs de auditoría y falta definir la interfaz de filtrado exacto, paginación y visualización de detalle alineada con las reglas reales del backend.

### Contratos reales verificados en el backend (`backend/src/modules/audit/`)

- **Endpoints existentes (`audit.controller.ts`):**
  - `GET /api/audit-logs` (`AuditController_findAll`) → `AuditLogListResponseDto` (`items`, `meta`).
  - `GET /api/audit-logs/:id` (`AuditController_findOne`, con `ParseUUIDPipe({ version: '4' })`) → `AuditLogResponseDto`.
  - No existen endpoints `POST`, `PATCH`, `PUT`, `DELETE`, búsqueda full-text (`search`), exportación ni agregaciones de auditoría.
- **Permisos y aislamiento (`audit-scope.service.ts` y `audit-query.service.ts`):**
  - Solo `MSP_ADMIN` (en sesión `MSP` o `CLIENT`) y `CLIENT_ADMIN` (en sesión `CLIENT`) tienen acceso (`403` para `PLATFORM_ADMIN`, `MSP_TECHNICIAN` y `CLIENT_USER`).
  - En sesión `MSP` (`auth.orgId === auth.mspId`), `MSP_ADMIN` accede de forma agregada a eventos de su propia MSP y de todas sus `CLIENT` (incluidas `ACTIVE`, `SUSPENDED` y dadas de baja lógica con `deleted_at IS NOT NULL`), o puede filtrar por `?organizationId` (propia MSP o cualquiera de sus `CLIENT`). Un `?organizationId` inexistente o de otro tenant responde `404` (y registra `auth.cross_tenant_denied` si pertenece a otro tenant).
  - En sesión `CLIENT` (`auth.orgId !== auth.mspId`, tanto `MSP_ADMIN` en sesión cliente como `CLIENT_ADMIN`), la consulta queda estrictamente acotada a `auth.orgId`; enviar `?organizationId` distinto responde `404` y registra `auth.cross_tenant_denied`.
  - `CLIENT_ADMIN` nunca recibe `ipAddress` ni `userAgent` (siempre `null`), ni `email` dentro de `metadata` (omitido), ni eventos `ticket.comment_added` con `metadata.isInternal === true` (excluidos de listado y `404` en detalle). `MSP_ADMIN` recibe `ipAddress`, `userAgent`, `metadata.email` enmascarado (`j***@dominio.com`) y comentarios internos.
- **Filtros y validaciones exactas (`list-audit-logs-query.dto.ts` y `audit.constants.ts`):**
  - `organizationId?: string` (UUID v4).
  - `actorUserId?: string` (UUID v4, filtro pasivo anti-enumeración que soporta actores históricos o eliminados).
  - `action?: string` (coincidencia exacta tras `trim()`, longitud `1..100`, `/^[a-z0-9._-]+$/i`; cadena vacía responde `400`).
  - `entityType?: string` (coincidencia exacta tras `trim()`, longitud `1..64`, `/^[A-Za-z0-9_.-]+$/`; cadena vacía responde `400`).
  - `entityId?: string` (coincidencia exacta tras `trim()`, longitud `1..128`, sin caracteres de control `/^[^\p{Cc}]+$/u`; cadena vacía responde `400`).
  - `from?: string` y `to?: string` (timestamps ISO 8601 estrictos con hora y zona horaria explícita `Z` o `±HH:MM`, inclusivos; si ambos están presentes, `from <= to` y `to - from <= 90 días`).
  - `page?: number` (entero `>= 1`, default `1`) y `limit?: number` (entero `1..100`, default `20`).
  - Orden determinístico fijo en backend: `createdAt DESC, id DESC`.

## Alcance

**Incluido:**

- Re-exportar en `frontend/src/api/generated/index.ts` los tipos de auditoría ya presentes en `openapi.ts` (`AuditLogActorSummary`, `AuditLogOrganizationSummary`, `AuditLogResponse`, `AuditLogListMeta`, `AuditLogListResponse`, `ListAuditLogsQuery`), sin modificar `openapi.ts`.
- Crear el catálogo y etiquetas en español en `frontend/src/lib/audit-labels.ts` con las **43 acciones** reales emitidas en el backend y los **9 valores de `entityType`** reales (`Organization`, `User`, `RefreshToken`, `Invitation`, `Membership`, `Asset`, `Ticket`, `MaintenanceTask`, `AuditLog`), además de los formateadores de fechas y badges en `frontend/src/features/audit/lib/audit-formatters.ts` (reutilizando conversión local ↔ ISO 8601 UTC `Z`).
- Crear la capa HTTP de solo lectura `frontend/src/features/audit/api/audit-api.ts` sobre `apiClient` consumiendo exclusivamente `GET /api/audit-logs` y `GET /api/audit-logs/:id` con `AUDIT_PAGE_SIZE = 20` y sanitización defensiva de parámetros opcionales (omitiendo cadenas vacías para evitar `400`).
- Crear los hooks de consulta en `frontend/src/features/audit/hooks/use-audit-logs.ts` (`useAuditLogsList`, `useAuditLogDetail` sobre `queryKeys.auditLogs`, con `scopeKey`, `enabled: status === 'authenticated' && !isTransitioningContext` y propagación de `AbortSignal`) y `frontend/src/features/audit/hooks/use-audit-organization-filter.ts` para resolver `?organizationId=` en sesión `MSP`:
  - En sesión `MSP` (`MSP_ADMIN`), utiliza `TargetOrganizationSelector` sin `typeFilter` (permitiendo seleccionar tanto la propia organización `MSP` como cualquiera de sus `CLIENT`) y manteniendo vista agregada por defecto cuando `organizationId` está ausente.
  - Tolera `?organizationId=` válido perteneciente a una organización `CLIENT` dada de baja lógica (`deletedAt !== null`): si `GET /api/organizations/:id` responde `404` pero `GET /api/audit-logs` responde `200`, mantiene el filtro activo derivando el resumen visual desde el listado o un fallback identificable; solo limpia `?organizationId=` y muestra un `toast.info` si el UUID es inválido o si `GET /api/audit-logs` responde `404`.
  - En sesión `CLIENT` (`MSP_ADMIN` en sesión cliente o `CLIENT_ADMIN`), ignora cualquier `?organizationId=` en la URL, oculta el selector de organización y nunca envía `organizationId` al endpoint.
- Crear los componentes de UI en `frontend/src/features/audit/components/` siguiendo `doc/ui/visual-guidelines.md` y `doc/ui/references/02-dashboard/dashboard.png`:
  - `audit-logs-toolbar.tsx`: barra sobre `FilterToolbar` con:
    - Selector de organización (solo cuando `isMspSession && isMspAdmin`, con acción `Ver todas` para volver a la vista agregada).
    - `<Select>` de **Acción** agrupado/ordenado con las 43 acciones reales etiquetadas en español (y soporte de opción dinámica si llega por URL una acción válida fuera del catálogo).
    - `<Select>` de **Tipo de entidad** con los 9 `entityType` reales etiquetados en español (y soporte de opción dinámica si llega por URL un tipo válido fuera del catálogo).
    - Inputs de filtro exacto para **ID de entidad (`entityId`)** y **ID de actor (`actorUserId`, UUID v4)** con validación visual inline antes de aplicar, sin consultar `GET /api/users`, más **chips activos removibles** cuando `actorUserId` o `entityId` estén aplicados desde la tabla, el drawer o los inputs.
    - Dos inputs `<input type="datetime-local">` (**Desde** y **Hasta**) convertidos a ISO 8601 UTC (`Z`), validando en cliente `from <= to` y ventana `<= 90 días` con mensaje inline en español antes de enviar al backend.
  - `audit-logs-table.tsx`: tabla paginada (`limit = 20`) sobre superficie blanca con bordes discretos:
    - Columnas: Fecha/hora (`createdAt`), Acción (badge/etiqueta en español + código técnico discreto), Entidad (`entityType` + `entityId` truncado con copia o acceso a filtro rápido), Actor (`actor.fullName` con badge `Eliminado` si `actor.isDeleted`, o `Sistema / Sin actor` si `actor === null`), Organización (visible en sesión `MSP`, con badge de tipo/estado y badge `Eliminada` si `organization.isDeleted`), IP (visible solo para `MSP_ADMIN`; columna oculta para `CLIENT_ADMIN`) y acción `Ver detalle`.
    - Estados explícitos: `Skeleton` de carga, `Alert` destructivo con botón `Reintentar` (`formatApiErrorMessage`), `EmptyState` diferenciado con/sin filtros, y estado de página fuera de rango con botón para volver a la página 1.
  - `audit-log-detail-sheet.tsx`: drawer lateral (`Sheet`) sobre `GET /api/audit-logs/:id` con:
    - Cabecera con acción legible, código técnico (`action`), fecha/hora UTC formateada y UUID del registro con botón de copia.
    - Botones de filtro rápido **Filtrar por este actor** (cuando `actorUserId !== null`) y **Filtrar por esta entidad** (cuando `entityId !== null`), que aplican el filtro en la URL, reinician `page` a `1` y cierran el drawer.
    - Resumen de actor (`fullName`, `actorUserId`, badge `Dado de baja` si `isDeleted`) y organización (`name`, `slug`, `type`, `status`, badge `Eliminada` si `isDeleted`).
    - Sección técnica de red (**Dirección IP** y **User-Agent**) renderizada **únicamente cuando el rol activo es `MSP_ADMIN`**, completamente oculta para `CLIENT_ADMIN`.
    - Sección **Metadatos del evento** renderizando `metadata` como JSON formateado legible en bloque monoespaciado (con botón `Copiar JSON` y estado vacío cuando `metadata === null` o `{}`).
    - Manejo explícito de error `404` dentro del drawer (`Registro de auditoría no encontrado o fuera de ámbito`) y errores recuperables con botón `Reintentar`.
- Crear `frontend/src/features/audit/pages/audit-logs-page.tsx` con `<PageHeader title="Auditoría" ... />` visible desde el primer render (incluidos carga y error), sincronización bidireccional de `?organizationId=&actorUserId=&action=&entityType=&entityId=&from=&to=&page=` en `URLSearchParams`, y conectarla en `frontend/src/app/router/app-router.tsx` reemplazando `PlaceholderPage` dentro de `<RequirePermission resource="audit">`.
- Actualizar pruebas (`audit-api.spec.ts`, `audit-formatters.spec.ts`, `use-audit-logs.spec.tsx`, `audit-logs-page.spec.tsx` y `src/app/router/app-router.spec.tsx`) y verificar `typecheck`, `lint`, `test` y `build`.

**Fuera del alcance (specs futuras):**

- Cualquier modificación en `backend/` o edición manual de `frontend/src/api/generated/openapi.ts`.
- Instalación de dependencias npm adicionales.
- Consultas a `GET /api/users` para autocompletado de actores o creación de nuevos endpoints de búsqueda.
- Exportación CSV/JSON/PDF, búsqueda full-text sobre `metadata`, streaming/polling en tiempo real o gráficos estadísticos de auditoría.
- Auditoría global de plataforma (`PLATFORM_ADMIN`) o visualización de eventos con `organizationId === null`.
- Perfil de usuario (`/profile`).

## Decisiones heredadas que no se reabren

- `can(ctx, 'audit', 'read')` en `frontend/src/permissions/permissions.ts` ya implementa la matriz exacta (`true` solo para `MSP_ADMIN` y `CLIENT_ADMIN`, `false` para `PLATFORM_ADMIN`, `MSP_TECHNICIAN` y `CLIENT_USER`) y no requiere cambios en rutas ni navegación (`NAV_ITEMS` ya enlaza a `/audit-logs`).
- `queryKeys.auditLogs` (`all`, `list`, `detail`) ya existe en `frontend/src/lib/query-keys.ts` y se reutiliza sin alterar su estructura.
- El módulo de Auditoría es estrictamente de solo lectura (`append-only` en backend): no existen acciones de creación, edición ni eliminación en la UI.
- La implementación visual sigue obligatoriamente `doc/ui/visual-guidelines.md` y `doc/ui/references/02-dashboard/dashboard.png` (tema claro, superficies blancas, bordes discretos, sombras moderadas, azul marino en títulos y sidebar, azul eléctrico en acción/foco primario, accesibilidad WCAG 2.2 AA y diseño responsive).
- Prohibido `any` (`strict: true`, `noUncheckedIndexedAccess: true`), identificadores de código en inglés y textos visibles/mensajes de error en español.

## Modelo de datos y contratos del cliente

Esta spec no introduce entidades ni endpoints nuevos en el backend; consume los esquemas de `SPEC 10` ya presentes en `frontend/src/api/generated/openapi.ts`.

### 1. Re-exports OpenAPI (`frontend/src/api/generated/index.ts`)

```ts
// Auditoría (SPEC 19)
export type AuditLogActorSummary = RawSchemas['AuditLogActorSummaryDto'];
export type AuditLogOrganizationSummary =
  RawSchemas['AuditLogOrganizationSummaryDto'];
export type AuditLogResponse = RawSchemas['AuditLogResponseDto'];
export type AuditLogListMeta = RawSchemas['AuditLogListMetaDto'];
export type AuditLogListResponse = RawSchemas['AuditLogListResponseDto'];
export type ListAuditLogsQuery = NonNullable<
  operations['AuditController_findAll']['parameters']['query']
>;
```

### 2. Constantes y catálogo de dominio (`src/lib/audit-labels.ts` y `src/features/audit/api/audit-api.ts`)

- `AUDIT_PAGE_SIZE = 20`.
- `MAX_AUDIT_DATE_RANGE_DAYS = 90` (`90 * 24 * 60 * 60 * 1000` ms).
- `AUDIT_ACTION_REGEX = /^[a-z0-9._-]+$/i`, `MAX_AUDIT_ACTION_LENGTH = 100`.
- `AUDIT_ENTITY_TYPE_REGEX = /^[A-Za-z0-9_.-]+$/`, `MAX_AUDIT_ENTITY_TYPE_LENGTH = 64`.
- `AUDIT_ENTITY_ID_REGEX = /^[^\p{Cc}]+$/u`, `MAX_AUDIT_ENTITY_ID_LENGTH = 128`.
- **Catálogo de `entityType` reales (9 valores):** `Organization`, `User`, `RefreshToken`, `Invitation`, `Membership`, `Asset`, `Ticket`, `MaintenanceTask`, `AuditLog`.
- **Catálogo de `action` reales (43 valores):**
  - Autenticación: `auth.login_succeeded`, `auth.login_failed`, `auth.organization_selected`, `auth.refresh_reused`, `auth.cross_tenant_denied`, `auth.logout`.
  - Organizaciones: `organization.created`, `organization.updated`, `organization.suspended`, `organization.reactivated`, `organization.deleted`.
  - Invitaciones: `invitation.created`, `invitation.revoked`, `invitation.accepted`.
  - Membresías: `membership.created`, `membership.role_changed`, `membership.deactivated`, `membership.reactivated`.
  - Usuarios: `user.profile_updated`, `user.password_change_failed`, `user.password_changed`, `user.deleted`.
  - Inventario: `asset.created`, `asset.updated`, `asset.status_changed`, `asset.assigned`, `asset.unassigned`, `asset.deleted`.
  - Tickets: `ticket.created`, `ticket.updated`, `ticket.status_changed`, `ticket.assigned`, `ticket.unassigned`, `ticket.comment_added`, `ticket.deleted`.
  - Mantenimiento: `maintenance.created`, `maintenance.updated`, `maintenance.status_changed`, `maintenance.assigned`, `maintenance.unassigned`, `maintenance.completed`, `maintenance.recurred`, `maintenance.deleted`.

### 3. Parámetros de URL y consulta (`ListAuditLogsParams`)

```ts
export interface ListAuditLogsParams {
  page: number;
  limit: number;
  organizationId?: string;
  actorUserId?: string;
  action?: string;
  entityType?: string;
  entityId?: string;
  from?: string; // ISO 8601 UTC (...Z)
  to?: string;   // ISO 8601 UTC (...Z)
}
```

Parámetros sincronizados en `URLSearchParams` en `/audit-logs`:
- `organizationId` (UUID v4, solo aplicado y conservado en sesión `MSP`).
- `actorUserId` (UUID v4).
- `action` (coincidencia exacta válida según `AUDIT_ACTION_REGEX`).
- `entityType` (coincidencia exacta válida según `AUDIT_ENTITY_TYPE_REGEX`).
- `entityId` (coincidencia exacta válida según `AUDIT_ENTITY_ID_REGEX`).
- `from` y `to` (ISO 8601 UTC válido con zona horaria; solo se envían si ambos cumplen `from <= to` y `to - from <= 90 días`).
- `page` (entero `>= 1`, omitido en URL cuando es `1`).

## Plan de implementación

1. **Re-exports, etiquetas y capa HTTP:** Agregar los re-exports de auditoría en `frontend/src/api/generated/index.ts`, crear `frontend/src/lib/audit-labels.ts` (catálogo completo de 43 acciones y 9 tipos de entidad en español), crear `frontend/src/features/audit/api/audit-api.ts` (`listAuditLogs`, `getAuditLog`, `AUDIT_PAGE_SIZE = 20`) y cubrirlo con `frontend/src/features/audit/api/audit-api.spec.ts`.
2. **Formateadores y validadores temporales:** Crear `frontend/src/features/audit/lib/audit-formatters.ts` con helpers puros para formateo de fechas/horas, etiquetas y variantes de badge de acciones/entidades, conversión `datetime-local` ↔ ISO 8601 UTC (`Z`), validación de UUID v4 / `entityId` y validación de rango temporal (`from <= to` y `<= 90 días`), con pruebas en `frontend/src/features/audit/lib/audit-formatters.spec.ts`.
3. **Hooks de consulta y filtro de organización MSP:** Crear `frontend/src/features/audit/hooks/use-audit-logs.ts` (`useAuditLogsList`, `useAuditLogDetail` con `scopeKey` y `AbortSignal`) y `frontend/src/features/audit/hooks/use-audit-organization-filter.ts` (soporte de vista agregada MSP, selección de MSP propia o cliente, tolerancia de organizaciones dadas de baja lógica y bloqueo de `?organizationId` en sesión `CLIENT`), cubiertos por `frontend/src/features/audit/hooks/use-audit-logs.spec.tsx`.
4. **Barra de filtros y tabla paginada:** Crear `frontend/src/features/audit/components/audit-logs-toolbar.tsx` (selector opcional de organización MSP sin `typeFilter`, `<Select>` de acción y tipo de entidad, inputs validados para `actorUserId` y `entityId`, chips removibles de filtros activos, rango `datetime-local` `Desde`/`Hasta` con error inline si supera 90 días o `from > to`, y botón `Limpiar filtros`) y `frontend/src/features/audit/components/audit-logs-table.tsx` (tabla paginada `limit = 20`, columna IP condicional solo para `MSP_ADMIN`, badges `isDeleted` en actor/organización, `Skeleton`, `Alert` con `Reintentar`, `EmptyState` y página fuera de rango).
5. **Drawer de detalle (`Sheet`):** Crear `frontend/src/features/audit/components/audit-log-detail-sheet.tsx` consumiendo `GET /api/audit-logs/:id`, mostrando resumen completo, badges `isDeleted`, sección de red (`ipAddress` y `userAgent`) oculta para `CLIENT_ADMIN`, visor JSON formateado de `metadata` con copia al portapapeles y botones de filtro rápido por actor y por entidad.
6. **Página y enrutamiento:** Crear `frontend/src/features/audit/pages/audit-logs-page.tsx` con `<PageHeader title="Auditoría" ... />`, sincronización completa con `URLSearchParams` y manejo automático de `?organizationId` inválido o `404` en `/api/audit-logs`; conectar `AuditLogsPage` en `frontend/src/app/router/app-router.tsx` reemplazando `PlaceholderPage`; agregar `frontend/src/features/audit/__tests__/audit-logs-page.spec.tsx` y verificar en `frontend/src/app/router/app-router.spec.tsx` los accesos de los cinco roles.

## Criterios de aceptación

- [ ] `PLATFORM_ADMIN`, `MSP_TECHNICIAN` y `CLIENT_USER` mantienen el ítem de navegación oculto y el acceso a `/audit-logs` bloqueado (`RequirePermission` → `/403`) sin disparar llamadas a `/api/audit-logs`.
- [ ] En sesión `MSP`, `MSP_ADMIN` consulta `GET /api/audit-logs` sin `organizationId` por defecto (vista agregada de propia MSP + sus clientes) y puede seleccionar tanto su propia organización MSP como cualquiera de sus `CLIENT` desde `TargetOrganizationSelector` sincronizando `?organizationId=` en la URL.
- [ ] En sesión `MSP`, si `?organizationId=` corresponde a una organización cliente eliminada lógicamente (`GET /api/organizations/:id` responde `404` pero `GET /api/audit-logs` responde `200`), la vista conserva el filtro y muestra los registros históricos sin limpiar la URL; si `GET /api/audit-logs` responde `404` o el UUID es inválido, limpia `?organizationId=` y muestra un aviso.
- [ ] En sesión `CLIENT` (`MSP_ADMIN` en sesión cliente y `CLIENT_ADMIN`), `/audit-logs` oculta el selector de organización, ignora `?organizationId=` de la URL y nunca envía `organizationId` a `GET /api/audit-logs`.
- [ ] La barra de filtros permite seleccionar cualquiera de las 43 acciones y 9 `entityType` reales en español, ingresar `actorUserId` (UUID v4) y `entityId`, y definir un rango `Desde`/`Hasta` (`datetime-local` → ISO UTC `Z`) bloqueando en cliente el envío de rangos con `from > to` o `> 90 días`.
- [ ] La tabla pagina de a `20` registros respetando el orden del backend, muestra badges diferenciados cuando `actor.isDeleted` o `organization.isDeleted` es `true`, y oculta la columna de IP para `CLIENT_ADMIN` (mostrándola para `MSP_ADMIN`).
- [ ] Al seleccionar una fila se abre `AuditLogDetailSheet` consultando `GET /api/audit-logs/:id`, ocultando `ipAddress` y `userAgent` para `CLIENT_ADMIN`, mostrando `metadata` sanitizada en JSON formateado con botón de copia y permitiendo aplicar filtros rápidos por actor o entidad directamente en la URL.
- [ ] El diseño cumple `doc/ui/visual-guidelines.md` y `doc/ui/references/02-dashboard/dashboard.png`, sin texto en inglés visible al usuario y sin botones ni controles de creación, edición, borrado o exportación.
- [ ] En `frontend/`, `npm run typecheck`, `npm run lint`, `npm test` y `npm run build` finalizan con 0 errores sin modificar `backend/` ni `frontend/src/api/generated/openapi.ts`.

## Decisiones tomadas y descartadas

- **Sí — `<Select>` con catálogo de 43 acciones y 9 `entityType` reales en español (con soporte de valores válidos presentes en URL):** Evita errores tipográficos frente a filtros exactos del backend y muestra etiquetas legibles en español sin ocultar la clave técnica cuando hace falta.
- **No — Consultar `GET /api/users` para poblar un selector de `actorUserId`:** `GET /api/users` solo lista miembros activos/no eliminados de una organización por vez y para `CLIENT_ADMIN` restringe resultados a `CLIENT_USER`, lo que impediría filtrar por admins, técnicos MSP o usuarios eliminados; se reemplaza por input UUID exacto y filtro rápido tipo chip desde filas y drawer.
- **Sí — `TargetOrganizationSelector` sin `typeFilter` para `MSP_ADMIN` en sesión `MSP`:** El backend permite filtrar `?organizationId` tanto por clientes como por la propia organización MSP (`auth.mspId`), a diferencia de Inventario, Tickets y Mantenimiento que solo aplican a `CLIENT`.
- **Sí — Inputs `datetime-local` convertidos a ISO UTC `Z` con validación `<= 90 días` y `limit = 20`:** Coincide con las reglas estrictas de `ListAuditLogsQueryDto` (que rechaza fechas sin hora/timezone con `400`) y mantiene paginación uniforme con el resto de los módulos (`SPEC 13`–`SPEC 17`).
- **No — Fila expandible en tabla en lugar de drawer lateral:** Usar `Sheet` sobre `GET /api/audit-logs/:id` mantiene consistencia visual con toda la aplicación (`SPEC 13`–`SPEC 17`), ejercita el endpoint de detalle y evita sobrecargar la tabla con bloques JSON.

## Riesgos identificados

| Riesgo | Mitigación |
| --- | --- |
| Organización cliente eliminada lógicamente devuelve `404` en `GET /api/organizations/:id` pero `200` en `GET /api/audit-logs` | No abortar ni limpiar `?organizationId` por un `404` de `useTargetOrganizationDetail`; limpiar únicamente si `organizationId` no es UUID v4 válido o si `GET /api/audit-logs` responde `404` |
| Envío de rangos `from > to` o `> 90 días`, o cadenas vacías en filtros, provocando `400 Bad Request` | Validar rango temporal y formato UUID/regex en cliente antes de emitir la query y omitir claves vacías en `audit-api.ts` |
| Fuga visual de campos nulos de red (`IP` / `User-Agent`) para `CLIENT_ADMIN` | Condicionar el renderizado de la columna IP y de la sección de red en el drawer al rol `MSP_ADMIN`, además del ocultamiento garantizado por el backend |
| Eventos históricos con `actor === null` o `organization === null` o `isDeleted === true` | Renderizar fallbacks explícitos (`Sistema` / `Sin actor`, badge `Dado de baja` / `Eliminada`) y cubrirlos en unit/integration tests |

## Qué **no** entra en esta spec

- Modificaciones en `backend/` ni regeneración o edición manual de `frontend/src/api/generated/openapi.ts`.
- Instalación de dependencias npm adicionales.
- Endpoints o vistas para `PLATFORM_ADMIN` sobre eventos globales o con `organizationId === null`.
- Autocompletado de actores sobre `GET /api/users`, búsqueda full-text sobre `metadata`, exportación de logs o gráficos de actividad.
- Mutaciones sobre `AuditLog` (creación, edición o eliminación) y módulo de perfil (`/profile`).
