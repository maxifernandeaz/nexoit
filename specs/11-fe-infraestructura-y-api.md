# SPEC 11 — Infraestructura base, capa API y AppShell del frontend

> **Estado:** En revisión
> **Depende de:** SPEC 01, SPEC 03, SPEC 04, SPEC 05, SPEC 06, SPEC 07, SPEC 08, SPEC 09, SPEC 10
> **Fecha:** 2026-11-30
> **Rama sugerida:** `spec-11-fe-infraestructura-y-api`
> **Objetivo:** Establecer desde cero la infraestructura base de `frontend/`, su capa de comunicación HTTP con OpenAPI tipado y refresh single-flight desacoplado, el aislamiento multi-tenant en TanStack Query, el motor de permisos/navegación RBAC, el sistema visual base con accesibilidad WCAG 2.2 AA y el `AppShell` navegable con rutas placeholder.

## Historial de cambios

- **v1 (2026-11-29):** Versión inicial en estado `Draft`, pendiente de revisión y aprobación explícita.
- **v2 (2026-11-30):** Separa `PermissionContext` en sesión activa y `targetOrganization` con motor tipado `can(ctx, resource, action)` y excepciones `reactivate`/`delete` sobre `SUSPENDED` (SPEC 04); adelanta la coordinación multi-pestaña de refresh a SPEC 12; actualiza `deriveScopeKey()` a clave compuesta por identidad y ámbito; agrega `sessionEpoch`, `isCurrentSessionEpoch` y resiliencia `try/finally` en `resetTenantSessionCache()`; especifica script OpenAPI cross-platform (`scripts/generate-openapi-types.mjs`), Prettier (`format`/`format:check`), regla ESLint `@typescript-eslint/no-explicit-any: 'error'`, división explícita de verificación WCAG 2.2 AA (automática vs manual) y carácter exclusivamente visual de las rutas placeholder. Se mantiene en estado `Draft`.
- **v3 (2026-12-06):** Resuelve contradicción de estado pasando el documento a `En revisión` tras la implementación técnica de los bloques 1–9, las correcciones de auditoría (H1, H2, aislamiento en `resetTenantSessionCache` y navegación en estados no autenticados) y la actualización de `README.md`. Queda pendiente la verificación manual WCAG 2.2 AA (`AC-18`) y la auditoría final de cierre.
- **v4 (2026-12-06):** Cierre documental definitivo en estado `En revisión`: registra la aprobación de la auditoría manual WCAG 2.2 AA (`AC-18`) en escritorio (`1280×800`) y móvil (`375×812`), los resultados reportados de las cinco verificaciones automatizadas en `frontend/` y la aclaración documental sobre `doc/ui/README.md` y `doc/ui/visual-guidelines.md`. Listo para aprobación mediante auditoría final.

## Por qué existe esta spec

Con las SPECs 01 a 10 completadas y mergeadas en `main` (más la tarea técnica `chore/db-seed`), el backend NestJS expone el contrato completo de autenticación por cookie rotatoria `nexo_rt` + access token JWT HS256, multi-tenancy (`PLATFORM`, `MSP`, `CLIENT`), inventario, tickets, mantenimiento preventivo, dashboard y auditoría, junto con la especificación OpenAPI en `/api/docs-json`. Sin embargo, la carpeta `frontend/` aún no existe en el repositorio.

Antes de construir pantallas funcionales de autenticación (SPEC 12) o módulos operativos (SPECs 13–19), es indispensable contar con una base arquitectónica sólida en `frontend/` que garantice:

1. **Aislamiento multi-tenant en el cliente:** separación estricta de caché por ámbito (`scopeKey`) y limpieza segura ante cambio de organización o cierre de sesión, evitando fugas de datos o respuestas tardías entre tenants.
2. **Integridad de sesión y CSRF:** cumplimiento exacto del contrato real de `/api/auth/*` (rotación sin ventana de gracia mediante refresh *single-flight*, manejo de sesiones pendientes con `accessToken: null` y cabecera `X-CSRF-Protection: 1`).
3. **Contratos tipados sin drift:** generación reproducible de tipos TypeScript desde Swagger/OpenAPI (`openapi-typescript`) sin edición manual ni acoplamiento circular.
4. **Seguridad visual y accesibilidad:** `AppShell` responsivo con distinción explícita de ámbito (`MSP`, `CLIENT`, `PLATFORM`), tokens semánticos dedicados (incluyendo `surface-internal-note` para evitar confusión entre notas internas MSP y comentarios visibles para clientes) y cumplimiento base WCAG 2.2 AA.

### Hallazgos verificados en el código real (`main`)

Durante el relevamiento previo sobre el código vigente en `backend/` y la configuración del repositorio se verificaron los siguientes hechos:

1. **CSRF y `CORS_ORIGIN` (`backend/src/common/guards/csrf.guard.ts` y `backend/src/app.setup.ts`):**
   - `parseCorsOrigins` en `app.setup.ts` aplica el fallback `['http://localhost:5173']` cuando `NODE_ENV !== 'production'` y `CORS_ORIGIN` está vacío.
   - Sin embargo, `CsrfGuard` lee directamente `process.env.CORS_ORIGIN` mediante `getAllowedOrigins()`: si `CORS_ORIGIN` no está definido, devuelve un `Set` vacío y rechaza con `403 Forbidden` (`{ statusCode: 403, message: 'Origen no permitido' }`) toda petición que incluya cabecera `Origin` o `Referer`.
   - `backend/.env.example` ya incluye `CORS_ORIGIN=http://localhost:5173,http://localhost:4173`.
2. **Endpoints protegidos por `CsrfGuard` (`backend/src/modules/auth/auth.controller.ts`):**
   - `POST /api/auth/refresh`, `POST /api/auth/organizations/select` y `POST /api/auth/logout` usan `@UseGuards(CsrfGuard, ...)` y exigen `X-CSRF-Protection: 1`.
   - `POST /api/auth/login`, `GET /api/auth/me` y `GET /api/auth/organizations` no usan `CsrfGuard`.
3. **Contrato real de `SessionResponseDto` y `OrganizationOptionDto` (`backend/src/modules/auth/dto/`):**
   - `SessionResponseDto` contiene `{ accessToken, expiresIn, tokenType, requiresOrganizationSelection, user, activeOrganization, organizations }`.
   - `OrganizationOptionDto` contiene `{ id, name, slug, type, mspId, role }`; **no incluye campo `status`**.
   - En `AuthController`, `POST /api/auth/refresh`, `GET /api/auth/me`, `GET /api/auth/organizations` y `POST /api/auth/organizations/select` usan `SessionCookieGuard` y limpian la cookie `nexo_rt` (`Path=/api/auth`) ante `UnauthorizedException`.
4. **Formatos de error HTTP reales:**
   - `app.setup.ts` registra `ValidationPipe` global (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`, `enableImplicitConversion: false`) sin filtro global de excepciones personalizado.
   - Los errores de validación retornan `{ statusCode: 400, message: string[], error: 'Bad Request' }`.
   - `JwtAuthGuard` retorna `UnauthorizedException('Token de acceso inválido o expirado.')`, que NestJS serializa como `{ statusCode: 401, message: 'Token de acceso inválido o expirado.', error: 'Unauthorized' }`.
   - `TenantContextGuard` y `AuthService` retornan `{ statusCode: 401, message: 'Sesión inválida o expirada' }` (y `login` retorna `'Credenciales inválidas'`).
   - `CsrfGuard` retorna `{ statusCode: 403, message: 'Origen no permitido' }`, `RolesGuard` retorna `{ statusCode: 403, message: 'Acceso denegado' }`, `AuthThrottlerGuard` retorna `429` (`'Demasiadas solicitudes'` con `Retry-After`) y `runWithTransactionRetry` retorna `{ statusCode: 503, message: 'Servicio no disponible' }`.
5. **Reglas reales de autorización por módulo en backend (`main`):**
   - `GET /api/dashboard`: `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER` (`PLATFORM_ADMIN` → `403`).
   - `/api/organizations`: `PLATFORM_ADMIN` (modo plataforma) y `MSP_ADMIN` **exclusivamente en sesión `MSP`** (`orgId === mspId`); `MSP_ADMIN` en sesión `CLIENT` recibe `403` (`OrganizationAccessGuard`).
   - `/api/users`: `MSP_ADMIN` **exclusivamente en sesión `MSP`** (`UserScopeService` exige `sessionOrg.type === OrganizationType.MSP`) y `CLIENT_ADMIN` en sesión `CLIENT`; `PLATFORM_ADMIN`, `MSP_ADMIN` en sesión `CLIENT`, `MSP_TECHNICIAN` y `CLIENT_USER` → `403` (`/api/users/me` está habilitado para todos los usuarios autenticados).
   - `/api/invitations`: `PLATFORM_ADMIN` (invitaciones `MSP_ADMIN` sobre `MSP`), `MSP_ADMIN` **exclusivamente en sesión `MSP`** y `CLIENT_ADMIN` en sesión `CLIENT` (`POST /api/invitations/preview` y `POST /api/invitations/accept` son `@Public()`).
   - `/api/assets`, `/api/tickets`, `/api/maintenance`: `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER` (`PLATFORM_ADMIN` → `403`), con capacidades diferenciadas de lectura/escritura/borrado por rol.
   - `/api/audit-logs`: `MSP_ADMIN` (sesión `MSP` o `CLIENT`) y `CLIENT_ADMIN` (sesión `CLIENT`); `PLATFORM_ADMIN`, `MSP_TECHNICIAN` y `CLIENT_USER` → `403`.
6. **Swagger / OpenAPI (`backend/src/app.setup.ts`):**
   - `SwaggerModule.setup('api/docs', app, document)` expone Swagger UI en `/api/docs` y el documento JSON en `/api/docs-json`.
7. **Entorno del repositorio:**
   - `.nvmrc` fija Node.js `22`.
   - `.gitignore` ya contempla `node_modules/`, `dist/`, `build/`, `coverage/`, `.vite/`, `.env`, `.env.*`, `!.env.example` y `*.tsbuildinfo`.

### Discrepancias verificadas y cuestiones abiertas

> [!WARNING]
> **Discrepancia verificada respecto a `organizationStatus === 'SUSPENDED'` en sesión activa vs contexto visualizado:**
> 1. En el código real de `main`, `OrganizationOptionDto` (usado en `SessionResponseDto.activeOrganization` y `SessionResponseDto.organizations`) **no posee propiedad `status`**. Además, `SessionService` y `TenantContextGuard` exigen `status === OrganizationStatus.ACTIVE` tanto en la organización activa como en su MSP padre; si una organización activa pasa a `SUSPENDED`, el backend revoca los refresh tokens del ámbito y rechaza los requests con `401 Sesión inválida o expirada`.
> 2. En el backend vigente, una organización `SUSPENDED` solo puede ser consultada en modo lectura por un operador `MSP_ADMIN` o `MSP_TECHNICIAN` con sesión activa en su `MSP` (`scope === 'MSP'`) al inspeccionar o filtrar una empresa `CLIENT` suspendida (por ejemplo vía `OrganizationResponseDto` en `/api/organizations`, o filtros `?organizationId` en `/api/assets`, `/api/tickets`, `/api/maintenance`, `/api/audit-logs` y `/api/dashboard`), donde las mutaciones responden `409 Conflict`.
> 3. **Impacto en SPEC 11 (sin modificar el backend):**
>    - `PermissionContext` separa explícitamente la **sesión activa** (`scope`, `role`, `platformRole`, `organizationType`, siempre sobre una organización `ACTIVE` cuando hay tenant) del contexto opcional de la **organización inspeccionada** (`targetOrganization: { id, type, status } | null`). Cuando un operador `MSP_ADMIN` o `MSP_TECHNICIAN` inspecciona o filtra una `CLIENT` suspendida desde su sesión `MSP` (proveniente de `OrganizationResponseDto`), `targetOrganization.status === 'SUSPENDED'` bloquea las mutaciones operativas habituales sin contaminar el estado de la `MSP` activa y manteniendo habilitadas las excepciones válidas del backend (SPEC 04: `reactivate` y `delete` para el rol autorizado), además de alimentar el slot de banner contextual del `AppShell`.
>    - **Cuestión pendiente para SPECs 12–19:** confirmar si el banner `SUSPENDED` del `AppShell` se mostrará únicamente al inspeccionar/filtrar una `CLIENT` suspendida desde sesión `MSP` (comportamiento actual del backend) o si en alguna SPEC futura se evaluará cambiar el contrato de sesión del backend (fuera de alcance de SPEC 11).

## Alcance

**Incluido:**

- Creación del proyecto independiente `frontend/` (sin npm workspaces) con React 19, TypeScript estricto (`strict: true`, `noUncheckedIndexedAccess: true`), Vite (proxy `/api` → `http://localhost:3000`, alias `@/*` → `src/*`), ESLint (con `@typescript-eslint/no-explicit-any: 'error'`), Prettier (`format` / `format:check` + `eslint-config-prettier`) y Vitest (`jsdom`, `@testing-library/react`, `@testing-library/jest-dom`).
- Archivo `frontend/.env.example` con `VITE_API_BASE_URL=/api` y `VITE_OPENAPI_URL=http://localhost:3000/api/docs-json`.
- Sistema visual base con Tailwind CSS v4 (`@tailwindcss/vite`), `src/styles/globals.css`, política **Light Mode** operativo de alto contraste con variables CSS preparadas para un eventual Dark Mode futuro, tipografía dual (`sans` + `mono` con `tabular-nums`), tokens semánticos (`status-active`/`success`, `status-warning`, `status-danger`, `status-neutral`, `surface-internal-note`), utilidades `clsx` + `tailwind-merge` (`src/lib/utils.ts`), `lucide-react`, `sonner` y primitivos iniciales de `shadcn/ui` (`button`, `badge`, `card`, `dropdown-menu`, `separator`, `sheet`, `skeleton`, `sonner`, `tooltip`).
- Generación reproducible de tipos OpenAPI en `src/api/generated/openapi.ts` mediante `openapi-typescript` y script cross-platform `npm run api:types` (`scripts/generate-openapi-types.mjs`), commiteado en el repositorio con regla estricta de no edición manual.
- Capa HTTP en `src/api/`:
  - Normalizador de errores (`error-normalizer.ts`) con tipo `ApiError` (`status: number | null`, `message`, `messages`, `isNetworkError`, `isTimeout`, `isAborted`).
  - Dos instancias Axios desacopladas (`authClient` en `auth-client.ts` y `apiClient` en `client.ts`) con `withCredentials: true`, inyección selectiva de `X-CSRF-Protection: 1` en `authClient` exclusivamente para `refresh`, `organizations/select` y `logout`, e inyección de Bearer token desde `useAuthStore.getState()` en `apiClient`.
  - Gestor de refresh *single-flight* (`refresh-manager.ts`) con promesa compartida dentro de la pestaña, límite `_retry` de 1 reintento, manejo especial de `requiresOrganizationSelection: true` con `accessToken: null`, distinción estricta de errores (`401` de `refresh` vs `403`/`429`/`503`/`5xx`/red) y registro desacoplado de callbacks para mantener un grafo de dependencias acíclico.
- Stores Zustand (`src/stores/`):
  - `auth.store.ts` exclusivamente en memoria para estado de sesión, access token y contador monotónico `sessionEpoch` (`isCurrentSessionEpoch`).
  - `ui.store.ts` para estado visual efímero del layout (ej. estado colapsado del sidebar desktop y drawer mobile).
- Configuración de TanStack Query (`src/lib/query-client.ts` y `src/lib/query-keys.ts`):
  - `scopeKey` multi-tenant compuesto por identidad y ámbito (`userId:effectiveRole:tenantScope` o `'anonymous'`) en todas las query keys dependientes de organización o ámbito.
  - Propagación obligatoria de `AbortSignal` hacia Axios (`{ signal }`).
  - Helper `resetTenantSessionCache` resiliente con `try / finally` y secuencia obligatoria (`bloquear transición` → `await queryClient.cancelQueries()` → `actualizar contexto y sessionEpoch` → `queryClient.clear()` + liberar bloqueo).
  - Política de reintentos diferenciada (`0` reintentos en `4xx`; máximo `1` reintento en red o `5xx`).
- Motor RBAC tipado por recurso y acción (`can(ctx, resource, action)` en `src/permissions/permissions.ts`) y definición de navegación (`src/permissions/navigation.ts`) separando sesión activa de `targetOrganization` para los cinco roles, ámbitos `PLATFORM` / `MSP` / `CLIENT` y estado `targetOrganization.status === 'SUSPENDED'` (incluidas excepciones `reactivate` y `delete` de SPEC 04).
- `AppShell` responsivo con accesibilidad WCAG 2.2 AA (`src/components/layout/`, `src/components/shared/`, `src/app/`):
  - Sidebar desktop expandido (`240px–256px`) y colapsable (`64px` con `Tooltip` obligatorio por ícono), `Sheet` mobile.
  - Topbar sticky (`56px`) con slots para contexto de organización / Org Switcher (distinguiendo `MSP`, `CLIENT` y `PLATFORM`) y menú de usuario.
  - Slot opcional de banner contextual superior (para alertas de organización `SUSPENDED` o transición de contexto).
  - Área `<main>` fluida con `<Outlet />`, `ErrorBoundary`, páginas `403` y `404`, y rutas placeholder navegables bajo `react-router` v7 (modo SPA) conectadas en `app/providers/` y `app/router/` (scaffolding puramente visual de navegación, sin guards funcionales de seguridad ni protección real de rutas).
- Pruebas unitarias y de integración frontend (Vitest + Testing Library) para `error-normalizer`, `auth.store`, `refresh-manager`, `query-keys`/`resetTenantSessionCache`, `permissions`/`navigation` y `AppShell`.

**Fuera del alcance (specs futuras):**

- Cualquier modificación en `backend/` (código, migraciones, guards, DTOs, `.env` productivos).
- Pantallas funcionales de autenticación, bootstrap de sesión al montar la app, guards funcionales de rutas, Login, selección de organización activa, aceptación de invitaciones públicas, Org Switcher interactivo y flujo funcional de logout (SPEC 12).
- Coordinación de refresh rotativo entre múltiples pestañas abiertas (evaluación de Web Locks API y/o `BroadcastChannel` con pruebas de concurrencia), adelantada a **SPEC 12**.
- `react-hook-form` y `zod` (diferidos expresamente a SPEC 12 cuando ingresen los primeros formularios).
- Acciones granulares de cada módulo operativo en `permissions.ts` (SPECs 14–19).
- Dashboard operativo con KPIs reales y módulos funcionales de Organizaciones, Usuarios/Invitaciones, Inventario IT, Tickets, Mantenimiento Preventivo y Auditoría (SPECs 13–19).
- Implementación de Dark Mode activo en UI (en SPEC 11 solo se preparan las variables CSS sobre base Light Mode).
- Carpetas vacías dentro de `src/features/` para módulos de SPECs 12–19.

## Decisiones heredadas que no se reabren

- `frontend/` es un proyecto Node independiente de `backend/` (sin npm workspaces).
- El backend es la única autoridad de autenticación, autorización y derivación de tenant (`(orgId, mspId, role)`). Los permisos en frontend gobiernan exclusivamente visibilidad y UX.
- No se persisten access tokens ni refresh tokens en `localStorage`, `sessionStorage` ni cookies legibles por JS (`nexo_rt` es `HttpOnly`, `SameSite=Lax`, `Path=/api/auth`, 7 días).
- No se almacenan entidades de dominio del backend en Zustand (solo estado de sesión en memoria y estado visual efímero).
- Todo identificador de código (archivos, símbolos, tipos, funciones, rutas internas) se escribe en inglés; todos los textos visibles al usuario y mensajes de UI/error normalizados se mantienen en español.
- Prohibido `any` en TypeScript; `strict: true` y `noUncheckedIndexedAccess: true` obligatorios.
- Prohibido editar manualmente `src/api/generated/openapi.ts` o generar un cliente HTTP autogenerado paralelo.

## Dependencias y prerrequisitos

### 1. Stack de `frontend/package.json`

Proyecto Node independiente con `"type": "module"` y Node.js `>=22` (coherente con `.nvmrc`).

| Categoría | Paquetes | Rol en SPEC 11 |
| --- | --- | --- |
| Core UI y routing | `react` (`^19`), `react-dom` (`^19`), `react-router` (`^7`) | Runtime React 19 y router SPA (`BrowserRouter` / `createBrowserRouter`) |
| Red y servidor | `axios`, `@tanstack/react-query` | Clientes HTTP y gestión de caché/estado remoto |
| Estado cliente | `zustand` | Estado de sesión en memoria (`auth.store.ts`) y UI efímera (`ui.store.ts`) |
| Estilos e íconos | `tailwindcss` (`^4`), `@tailwindcss/vite`, `lucide-react`, `clsx`, `tailwind-merge`, `class-variance-authority` (si la usa `shadcn/ui`), `sonner` | Sistema visual Tailwind v4, primitivos `shadcn/ui` y toasts |
| OpenAPI *(dev)* | `openapi-typescript` | Generación de `src/api/generated/openapi.ts` desde `/api/docs-json` |
| Tooling y calidad *(dev)* | `vite`, `@vitejs/plugin-react`, `typescript`, `@types/react`, `@types/react-dom`, `@types/node`, `eslint`, `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`, `eslint-config-prettier`, `prettier`, `globals` | Build, dev server, typecheck, formato consistente y linting estricto (`no-explicit-any`) |
| Testing *(dev)* | `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event` | Pruebas unitarias y de componentes sin navegador completo |
| Devtools *(dev)* | `@tanstack/react-query-devtools` | Inspección de queries exclusivamente en desarrollo (`import.meta.env.DEV`) |

> **Dependencias diferidas explícitamente:** `react-hook-form` y `zod` forman parte del stack global del proyecto (`AGENTS.md`), pero **no se instalan en SPEC 11**; se incorporarán en SPEC 12 al implementar los primeros formularios (`login`, selección/aceptación de invitación, perfil).

### 2. Variables de entorno y proxy de desarrollo

`frontend/.env.example`:

```env
VITE_API_BASE_URL=/api
VITE_OPENAPI_URL=http://localhost:3000/api/docs-json
```

Configuración obligatoria en `frontend/vite.config.ts`:

- Alias `@` → `path.resolve(__dirname, 'src')` (reflejado también en `tsconfig.app.json` / `tsconfig.json` con `"paths": { "@/*": ["./src/*"] }`).
- Proxy de desarrollo:

```ts
server: {
  port: 5173,
  proxy: {
    '/api': {
      target: 'http://localhost:3000',
      changeOrigin: false,
    },
  },
}
```

> **Nota sobre `changeOrigin` y rutas:** las peticiones del navegador salen hacia `/api/...` en el origen `http://localhost:5173`. Al no reescribir el prefijo `/api`, llegan al backend como `/api/...` (coincidiendo con `app.setGlobalPrefix('api')` y el `Path=/api/auth` de la cookie `nexo_rt`). Como `VITE_API_BASE_URL=/api` ya incluye el prefijo `/api`, las llamadas con `authClient` y `apiClient` deben usar rutas relativas sin repetir `/api` (ej. `/auth/refresh`, `/dashboard`, `/assets`).

### 3. Prerrequisito obligatorio en `backend/.env`

Para ejecutar el frontend contra el backend local (`vite dev` en `5173` o `vite preview` en `4173`), `backend/.env` **debe definir explícitamente**:

```env
CORS_ORIGIN=http://localhost:5173,http://localhost:4173
```

Motivo verificado en `backend/src/common/guards/csrf.guard.ts`: `CsrfGuard` lee directamente `process.env.CORS_ORIGIN` sin fallback de desarrollo. Si falta esa variable en `backend/.env`, `POST /api/auth/refresh`, `POST /api/auth/organizations/select` y `POST /api/auth/logout` devolverán `403 "Origen no permitido"` aun cuando el middleware CORS de Express permita `http://localhost:5173`.

## Decisiones arquitectónicas y estructura de carpetas

### 1. Estructura de archivos de `frontend/`

```text
frontend/
├── .env.example
├── .prettierrc.json                     # O alineado con reglas de formato del repositorio
├── index.html
├── package.json
├── tsconfig.json
├── tsconfig.app.json
├── tsconfig.node.json
├── vite.config.ts
├── vitest.config.ts
├── eslint.config.js
├── components.json
├── scripts/
│   └── generate-openapi-types.mjs       # Runner cross-platform para api:types leyendo VITE_OPENAPI_URL / .env
└── src/
    ├── app/
    │   ├── providers/
    │   │   ├── app-providers.tsx        # QueryClientProvider, Toaster, Devtools (solo DEV) y cableado de handlers
    │   │   └── session-bridge.tsx       # Registra handlers de refresh-manager contra queryClient, authStore y router
    │   ├── router/
    │   │   ├── app-router.tsx           # Definición de rutas SPA (AppShell, placeholders, 403, 404)
    │   │   └── route-paths.ts           # Constantes de rutas tipadas
    │   └── layouts/
    │       └── app-shell-layout.tsx     # Wrapper de ruta que conecta AppShell con auth/ui stores y navegación
    ├── api/
    │   ├── client.ts                    # apiClient (operativo: Bearer token + interceptor 401 -> refresh-manager)
    │   ├── auth-client.ts               # authClient (/auth/*: withCredentials + X-CSRF-Protection selectivo, sin refresh)
    │   ├── refresh-manager.ts           # Single-flight refresh + callbacks desacoplados
    │   ├── error-normalizer.ts          # ApiError + normalizeApiError()
    │   └── generated/
    │       ├── openapi.ts               # Generado exclusivamente por openapi-typescript (no editar a mano)
    │       └── index.ts                 # Re-exports semánticos de tipos/schemas OpenAPI para el dominio frontend
    ├── components/
    │   ├── ui/                          # Primitivos shadcn/ui (button, badge, card, dropdown-menu, separator, sheet, skeleton, sonner, tooltip)
    │   ├── layout/
    │   │   ├── app-shell.tsx            # Geometría principal: Skip link, Sidebar, Topbar, Banner slot, <main>
    │   │   ├── app-sidebar.tsx          # Sidebar desktop colapsable + mobile Sheet + Tooltip en modo colapsado
    │   │   ├── app-topbar.tsx           # Topbar sticky 56px con slots de contexto org y menú de usuario
    │   │   ├── context-banner.tsx       # Slot de banner contextual superior (SUSPENDED / transición)
    │   │   └── scope-badge.tsx          # Indicador visual diferenciador MSP / CLIENT / PLATFORM
    │   └── shared/
    │       ├── error-boundary.tsx       # ErrorBoundary de React con recuperación limpia en español
    │       ├── forbidden-page.tsx       # Página 403 consistente con el sistema visual
    │       └── not-found-page.tsx       # Página 404 consistente con el sistema visual
    ├── permissions/
    │   ├── permissions.ts               # PermissionContext, PermissionAction/Resource y evaluadores puros
    │   └── navigation.ts                # Definición declarativa de ítems de navegación filtrados por PermissionContext
    ├── stores/
    │   ├── auth.store.ts                # Estado de sesión en memoria (sin persistencia)
    │   └── ui.store.ts                  # Estado visual efímero (sidebarCollapsed, mobileNavOpen, banner/transición)
    ├── lib/
    │   ├── query-client.ts              # Instancia QueryClient + política de reintentos + resetTenantSessionCache
    │   ├── query-keys.ts                # Fábrica centralizada de query keys con scopeKey multi-tenant
    │   └── utils.ts                     # cn() con clsx + tailwind-merge y helpers puros de formato/display
    ├── styles/
    │   └── globals.css                  # @import "tailwindcss", @theme tokens NexoIT, tipografía, focus-visible
    ├── features/
    │   └── placeholder/
    │       └── placeholder-page.tsx     # Vista placeholder informativa para rutas navegables previas a SPECs 12–19
    ├── test/
    │   └── setup.ts                     # Setup Vitest (@testing-library/jest-dom, mocks de matchMedia si aplica)
    └── main.tsx                         # Entrypoint React 19
```

> **Regla estructural:** no crear carpetas vacías en `src/features/` para módulos futuros (`auth`, `dashboard`, `organizations`, `users`, `inventory`, `tickets`, `maintenance`, `audit`). Cada módulo creará su carpeta en su respectiva SPEC.

### 2. Grafo de dependencias acíclico

Para impedir ciclos de importación entre infraestructura HTTP, caché, estado y router, se exige el siguiente grafo dirigido acíclico (DAG):

```text
api/generated/* + stores/auth.store.ts + api/error-normalizer.ts
        ▲                   ▲                     ▲
        │                   │                     │
  api/auth-client.ts   api/refresh-manager.ts ◄───┘
        ▲                   ▲
        │                   │
        └─────────┬─────────┘
                  │
            api/client.ts       lib/query-keys.ts ──► stores/auth.store.ts
                  ▲                   ▲
                  │                   │
            lib/query-client.ts ◄─────┘
                  ▲
                  │
       app/providers/* (conecta callbacks de refresh-manager con queryClient, authStore y router)
                  ▲
                  │
       app/router/* ──► app/layouts/* ──► components/layout/* + permissions/* + stores/*
```

Invariantes del DAG:

- `src/api/*` **nunca** importa `src/lib/query-client.ts`, `src/lib/query-keys.ts`, `src/app/*`, `src/components/*` ni `react-router`.
- `src/stores/auth.store.ts` **nunca** importa `src/api/*` ni `src/lib/query-client.ts`.
- `src/permissions/*` depende únicamente de tipos de dominio (re-exportados desde `src/api/generated` o tipos propios de permisos) y no importa React ni Axios.
- `src/app/providers/` es la única capa de ensamblaje que registra los callbacks de `refresh-manager.ts` y coordina `resetTenantSessionCache` + navegación.

## Contratos técnicos y modelo de datos del cliente

### 1. OpenAPI y tipos de dominio (`src/api/generated/` y `scripts/generate-openapi-types.mjs`)

- Dado que `npm run` no carga automáticamente archivos `.env` de Vite y las sintaxis de variables difieren entre Windows PowerShell y shells POSIX/Linux, el script `"api:types"` en `frontend/package.json` ejecuta un runner Node cross-platform:
  - `"api:types": "node --env-file-if-exists=.env scripts/generate-openapi-types.mjs"`
  - `scripts/generate-openapi-types.mjs` lee `process.env.VITE_OPENAPI_URL` (con fallback automático a `'http://localhost:3000/api/docs-json'`) e invoca `openapi-typescript` generando exactamente `src/api/generated/openapi.ts`.
- El archivo generado se versiona en Git para que `tsc --noEmit`, `vitest` y `vite build` funcionen offline y en CI sin requerir el backend levantado.
- Queda prohibido editar manualmente `src/api/generated/openapi.ts` y prohibido generar un cliente HTTP automático (se utilizan `authClient` y `apiClient` sobre Axios).
- `src/api/generated/index.ts` exporta alias tipados legibles a partir de `components['schemas']` (por ejemplo: `SessionResponse`, `OrganizationOption`, `UserSummary`, `OrganizationResponse`, `DashboardResponse`, `Role`, `OrganizationType`, `OrganizationStatus`). Mientras no exista el archivo generado durante los primeros pasos del scaffolding, Bloque 3 genera `openapi.ts` contra el backend local o define la verificación reproducible antes de Bloque 4.

### 2. Clientes Axios y política CSRF

#### `authClient` (`src/api/auth-client.ts`)

- `baseURL`: `import.meta.env.VITE_API_BASE_URL ?? '/api'`
- `withCredentials: true`
- `timeout`: `15_000` ms
- **Sin interceptor de refresh automático.**
- **Interceptor de request CSRF:** adjunta la cabecera `X-CSRF-Protection: 1` **exclusivamente** cuando la petición corresponde a uno de los tres endpoints protegidos por `CsrfGuard` (normalizando URL relativa sin query string ni slashes finales):
  - `POST /auth/refresh`
  - `POST /auth/organizations/select`
  - `POST /auth/logout`
- No adjunta `Authorization: Bearer ...` (el backend autentica `/api/auth/*` exclusivamente mediante cookie `nexo_rt`).
- **Interceptor de response:** convierte cualquier error en `ApiError` mediante `normalizeApiError(error)` antes de rechazar la promesa.

#### `apiClient` (`src/api/client.ts`)

- `baseURL`: `import.meta.env.VITE_API_BASE_URL ?? '/api'`
- `withCredentials: true`
- `timeout`: `15_000` ms
- **Interceptor de request:** lee `useAuthStore.getState().accessToken`. Si es un string no vacío, asigna `config.headers.Authorization = \`Bearer \${token}\``. Si `accessToken` es `null`, no envía cabecera `Authorization` (nunca envía `"Bearer null"`).
- **Interceptor de response:**
  1. Si la petición es exitosa, retorna la respuesta.
  2. Si hay error y `normalizeApiError(error)` indica cancelación (`isAborted === true`), rechaza inmediatamente con el `ApiError` sin disparar refresh.
  3. Si `error.response?.status === 401`, la petición no tiene `config._retry === true` y la URL no corresponde a `/auth/*`:
     - Marca `config._retry = true`.
     - Llama a `refreshSession()` en `refresh-manager.ts`.
     - Si `refreshSession()` retorna un `accessToken` válido (string no vacío): actualiza el header `Authorization` de la petición original y la reintenta **una única vez** con `apiClient(config)`.
     - Si `refreshSession()` resuelve en estado pendiente (`requiresOrganizationSelection: true` y `accessToken: null`): **no reintenta la petición original**; rechaza la petición con un `ApiError` normalizado (la transición a selección de organización ya fue notificada por el callback registrado).
     - Si `refreshSession()` rechaza: propaga el `ApiError` recibido.
  4. En cualquier otro caso (incluidos reintentos fallidos que vuelvan a devolver `401`, `403`, `404`, `409`, `422`, `429`, `5xx` o error de red), rechaza con `normalizeApiError(error)`.

### 3. Normalización de errores HTTP (`src/api/error-normalizer.ts`)

```ts
export interface ApiError {
  status: number | null; // null cuando no hay respuesta HTTP (red, timeout, abort)
  message: string;
  messages: string[];
  isNetworkError: boolean;
  isTimeout: boolean;
  isAborted: boolean;
}
```

Reglas de `normalizeApiError(error: unknown): ApiError`:

1. **Idempotencia:** si `error` ya cumple la forma de `ApiError` (por ejemplo al re-propagarse desde `authClient` hacia `refresh-manager`), retornarlo sin pérdida de datos.
2. **Cancelación (`AbortController` / Axios `CanceledError`):** `axios.isCancel(error)` o `error.code === 'ERR_CANCELED'` o `error.name === 'CanceledError'` / `'AbortError'` → `status: null`, `isAborted: true`, `isTimeout: false`, `isNetworkError: false`, `message: 'Solicitud cancelada'`, `messages: []`.
3. **Timeout de Axios:** `error.code === 'ECONNABORTED'` o `error.code === 'ETIMEDOUT'` (sin `error.response`) → `status: null`, `isTimeout: true`, `isNetworkError: true`, `isAborted: false`, `message: 'La solicitud excedió el tiempo de espera'`, `messages: [...]`.
4. **Error de red sin respuesta HTTP:** `axios.isAxiosError(error)` sin `error.response` (y no cancelado ni timeout) → `status: null`, `isNetworkError: true`, `isTimeout: false`, `isAborted: false`, `message: 'No se pudo conectar con el servidor'`, `messages: [...]`.
5. **Respuesta HTTP con cuerpo NestJS:**
   - Extraer `status = error.response.status`.
   - Si `data.message` es `string[]` (formato `ValidationPipe`: `{ statusCode, message: string[], error }`):
     - Filtrar strings no vacíos tras `trim()`; `messages` conserva el arreglo saneado y `message` toma el primer elemento (o mensaje de respaldo por status HTTP si está vacío).
   - Si `data.message` es `string` (formato habitual NestJS: `{ statusCode, message }`):
     - `message = data.message`, `messages = [data.message]`.
   - Si no hay `data.message` interpretable (p. ej. proxy `502`/`504` con HTML o texto plano): usar fallback en español por código HTTP (`401`: `'Sesión inválida o expirada'`, `403`: `'Acceso denegado'`, `404`: `'Recurso no encontrado'`, `429`: `'Demasiadas solicitudes'`, `5xx`: `'Error interno del servidor'`, genérico: `'Ocurrió un error inesperado'`), sin exponer stack traces ni detalles internos.
6. **Error desconocido no Axios:** `status: null`, `isNetworkError: false`, `isTimeout: false`, `isAborted: false`, `message: 'Ocurrió un error inesperado'`, `messages: []`.

### 4. Refresh Manager (`src/api/refresh-manager.ts`)

Contrato real de `POST /api/auth/refresh` (verificado en `AuthService.refresh`):

- Envía cookie `nexo_rt` (`withCredentials: true`) + `X-CSRF-Protection: 1` sin body.
- Respuesta `200 OK` (`SessionResponseDto`):
  - Sesión activa o `PLATFORM_ADMIN`: `accessToken` string JWT, `tokenType: 'Bearer'`, `requiresOrganizationSelection: false` (`activeOrganization: null` cuando `platformRole === 'PLATFORM_ADMIN'`).
  - Sesión pendiente: `accessToken: null`, `expiresIn: null`, `tokenType: null`, `requiresOrganizationSelection: true`, `activeOrganization: null`, `organizations: OrganizationOptionDto[]` (longitud >= 1).
- Errores posibles de `POST /api/auth/refresh`:

| HTTP | Mensaje backend | Tratamiento en `refresh-manager.ts` |
| --- | --- | --- |
| `401` | `Sesión inválida o expirada` | Limpia estado en `auth.store` y dispara `sessionInvalidatedHandler`. |
| `403` | `Origen no permitido` | Propaga `ApiError`; **conserva** sesión local sin disparar invalidación. |
| `429` | `Demasiadas solicitudes` | Propaga `ApiError`; **conserva** sesión local sin disparar invalidación. |
| `503` | `Servicio no disponible` | Propaga `ApiError`; **conserva** sesión local sin disparar invalidación. |
| Otros `5xx` / red / timeout | Varios | Propaga `ApiError`; **conserva** sesión local sin disparar invalidación. |

Mecanismo y callbacks desacoplados:

```ts
export type SessionInvalidatedHandler = (reason: ApiError) => void | Promise<void>;
export type OrganizationSelectionRequiredHandler = (
  session: SessionResponse,
) => void | Promise<void>;

export function registerSessionInvalidatedHandler(
  handler: SessionInvalidatedHandler,
): () => void;

export function registerOrganizationSelectionRequiredHandler(
  handler: OrganizationSelectionRequiredHandler,
): () => void;

export function refreshSession(): Promise<SessionResponse>;
```

Reglas de comportamiento de `refreshSession()`:

1. **Single-flight:** mantiene una variable de módulo `inFlightRefresh: Promise<SessionResponse> | null = null`. Si llega una nueva llamada mientras `inFlightRefresh !== null`, devuelve la misma promesa compartida sin emitir un segundo `POST /auth/refresh` (vital porque el backend no tiene ventana de gracia y un segundo refresh simultáneo con el mismo token dispara `auth.refresh_reused` y revoca la familia completa).
2. **Actualización de sesión en `200 OK`:**
   - Actualiza `useAuthStore.getState().setSession(session)` antes de resolver.
   - Si `session.requiresOrganizationSelection === true` o `session.accessToken === null`: invoca el `organizationSelectionRequiredHandler` registrado (si existe) para redirigir a selección de organización y cancelar queries operativas previas, y resuelve con `session` para que `apiClient` **no** reintente la petición con `Bearer null`.
3. **Manejo estricto de errores:**
   - Normaliza el error a `ApiError`.
   - **Únicamente** cuando `apiError.status === 401`, invoca `useAuthStore.getState().clearSession()` y el `sessionInvalidatedHandler` registrado.
   - Para `403`, `429`, `503`, otros `5xx`, errores de red o timeout, **no** limpia `auth.store` ni ejecuta `sessionInvalidatedHandler`; rechaza con `apiError`.
4. **Limpieza en `finally`:** restablece `inFlightRefresh = null` tanto en éxito como en error para permitir futuros refreshes legítimos.
5. **Limitación aceptada en SPEC 11 (adelantada a SPEC 12):** el single-flight cubre concurrencia dentro de la misma pestaña. La coordinación de refresh rotativo entre múltiples pestañas abiertas simultáneamente (evaluando Web Locks API y/o `BroadcastChannel` con pruebas de concurrencia) queda fuera de SPEC 11 y pasa a ser requisito obligatorio a resolver en **SPEC 12** (antes o junto con el bootstrap de sesión).

### 5. Stores Zustand (`src/stores/`)

#### `auth.store.ts`

```ts
export type AuthStatus =
  | 'unknown'
  | 'unauthenticated'
  | 'pending_organization'
  | 'authenticated';

export interface AuthState {
  status: AuthStatus;
  sessionEpoch: number;
  accessToken: string | null;
  expiresIn: number | null;
  user: UserSummary | null;
  activeOrganization: OrganizationOption | null;
  organizations: OrganizationOption[];
  isTransitioningContext: boolean;
  setSession: (session: SessionResponse) => void;
  setBootstrappedUnauthenticated: () => void;
  setTransitioningContext: (value: boolean) => void;
  bumpSessionEpoch: () => number;
  clearSession: () => void;
}

export function isCurrentSessionEpoch(epoch: number): boolean {
  return useAuthStore.getState().sessionEpoch === epoch;
}
```

Invariantes de `auth.store.ts`:

- Estado inicial: `status: 'unknown'`, `sessionEpoch: 0`, `accessToken: null`, `expiresIn: null`, `user: null`, `activeOrganization: null`, `organizations: []`, `isTransitioningContext: false`.
- `sessionEpoch`: contador monotónico que se incrementa (`state.sessionEpoch + 1`) en cada transición de contexto o sesión (`setSession` cuando cambia el usuario/ámbito o se actualiza sesión tras selección/login, `setBootstrappedUnauthenticated`, `clearSession` y explícitamente mediante `bumpSessionEpoch()`). El helper `isCurrentSessionEpoch(epoch)` permite verificar de forma O(1) si la sesión activa sigue siendo la misma que inició una operación asíncrona.
- `setSession(session)`:
  - Si `session.requiresOrganizationSelection` es `true` o `session.accessToken === null`: `status = 'pending_organization'`, `accessToken = null`, `activeOrganization = null`.
  - En caso contrario (`session.accessToken !== null` y `requiresOrganizationSelection === false`): `status = 'authenticated'`.
  - Actualiza `user`, `activeOrganization`, `organizations`, `expiresIn` e incrementa `sessionEpoch` (cuando cambia la identidad, organización activa o estado de sesión).
- **Prohibido** persistir en `localStorage`, `sessionStorage` o `zustand/middleware` (`persist`).
- **Prohibido** almacenar colecciones o entidades de inventario, tickets, mantenimiento, auditoría o usuarios administrados.

#### `ui.store.ts`

```ts
export interface ContextBannerState {
  variant: 'warning' | 'danger' | 'info';
  title: string;
  description?: string;
}

export interface UiState {
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;
  contextBanner: ContextBannerState | null;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
  setMobileNavOpen: (open: boolean) => void;
  setContextBanner: (banner: ContextBannerState | null) => void;
}
```

- Estado puramente visual y efímero de navegación/layout.

### 6. TanStack Query y aislamiento multi-tenant (`src/lib/`)

#### `query-keys.ts`

Derivación canónica de `scopeKey` compuesto (identidad + rol efectivo + ámbito):

```ts
export function deriveScopeKey(
  state: Pick<AuthState, 'activeOrganization' | 'user'>,
): string {
  if (!state.user) {
    return 'anonymous';
  }

  const effectiveRole =
    state.activeOrganization?.role ?? state.user.platformRole ?? 'none';
  const tenantScope =
    state.activeOrganization?.id ??
    (state.user.platformRole ? 'platform' : 'anonymous');

  return `${state.user.id}:${effectiveRole}:${tenantScope}`;
}
```

- Al incorporar `user.id`, rol efectivo (`role ?? platformRole ?? 'none'`) y ámbito (`activeOrganization?.id ?? (user?.platformRole ? 'platform' : 'anonymous')`), se evita la reutilización accidental de caché entre distintos usuarios o roles dentro de la misma organización.
- Esta clave compuesta **complementa (no reemplaza)** la limpieza completa de caché (`resetTenantSessionCache`) en cada cambio de sesión u organización.
- Toda query key de recursos dependientes de organización o ámbito **debe** incluir `scopeKey` como segmento estructurado (por ejemplo `queryKeys.dashboard.summary(scopeKey, orgFilterId)` o `['dashboard', scopeKey, ...]`), garantizando particionamiento físico de caché por identidad, rol y tenant.
- Los hooks/query functions futuros recibirán `{ signal }` del `QueryFunctionContext` de TanStack Query y lo propagarán obligatoriamente a `apiClient` (`apiClient.get(url, { params, signal })`), permitiendo cancelación real a nivel de red.

#### `query-client.ts`, `resetTenantSessionCache` y regla contractual para mutaciones

Política de `QueryClient`:

- `queries.retry`: función determinista basada en `normalizeApiError(error)`:
  - Si `isAborted`: `false` (0 reintentos).
  - Si `status !== null && status >= 400 && status < 500` (`400`, `401`, `403`, `404`, `409`, `422`, `429`): `false` (0 reintentos).
  - Si `isNetworkError || (status !== null && status >= 500)`: máximo `1` reintento (`failureCount < 1`).
- `mutations.retry`: `0` (nunca reintentar mutaciones automáticamente).
- `refetchOnWindowFocus`: `false` (comportamiento predecible en panel MSP operativo; ajustable por query puntual si hiciera falta).

Secuencia obligatoria y resiliente de `resetTenantSessionCache` (para cambio de organización activa, transición a selección pendiente o logout):

```ts
export async function resetTenantSessionCache(options: {
  queryClient: QueryClient;
  applySessionTransition: () => void | Promise<void>;
}): Promise<void>
```

Ejecución estricta con manejo `try / finally`:

1. **Bloquear transición e incrementar `sessionEpoch`:** fijar `isTransitioningContext = true` e incrementar `bumpSessionEpoch()` en `auth.store` para invalidar de inmediato cualquier efecto posterior de mutaciones previas en vuelo e impedir que nuevos observadores disparen queries contra el contexto saliente.
2. **Cancelar peticiones en vuelo (dentro de `try`):** `await queryClient.cancelQueries()` para abortar mediante `AbortSignal` todas las peticiones Axios activas del tenant anterior antes de que sus respuestas puedan resolverse.
3. **Actualizar contexto de sesión (dentro de `try`):** ejecutar `await applySessionTransition()` (ej. `setSession(newSession)` o `clearSession()`, que a su vez mantiene actualizado `sessionEpoch`).
4. **Limpieza garantizada y recuperación segura (dentro de `finally`):**
   - Ejecutar `queryClient.clear()` siempre en `finally`, incluso si `cancelQueries()` o `applySessionTransition()` lanzan error, evitando que sobrevivan datos cacheados del tenant previo.
   - Restablecer `isTransitioningContext = false` siempre en `finally` para garantizar que el store nunca quede bloqueado en un estado inconsistente si ocurre una excepción durante la transición; si ocurrió un error en `try`, se propaga tras completar el saneamiento en `finally`.

> **Regla contractual para mutaciones (SPECs 12–19):** toda mutación ejecutada con TanStack Query debe capturar el `sessionEpoch` al iniciarse (junto con el contexto de organización cuando aplique) y verificar `isCurrentSessionEpoch(capturedEpoch)` antes de ejecutar efectos posteriores (`invalidateQueries`, `setQueryData`, toasts o redirecciones). Si la sesión o el tenant cambiaron mientras la mutación estaba en vuelo, sus efectos posteriores se descartan silenciosamente, evitando contaminar la caché o la UI del nuevo contexto. En SPEC 11 no se construye ningún wrapper complejo de mutaciones: se proveen `sessionEpoch` y `isCurrentSessionEpoch`.

> **Por qué `queryClient.clear()` por sí solo es insuficiente:** si una request del tenant A sigue en vuelo cuando se llama solo a `queryClient.clear()`, al llegar su respuesta milisegundos después puede resolver promesas en componentes aún montados o escribir datos del tenant A bajo observadores residuales, produciendo flashes visuales de otro tenant o race conditions. `cancelQueries()` + bloqueo transitorio + `sessionEpoch` garantiza el aborto de red previo al cambio de contexto y bloquea efectos tardíos.

### 7. RBAC y Navegación (`src/permissions/`)

#### `PermissionContext` y motor tipado `can(ctx, resource, action)` (`src/permissions/permissions.ts`)

```ts
export type TenantScope = 'PLATFORM' | 'MSP' | 'CLIENT' | 'NONE';

export type PermissionResource =
  | 'dashboard'
  | 'organizations'
  | 'users'
  | 'invitations'
  | 'assets'
  | 'tickets'
  | 'maintenance'
  | 'audit'
  | 'profile';

export type OrganizationAction = 'read' | 'mutate' | 'reactivate' | 'delete';
export type RouteAccessAction = 'read';
export type PermissionAction = OrganizationAction | RouteAccessAction;

export interface PermissionContext {
  // Contexto de sesión activa (siempre ACTIVE en sesión válida)
  scope: TenantScope;
  role: Role | null;
  platformRole: Role | null;
  organizationType: OrganizationType | null;

  // Contexto del recurso/organización inspeccionada (opcional, p. ej. CLIENT vista desde MSP)
  targetOrganization: {
    id: string;
    type: OrganizationType;
    status: OrganizationStatus;
  } | null;
}
```

Helper `buildPermissionContext(auth, targetOrganization = null)`:

- Si `auth.status !== 'authenticated'` o `!auth.user`: `scope: 'NONE'`, `role: null`, `platformRole: null`, `organizationType: null`, `targetOrganization: null`.
- Si `auth.user.platformRole === 'PLATFORM_ADMIN'`: `scope: 'PLATFORM'`, `platformRole: 'PLATFORM_ADMIN'`, `role: null`, `organizationType: null`, `targetOrganization`.
- Si `auth.activeOrganization` existe:
  - `scope = auth.activeOrganization.type === 'MSP' ? 'MSP' : 'CLIENT'`
  - `role = auth.activeOrganization.role`
  - `organizationType = auth.activeOrganization.type`
  - `targetOrganization` (opcional; permite evaluar una `CLIENT` inspeccionada desde sesión `MSP` sin contaminar la sesión activa de la `MSP`).

Alcance exacto del motor `can(ctx, resource, action)` en SPEC 11:

- **Visibilidad de navegación y rutas de los módulos** (`can(ctx, resource, 'read')`): alineada 1:1 con los guards reales del backend en `main` (incluyendo `MSP_ADMIN` en sesión `CLIENT` sin acceso a `organizations`, `users` ni `invitations`).
- **Acciones base sobre `organizations`:** `can(ctx, 'organizations', action)` para `'read' | 'mutate' | 'reactivate' | 'delete'`.
- **Diferido a SPECs 14–19:** las acciones granulares propias de cada módulo funcional (`users`, `invitations`, `assets`, `tickets`, `maintenance`, `audit`) se incorporan progresivamente en sus respectivas SPECs sobre la misma firma `can(ctx, resource, action)`.

Regla para organizaciones suspendidas (`targetOrganization?.status === 'SUSPENDED'`):

- Cuando `targetOrganization?.status === 'SUSPENDED'`, se bloquean las mutaciones operativas habituales (`mutate` → `false`, además de mutaciones operativas de módulos dependientes cuando inspeccionan esa organización suspendida).
- **Excepciones válidas del backend (SPEC 04):** sobre una `targetOrganization` suspendida siguen habilitadas las acciones administrativas de ciclo de vida permitidas por el backend según rol y ámbito:
  - `PLATFORM_ADMIN` (`scope === 'PLATFORM'`) sobre `targetOrganization.type === 'MSP'` (`SUSPENDED`): `read` (`true`), `reactivate` (`true`), `delete` (`true`), `mutate` (`false`).
  - `MSP_ADMIN` (`scope === 'MSP'`) sobre `targetOrganization.type === 'CLIENT'` (`SUSPENDED`): `read` (`true`), `reactivate` (`true`), `delete` (`true`), `mutate` (`false`). *(Sobre su propia `MSP`, `MSP_ADMIN` nunca puede `suspend`, `reactivate` ni `delete`, coherente con `OrganizationsService`.)*

Matriz de visibilidad de navegación y acciones base en SPEC 11 (alineada 1:1 con los controllers y guards reales de `backend/`):

| Recurso / Ruta | `PLATFORM_ADMIN` (`PLATFORM`) | `MSP_ADMIN` (`MSP`) | `MSP_ADMIN` (`CLIENT`) | `MSP_TECHNICIAN` (`MSP` / `CLIENT`) | `CLIENT_ADMIN` (`CLIENT`) | `CLIENT_USER` (`CLIENT`) | Con `targetOrganization.status === 'SUSPENDED'` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `dashboard` (`/dashboard`) | `false` (`403`) | `read` | `read` | `read` | `read` | `read` | `read` permitido |
| `organizations` (`/organizations`) | `read`, `mutate`, `reactivate`, `delete` *(sobre `MSP`)* | `read`, `mutate` *(propia `MSP` y `CLIENT`)*; `reactivate`, `delete` *(solo sobre `CLIENT`)* | `false` (`403`) | `false` (`403`) | `false` (`403`) | `false` (`403`) | `read` permitido; `mutate` bloqueado; **`reactivate` y `delete` permitidos** según rol autorizado (SPEC 04) |
| `users` (`/users`) | `false` (`403`) | `read` | `false` (`403`) | `false` (`403`) | `read` | `false` (`403`) | Solo `read` (mutaciones bloqueadas en módulos futuros) |
| `invitations` (`/invitations`) | `read` | `read` | `false` (`403`) | `false` (`403`) | `read` | `false` (`403`) | Solo `read` (mutaciones bloqueadas en módulos futuros) |
| `assets` (`/assets`) | `false` (`403`) | `read` | `read` | `read` | `read` | `read` | Solo `read` (mutaciones bloqueadas en módulos futuros) |
| `tickets` (`/tickets`) | `false` (`403`) | `read` | `read` | `read` | `read` | `read` | Solo `read` (mutaciones bloqueadas en módulos futuros) |
| `maintenance` (`/maintenance`) | `false` (`403`) | `read` | `read` | `read` | `read` | `read` | Solo `read` (mutaciones bloqueadas en módulos futuros) |
| `audit` (`/audit-logs`) | `false` (`403`) | `read` | `read` | `false` (`403`) | `read` | `false` (`403`) | `read` permitido |
| `profile` (`/profile`) | `read` | `read` | `read` | `read` | `read` | `read` | Permitido (autogestión de cuenta propia) |

> **Invariante obligatorio:** todas las funciones de `permissions.ts` controlan exclusivamente visibilidad en navegación, rutas de conveniencia y estado de botones/controles UX. La autorización real se ejecuta siempre en el backend (`JwtAuthGuard`, `TenantContextGuard`, `RolesGuard`, `OrganizationAccessGuard`, `UserScopeService`, etc.).

#### `navigation.ts`

- Define el catálogo tipado `NAV_ITEMS` con `{ id, label, to, icon, resource, badgeScope? }`.
- `getVisibleNavigation(ctx: PermissionContext): NavItem[]` evalúa `can(ctx, item.resource, 'read')` para filtrar únicamente los ítems visibles para la sesión activa (sin depender de `targetOrganization` cuando se navega por la barra lateral de la sesión):
  - `PLATFORM_ADMIN` (`PLATFORM`): Organizaciones e Invitaciones (más acceso a Perfil en menú de usuario).
  - `MSP_ADMIN` (`MSP`): Dashboard, Organizaciones, Usuarios, Invitaciones, Inventario, Tickets, Mantenimiento y Auditoría.
  - `MSP_ADMIN` (`CLIENT`): Dashboard, Inventario, Tickets, Mantenimiento y Auditoría (oculta Organizaciones, Usuarios e Invitaciones).
  - `MSP_TECHNICIAN` (`MSP` o `CLIENT`): Dashboard, Inventario, Tickets y Mantenimiento.
  - `CLIENT_ADMIN` (`CLIENT`): Dashboard, Usuarios, Invitaciones, Inventario, Tickets, Mantenimiento y Auditoría.
  - `CLIENT_USER` (`CLIENT`): Dashboard, Inventario, Tickets y Mantenimiento.

### 8. Sistema visual base, AppShell y Accesibilidad (WCAG 2.2 AA)

#### Sistema visual (`src/styles/globals.css`)

- Tailwind CSS v4 con `@import "tailwindcss";` y `@theme` definiendo:
  - **Política de tema:** Light Mode operativo de alto contraste por defecto (`--color-bg-canvas`, `--color-bg-surface`, `--color-bg-subtle`, `--color-text-primary`, `--color-text-secondary`, `--color-border`), estructurado con tokens CSS semánticos preparados para soportar un eventual selector Dark Mode futuro sin reescribir componentes.
  - **Tipografía dual:**
    - `--font-sans`: pila sans-serif de alta legibilidad para interfaz (`Inter`, `system-ui`, `-apple-system`, `sans-serif`).
    - `--font-mono`: pila monospace (`JetBrains Mono`, `ui-monospace`, `SFMono-Regular`, `monospace`) aplicada mediante utilidad `.font-code` / `font-mono tabular-nums` obligatoria en códigos de dominio (`TKT-0001`, `MNT-0001`, `ACME-SRV-001`), fechas ISO/locales, KPIs numéricos y direcciones IP.
  - **Tokens semánticos dedicados** (cada uno definido con terna `--color-*-bg`, `--color-*-border`, `--color-*-text` diseñadas para cumplir ratio de contraste mínimo `4.5:1` en texto normal y `3:1` en elementos de UI/texto grande):
    - `status-active` / `success`: verde operativo limpio sobre fondo suave.
    - `status-warning`: ámbar/naranja legible para pendiente, `WAITING_CLIENT`, próximo a vencer.
    - `status-danger`: rojo de alerta para urgente, vencido, `SUSPENDED`.
    - `status-neutral`: gris pizarra para `CLOSED`, `RETIRED`, `IN_STOCK`.
    - `surface-internal-note`: superficie ámbar suave distintiva con borde lateral acentuado y texto oscuro de alto contraste, **reservada exclusivamente para notas internas MSP**, diferenciándola inequívocamente de comentarios públicos visibles para clientes.
  - **Focus visible consistente:** regla global `:focus-visible` con anillo de enfoque de alto contraste (`2px` sólido + offset) sin eliminar indicadores de teclado.

#### Primitivos `shadcn/ui` iniciales (`src/components/ui/`)

Se incorporan exactamente los 9 primitivos base acordados:
`button`, `badge`, `card`, `dropdown-menu`, `separator`, `sheet`, `skeleton`, `sonner`, `tooltip`.

#### Geometría, slots del `AppShell` y división de verificación WCAG 2.2 AA (`src/components/layout/`)

1. **Enlace Skip to main content:** primer elemento enfocable del DOM (`<a href="#main-content" className="sr-only focus:not-sr-only ...">Saltar al contenido principal</a>`).
2. **Sidebar (`<aside aria-label="Navegación principal">`):**
   - Desktop (`md:` en adelante): ancho expandido `248px` (rango `240px–256px`) y colapsable a `64px` (`w-16`) mediante botón con `aria-expanded` y estado en `ui.store.ts`.
   - En modo colapsado, cada ítem de navegación muestra ícono centrado envuelto en `Tooltip` obligatorio de `shadcn/ui` con su etiqueta legible y `aria-label`.
   - Ítem activo marcado con `aria-current="page"`.
   - Mobile (`< md`): oculto del flujo fijo y accesible mediante `Sheet` lateral disparado desde botón en Topbar con `aria-label="Abrir menú de navegación"`.
3. **Topbar sticky (`<header>` de `56px` / `h-14`):**
   - Slot izquierdo: botón de menú mobile + botón colapsar sidebar desktop + **slot de contexto de organización / Org Switcher** (`ScopeBadge`) que distingue visualmente ámbito `MSP`, `CLIENT` y `PLATFORM` (en SPEC 11 muestra el contexto actual o placeholder visual; la interactividad real de cambio de org pertenece a SPEC 12).
   - Slot derecho: **slot de menú de usuario** (`DropdownMenu` preparado con nombre/email/rol si hay sesión o placeholder de sesión sin implementar login/logout funcionales).
4. **Banner contextual superior (slot opcional):**
   - Renderizado entre Topbar y `<main>` cuando `contextBanner !== null` (en `ui.store.ts` o prop explícita), con `role="status"` / `role="alert"` según severidad, preparado para alertar organización `SUSPENDED` (solo lectura / mutaciones operativas bloqueadas) o transición de contexto.
5. **Área `<main id="main-content" tabIndex={-1}>`:**
   - Contenedor fluido (`min-w-0 flex-1 overflow-x-auto` en tablas cuando corresponda) para soportar futuras tablas operativas anchas.
   - Envuelve `<Outlet />` dentro de `ErrorBoundary`.
   - **Rutas placeholder (`/dashboard`, `/organizations`, `/users`, `/invitations`, `/assets`, `/tickets`, `/maintenance`, `/audit-logs`, `/profile`) + `/403` (`ForbiddenPage`) y `*` (`NotFoundPage`):** constituyen **únicamente scaffolding visual de navegación** para validar el `AppShell` en SPEC 11; **no** implementan protección de rutas ni control de seguridad (los guards de rutas funcionales se incorporan en SPEC 12 y la autorización real vive en el backend).

División explícita de verificación WCAG 2.2 AA en SPEC 11:

- **Verificación automática (Vitest + Testing Library en `app-shell.spec.tsx`):** presencia y semántica de landmarks (`<aside>`, `<nav>`, `<header>`, `<main>`), enlace *Skip to main content*, `aria-current="page"` en el ítem activo, nombres accesibles (`aria-label`, `aria-expanded`) y renderizado de `Tooltip` al colapsar el sidebar.
- **Verificación manual documentada (en `Checklist de cierre`):** comprobación de contraste mínimo AA (`4.5:1` texto normal / `3:1` componentes UI y texto grande) en todos los tokens semánticos y `surface-internal-note`, recorrido completo por teclado (`Tab` / `Shift+Tab` / `Escape` cerrando el `Sheet` mobile y `DropdownMenu`), visibilidad de `:focus-visible` y tamaño mínimo de objetivos interactivos (`>= 24x24` CSS px en desktop, áreas cómodas en mobile).

## Plan de implementación (9 bloques)

La futura implementación (en `/spec-impl`) se ejecutará estrictamente en estos **9 bloques pequeños, secuenciales y verificables**, dejando el proyecto compilable al cierre de cada bloque:

1. **Bloque 1 — Scaffolding de `frontend/`:**
   - Crear `frontend/` desde cero como proyecto Node independiente (sin workspaces) con `package.json`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json` (`strict: true`, `noUncheckedIndexedAccess: true`), `vite.config.ts` (proxy `/api` → `http://localhost:3000`, alias `@/*` → `src/*`), `vitest.config.ts` (`jsdom`), `eslint.config.js` (regla explícita `@typescript-eslint/no-explicit-any: 'error'` + `eslint-config-prettier`), `.prettierrc.json`, scripts `format` y `format:check` en `package.json`, `.env.example` y `src/main.tsx` mínimo.
   - Verificación: `npx tsc --noEmit`, `npm run lint`, `npm run format:check`, `npm run build`.
2. **Bloque 2 — Sistema visual base (`Tailwind v4` + `shadcn/ui`):**
   - Configurar `@tailwindcss/vite`, `src/styles/globals.css` (base Light Mode con variables CSS preparables para Dark Mode, tipografía `sans` + `mono` `tabular-nums`, tokens semánticos `status-active`, `status-warning`, `status-danger`, `status-neutral`, `surface-internal-note` diseñados para contraste AA y `:focus-visible`), `src/lib/utils.ts` (`cn`), `sonner` y los 9 primitivos `shadcn/ui` (`button`, `badge`, `card`, `dropdown-menu`, `separator`, `sheet`, `skeleton`, `sonner`, `tooltip`).
   - Verificación: `npx tsc --noEmit`, `npm run lint`, `npm run build` + revisión de tokens de contraste AA para el checklist manual.
3. **Bloque 3 — Generación de tipos OpenAPI:**
   - Instalar `openapi-typescript` como `devDependency`, crear `scripts/generate-openapi-types.mjs` (runner cross-platform Windows PowerShell / Linux que lee `VITE_OPENAPI_URL` con fallback a `http://localhost:3000/api/docs-json`), configurar script `"api:types": "node --env-file-if-exists=.env scripts/generate-openapi-types.mjs"` en `frontend/package.json`, generar y commitear `src/api/generated/openapi.ts` y crear `src/api/generated/index.ts` con los re-exports de dominio y comentario/regla de no edición manual.
   - Verificación: `npm run api:types` (con backend levantado para regeneración), `npx tsc --noEmit` (offline usando el archivo commiteado).
4. **Bloque 4 — Clientes HTTP, normalizador y stores Zustand:**
   - Implementar `src/api/error-normalizer.ts` (`ApiError` con `status: number | null`), `src/stores/auth.store.ts` (en memoria, sin persistencia, con `sessionEpoch` monotónico y `isCurrentSessionEpoch`), `src/stores/ui.store.ts`, `src/api/auth-client.ts` (`withCredentials: true`, `X-CSRF-Protection: 1` selectivo en `refresh`, `organizations/select` y `logout`, sin refresh interceptor) y `src/api/client.ts` (inyección Bearer y delegación de `401` a `refresh-manager.ts`), manteniendo el grafo de dependencias acíclico.
   - Tests unitarios para `error-normalizer.ts` y `auth.store.ts` (incluyendo incremento de `sessionEpoch` y `isCurrentSessionEpoch`).
   - Verificación: `npx tsc --noEmit`, `npm run test`.
5. **Bloque 5 — Refresh manager (single-flight):**
   - Implementar `src/api/refresh-manager.ts` con promesa compartida dentro de la pestaña, registro desacoplado de callbacks (`registerSessionInvalidatedHandler`, `registerOrganizationSelectionRequiredHandler`), límite `_retry` de 1 reintento en `apiClient`, caso especial `requiresOrganizationSelection: true` con `accessToken: null` (sin reintentar petición original) y tratamiento diferenciado (`401` de `refresh` vs `403`, `429`, `503`/red).
   - Tests unitarios obligatorios: múltiples `401` paralelos generando un único `POST /auth/refresh`, `401` en `refresh` invalidando sesión vs `403`/`429`/`503`/red conservando sesión, `requiresOrganizationSelection: true` con `accessToken: null`, y máximo 1 reintento sin loops infinitos.
   - Verificación: `npx tsc --noEmit`, `npm run test`.
6. **Bloque 6 — TanStack Query y aislamiento multi-tenant:**
   - Implementar `src/lib/query-keys.ts` (`deriveScopeKey` compuesto `userId:effectiveRole:tenantScope` / `'anonymous'` y fábrica de keys con `scopeKey`) y `src/lib/query-client.ts` (`QueryClient` con política de reintentos `0` en `4xx` / max `1` en red o `5xx`, propagación documentada/utilizada de `AbortSignal` y `resetTenantSessionCache` blindado con `try / finally`: `bloquear + bumpSessionEpoch` → `await cancelQueries()` → `applySessionTransition()` → `finally { clear(); liberar bloqueo; }`).
   - Tests unitarios/integración específicos: aislamiento de `scopeKey` entre usuarios y roles distintos en la misma organización, incremento de `sessionEpoch` y validación de `isCurrentSessionEpoch`, orden exacto de ejecución en `resetTenantSessionCache`, recuperación segura ante fallo de `cancelQueries()` o `applySessionTransition()` (confirmando `clear()` y `isTransitioningContext === false`), aborto vía `AbortSignal` y política de reintentos.
   - Verificación: `npx tsc --noEmit`, `npm run test`.
7. **Bloque 7 — RBAC y navegación:**
   - Implementar `src/permissions/permissions.ts` (`PermissionContext` separando sesión activa de `targetOrganization`, `buildPermissionContext`, motor `can(ctx, resource, action)` acotado en SPEC 11 a visibilidad de los módulos y acciones base `read`/`mutate`/`reactivate`/`delete` sobre `organizations`) y `src/permissions/navigation.ts` (`NAV_ITEMS`, `getVisibleNavigation`).
   - Tests unitarios con matriz completa para los 5 roles (`PLATFORM_ADMIN`, `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER`), sesión `MSP` vs `CLIENT` (incluyendo `MSP_ADMIN` en `CLIENT`), y casos de `targetOrganization` con `status === 'SUSPENDED'` sin contaminar el estado de la `MSP` activa, verificando bloqueo de `mutate` y habilitación explícita de `reactivate` y `delete` según rol autorizado (SPEC 04).
   - Verificación: `npx tsc --noEmit`, `npm run test`.
8. **Bloque 8 — AppShell, accesibilidad y router SPA:**
   - Implementar `src/components/layout/` (`app-shell.tsx`, `app-sidebar.tsx` con desktop colapsable + `Tooltip` y mobile `Sheet`, `app-topbar.tsx` sticky `56px` con slots de org y usuario, `context-banner.tsx`, `scope-badge.tsx`), `src/components/shared/` (`error-boundary.tsx`, `forbidden-page.tsx`, `not-found-page.tsx`), `src/features/placeholder/placeholder-page.tsx` (solo scaffolding visual, sin guards de seguridad), `src/app/layouts/app-shell-layout.tsx`, `src/app/providers/` (`app-providers.tsx`, `session-bridge.tsx` conectando callbacks sin ciclos) y `src/app/router/` (`route-paths.ts`, `app-router.tsx`).
   - Tests automáticos de componentes para `AppShell` (landmarks `<aside>`, `<nav>`, `<header>`, `<main>`, Skip link, `aria-current="page"`, nombres accesibles, tooltips en modo colapsado, banner contextual `SUSPENDED`, páginas `403`/`404` y `ErrorBoundary`).
   - Verificación: `npx tsc --noEmit`, `npm run test` + ejecución de checklist manual de accesibilidad WCAG 2.2 AA (contraste, teclado `Tab`/`Shift+Tab`/`Escape`, `focus-visible`, tamaños de objetivo).
9. **Bloque 9 — Verificación integral y documentación:**
   - Ejecutar verificación integral completa de `frontend/` (`npx tsc --noEmit`, `npm run lint`, `npm run format:check`, `npm run test`, `npm run build`), verificar que no existan importaciones circulares ni uso de `any`, confirmar checklist manual WCAG 2.2 AA, verificar la política de no modificación de `backend/` y actualizar el roadmap / sección frontend en `README.md` (exclusivamente durante este bloque de la futura implementación).

## Estrategia de pruebas y comandos de verificación

Las pruebas automáticas de SPEC 11 se ejecutan sobre Vitest + `jsdom` + `@testing-library/react` + `@testing-library/jest-dom` sin requerir backend levantado ni navegador real (mocking controlado de Axios adapters / `authClient` / `apiClient`), complementadas con verificación manual de accesibilidad WCAG 2.2 AA para contraste y navegación por teclado:

1. **`error-normalizer.spec.ts`:** errores Axios `400` con `message: string[]` (`ValidationPipe`), errores estándar `{ statusCode, message }`, `401` de `JwtAuthGuard`, fallos de red (`status: null`, `isNetworkError: true`), timeouts (`isTimeout: true`) y `AbortController` / `CanceledError` (`isAborted: true`).
2. **`auth.store.spec.ts`:** transiciones entre `unknown`, `unauthenticated`, `pending_organization` (`accessToken: null`) y `authenticated`, incremento monotónico de `sessionEpoch`, validación de `isCurrentSessionEpoch`, y ausencia de persistencia en `localStorage`/`sessionStorage`.
3. **`refresh-manager.spec.ts`:** single-flight con `N` requests `401` concurrentes disparando 1 único `POST /auth/refresh`, límite `_retry` de 1 reintento, respuesta `200` con `requiresOrganizationSelection: true` y `accessToken: null` sin reintento con `Bearer null`, `401` de `refresh` invalidando sesión frente a `403`/`429`/`503`/red conservando sesión, y envío exclusivo de `X-CSRF-Protection: 1` en los 3 endpoints de `CsrfGuard`.
4. **`query-isolation.spec.ts`:** `scopeKey` compuesto (`userId:effectiveRole:tenantScope` vs `'anonymous'`) diferenciando usuarios y roles dentro de la misma organización, incremento de `sessionEpoch` e invalidación de efectos tardíos con `isCurrentSessionEpoch`, orden estricto de `resetTenantSessionCache`, resiliencia `try / finally` ante error en `cancelQueries()` o en la transición de sesión, cancelación real mediante `AbortSignal` y política de reintentos (`4xx` sin retry, `5xx`/red máx 1 retry).
5. **`permissions.spec.ts` & `navigation.spec.ts`:** matriz exhaustiva de los 5 roles, `MSP_ADMIN` en `MSP` vs `CLIENT`, separación sesión activa vs `targetOrganization`, y `targetOrganization.status === 'SUSPENDED'` bloqueando `mutate` mientras preserva `reactivate`/`delete` según rol autorizado (SPEC 04).
6. **`app-shell.spec.tsx` (automático):** landmarks semánticos, enlace *Skip to main content*, colapso de sidebar con `Tooltip`, `aria-current="page"`, nombres accesibles, slot de banner contextual (`SUSPENDED`), distinción visual `ScopeBadge` (`MSP`/`CLIENT`/`PLATFORM`), `ErrorBoundary`, `ForbiddenPage` (`403`) y `NotFoundPage` (`404`).

Comandos de verificación en `frontend/`:

```bash
npx tsc --noEmit
npm run lint
npm run format:check
npm run test
npm run build
```

Y para regeneración de contrato OpenAPI (con backend en ejecución):

```bash
npm run api:types
```

## Criterios de aceptación

- [x] **AC-01 (Bloque 1, Bloque 9):** Existe `frontend/` como proyecto Node independiente (sin npm workspaces) con React 19, Vite, proxy `/api` → `http://localhost:3000`, alias `@/*` → `src/*`, `frontend/.env.example` con `VITE_API_BASE_URL=/api` y `VITE_OPENAPI_URL=http://localhost:3000/api/docs-json`, scripts `format` y `format:check` con Prettier, y pasan `npx tsc --noEmit`, `npm run lint`, `npm run format:check` y `npm run build`.
- [x] **AC-02 (Bloque 1, Bloque 9):** `tsconfig.json` / `tsconfig.app.json` habilitan `"strict": true` y `"noUncheckedIndexedAccess": true`, y ESLint configura explícitamente `@typescript-eslint/no-explicit-any: 'error'` rechazando cualquier `any` explícito en todo `frontend/src/`.
- [x] **AC-03 (Bloque 1, Bloque 2):** `react-hook-form` y `zod` no están instalados en `frontend/package.json` en SPEC 11, y no existen carpetas vacías dentro de `src/features/` para módulos de SPECs futuras.
- [x] **AC-04 (Bloque 2):** `src/styles/globals.css` configura Tailwind CSS v4 en Light Mode de alto contraste (con variables CSS listas para Dark Mode futuro), define tipografía dual (`sans` + `mono` con `tabular-nums`), regla `:focus-visible` global y tokens semánticos `status-active`, `status-warning`, `status-danger`, `status-neutral` y `surface-internal-note` (ámbar distintivo).
- [x] **AC-05 (Bloque 2):** `src/components/ui/` incluye exactamente los 9 primitivos base de `shadcn/ui` (`button`, `badge`, `card`, `dropdown-menu`, `separator`, `sheet`, `skeleton`, `sonner`, `tooltip`) junto con `src/lib/utils.ts` (`cn`) y `sonner`.
- [x] **AC-06 (Bloque 3):** `openapi-typescript` está instalado como `devDependency`, existe `scripts/generate-openapi-types.mjs` invocado por `npm run api:types` de forma cross-platform (Windows PowerShell y Linux, leyendo `.env` / `VITE_OPENAPI_URL` con fallback a `http://localhost:3000/api/docs-json`), `src/api/generated/openapi.ts` está generado y commiteado sin ediciones manuales ni cliente HTTP autogenerado, y `npx tsc --noEmit` compila offline sin errores.
- [x] **AC-07 (Bloque 4):** `authClient` (`src/api/auth-client.ts`) usa `withCredentials: true`, no tiene interceptor de refresh y envía `X-CSRF-Protection: 1` exclusivamente en `POST /auth/refresh`, `POST /auth/organizations/select` y `POST /auth/logout` (verificado por tests unitarios en `npm run test`).
- [x] **AC-08 (Bloque 4):** `apiClient` (`src/api/client.ts`) usa `withCredentials: true`, inyecta `Authorization: Bearer <accessToken>` desde `useAuthStore.getState()` solo cuando `accessToken !== null`, y no importa `query-client.ts` ni `react-router` (grafo de dependencias acíclico).
- [x] **AC-09 (Bloque 4):** `normalizeApiError` (`src/api/error-normalizer.ts`) normaliza a `ApiError` (`status: number | null`) respuestas estándar `{ statusCode, message }`, respuestas de validación `{ statusCode, message: string[], error }`, errores de red, timeouts y cancelaciones (`AbortController` / `CanceledError`), verificado en `npm run test`.
- [x] **AC-10 (Bloque 4):** `auth.store.ts` mantiene el estado de sesión, `accessToken` y `sessionEpoch` monotónico (con `isCurrentSessionEpoch`) exclusivamente en memoria (sin `localStorage`/`sessionStorage` ni entidades de negocio) y `ui.store.ts` gestiona únicamente estado visual efímero.
- [x] **AC-11 (Bloque 5):** Ante `N` respuestas `401` concurrentes en `apiClient`, `refresh-manager.ts` ejecuta exactamente un único `POST /auth/refresh` (*single-flight* dentro de la pestaña), reintenta cada petición elegible como máximo una vez (`_retry`) y nunca entra en bucle infinito (verificado en `npm run test`).
- [x] **AC-12 (Bloque 5):** Si `POST /auth/refresh` responde `200 OK` con `{ requiresOrganizationSelection: true, accessToken: null }`, `refresh-manager.ts` actualiza `auth.store`, dispara el callback de selección de organización y **no** reintenta la petición original con `Bearer null` (verificado en `npm run test`).
- [x] **AC-13 (Bloque 5):** Únicamente un `401` del propio `POST /auth/refresh` dispara `clearSession()` y `sessionInvalidatedHandler`; los errores `403`, `429`, `503`, otros `5xx` y de red se propagan como `ApiError` conservando la sesión local intacta (verificado en `npm run test`).
- [x] **AC-14 (Bloque 6):** `query-keys.ts` genera `scopeKey` compuesto (`userId:effectiveRole:tenantScope` o `'anonymous'`), `query-client.ts` no reintenta errores `4xx` y reintenta como máximo `1` vez errores de red/`5xx`, y las queries propagan `{ signal }` (`AbortSignal`) hacia Axios (verificado en `npm run test`).
- [x] **AC-15 (Bloque 6):** `resetTenantSessionCache` ejecuta bajo `try / finally` la secuencia: bloquear transición e incrementar `sessionEpoch` → `await queryClient.cancelQueries()` → actualizar contexto → `finally { queryClient.clear(); liberar bloqueo; }`, garantizando limpieza y no bloqueo incluso ante excepciones, e impidiendo efectos tardíos mediante `isCurrentSessionEpoch` (verificado en `npm run test`).
- [x] **AC-16 (Bloque 7):** `permissions.ts` (`PermissionContext` separando sesión activa de `targetOrganization` + motor `can(ctx, resource, action)`) y `navigation.ts` evalúan visibilidad de navegación de los 5 roles (`PLATFORM_ADMIN`, `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER`) en ámbitos `PLATFORM` / `MSP` / `CLIENT` (ocultando `organizations`/`users`/`invitations` a `MSP_ADMIN` en sesión `CLIENT`) y acciones sobre `organizations` (`read`, `mutate`, `reactivate`, `delete`) contemplando bloqueo de `mutate` y preservación de `reactivate`/`delete` cuando `targetOrganization.status === 'SUSPENDED'` (verificado en `npm run test`).
- [x] **AC-17 (Bloque 8 — Verificación automática):** `AppShell` renderiza landmarks semánticos (`<aside>`, `<nav>`, `<header>`, `<main>`), enlace *Skip to main content*, sidebar desktop expandible (`240px–256px`) y colapsable (`64px`) con `Tooltip` obligatorio, nombres accesibles y `aria-current="page"`, `Sheet` mobile, Topbar sticky de `56px` con slots de organización (`ScopeBadge` diferenciando `MSP`/`CLIENT`/`PLATFORM`) y usuario, slot de banner contextual (`SUSPENDED`/transición), `ErrorBoundary`, páginas `403`/`404` y rutas placeholder navegables exclusivamente visuales sin guards de seguridad (verificado automáticamente en `npm run test`).
- [x] **AC-18 (Bloque 2, Bloque 8, Bloque 9 — Verificación manual WCAG 2.2 AA):** Verificado manualmente en escritorio (`1280×800`) y móvil (`375×812`) con resultado **CUMPLE**: contraste de tokens semánticos y `surface-internal-note` (`>= 4.5:1` texto / `>= 3:1` UI), skip link y navegación por teclado (`Tab` / `Shift+Tab`), visibilidad de `:focus-visible`, `DropdownMenu` con `Escape` y restauración de foco, `Sheet` mobile con `Escape` y restauración de foco, y objetivos interactivos `>= 24×24` CSS px.
- [x] **AC-19 (Bloque 9):** La verificación integral completa en `frontend/` (`npx tsc --noEmit`, `npm run lint`, `npm run format:check`, `npm run test`, `npm run build`) finaliza con código de salida `0`, `backend/` permanece sin modificaciones y `README.md` refleja el estado y comandos del nuevo `frontend/`.

## Decisiones tomadas y descartadas

- **Sí:** Proyecto Node independiente en `frontend/` sin npm workspaces. Mantiene desacoplado el ciclo de build/dependencias entre NestJS (backend) y React 19/Vite (frontend).
- **No:** Monorepo con npm workspaces desde SPEC 11. Introduciría hoisting cruzado de `typescript`/`vite`/`vitest` con `backend/` sin beneficio operativo.
- **Sí:** Generar únicamente tipos TypeScript en `src/api/generated/openapi.ts` con `openapi-typescript` mediante runner Node cross-platform (`scripts/generate-openapi-types.mjs`) y commitearlos. Evita drift manual con Swagger y funciona de forma idéntica en Windows PowerShell, Linux y CI offline.
- **No:** Cliente HTTP autogenerado (tipo Orval/OpenAPI Generator). Dificulta el control fino de interceptores duales, single-flight refresh, `AbortSignal` y normalización de errores NestJS.
- **Sí:** Dos instancias Axios (`authClient` y `apiClient`) y desacoplamiento por callbacks en `refresh-manager.ts`. Impide bucles de refresh sobre `/auth/*` y elimina importaciones circulares entre `api/`, `lib/query-client.ts`, `stores/` y `app/router/`.
- **No:** Un único cliente Axios con condicionales por URL e import directo del router/QueryClient. Aumenta el acoplamiento circular y el riesgo de revocación de familia por llamadas simultáneas.
- **Sí:** Diferir `react-hook-form`, `zod`, los guards funcionales de ruta y la coordinación multi-pestaña (Web Locks / `BroadcastChannel`) a **SPEC 12**, y las acciones RBAC granulares por módulo a **SPECs 14–19**. Mantiene SPEC 11 acotada a infraestructura base sin adelantar formularios ni wrappers complejos.
- **No:** Persistir tokens en `localStorage`/`sessionStorage` o entidades del backend en Zustand. Violaría el modelo de seguridad basado en cookie `HttpOnly` + memoria y duplicaría la fuente de verdad de TanStack Query.

## Riesgos y limitaciones

| Riesgo | Mitigación |
| --- | --- |
| Rechazo `403 "Origen no permitido"` en dev si falta `CORS_ORIGIN` en `backend/.env` | Documentar como prerrequisito obligatorio `CORS_ORIGIN=http://localhost:5173,http://localhost:4173` en `backend/.env` y validarlo en el Bloque 3/9. |
| Revocación de familia (`auth.refresh_reused`) por múltiples `401` concurrentes | Refresh *single-flight* obligatorio en `refresh-manager.ts` dentro de la pestaña. *(Limitación temporal de SPEC 11: la coordinación multi-pestaña con Web Locks API y/o `BroadcastChannel` y sus pruebas de concurrencia se adelantan como requisito de **SPEC 12**).* |
| Reintento de request con `Bearer null` tras expirar sesión pendiente | Caso explícito en `refresh-manager.ts` y `apiClient`: si `requiresOrganizationSelection: true` o `accessToken: null`, actualizar store, disparar callback de selección y no reintentar la petición original. |
| Fuga visual/caché o efectos de mutación tardía del tenant anterior al cambiar de organización o usuario | `scopeKey` compuesto (`userId:effectiveRole:tenantScope`), `resetTenantSessionCache` blindado con `try / finally` (`cancelQueries()` → transición → `clear()` + liberar bloqueo) y verificación `isCurrentSessionEpoch` en mutaciones futuras. |
| Bloqueo permanente de UI si falla `cancelQueries()` o la actualización de sesión | Bloque `finally` obligatorio en `resetTenantSessionCache` que ejecuta siempre `queryClient.clear()` y restablece `isTransitioningContext = false`. |
| Confusión entre estado de sesión activa y vista de `CLIENT` `SUSPENDED` | Separar en `PermissionContext` el contexto de sesión activa (`scope`, `role`, `organizationType`) del `targetOrganization` inspeccionado, preservando excepciones `reactivate` y `delete` de SPEC 04. |
| Confusión entre notas internas MSP y comentarios visibles para clientes | Definir token dedicado `surface-internal-note` (ámbar distintivo con contraste AA) en `globals.css` desde el Bloque 2. |

## Documentación a actualizar durante la implementación

> Esta actualización corresponde **exclusivamente al Bloque 9 durante la futura ejecución de `/spec-impl`**, no a la redacción de esta SPEC.

- `README.md`:
  - Agregar `frontend/` en las secciones de Stack, Puesta en marcha, Variables de entorno (`VITE_API_BASE_URL`, `VITE_OPENAPI_URL`), Comandos del frontend (`dev`, `build`, `typecheck`, `lint`, `format`, `format:check`, `test`, `api:types`) y recordar el prerrequisito `CORS_ORIGIN` en `backend/.env`.
  - Actualizar el roadmap / estado de implementación del frontend al completar SPEC 11.

## Checklist de cierre

- [x] Todos los criterios `AC-01` a `AC-19` verificados y marcados al implementar (`AC-01`–`AC-19` en `CUMPLE`).
- [x] Verificaciones automatizadas ejecutadas y aprobadas en `frontend/`:
  - `typecheck`: exit `0`.
  - `lint`: exit `0` (2 warnings preexistentes).
  - `format:check`: exit `0`.
  - `test`: 10 archivos, 54 tests aprobados.
  - `build`: exit `0`.
- [x] Verificación manual WCAG 2.2 AA completada y documentada en escritorio (`1280×800`) y móvil (`375×812`):
  - Contraste de tokens semánticos (`status-active`, `status-warning`, `status-danger`, `status-neutral`, `surface-internal-note`, texto y `ring`): aprobado (`>= 4.5:1` texto / `>= 3:1` UI).
  - Skip link (`#main-content`) y navegación por teclado (`Tab`, `Shift+Tab`): aprobados.
  - Visibilidad de `:focus-visible`: aprobado.
  - `DropdownMenu` + `Escape` + restauración de foco: aprobado.
  - `Sheet` mobile + `Escape` + restauración de foco: aprobado.
  - Objetivos interactivos `>= 24×24` CSS px (desktop y mobile): aprobados.
- [x] `src/api/generated/openapi.ts` generado sin ediciones manuales y versionado.
- [x] Ningún archivo dentro de `backend/` modificado.
- [x] `README.md` actualizado en Bloque 9.

> **Nota documental sobre `doc/ui/`:** En la rama `spec-11-fe-infraestructura-y-api` existen `doc/ui/README.md` (archivo vacío) y `doc/ui/visual-guidelines.md` (guías visuales de referencia). Se dejan registrados como artefactos documentales de referencia visual presentes en el repositorio sin eliminarlos ni ampliar el alcance funcional de SPEC 11.

## Lo que **no** está en esta spec

- Implementación de formularios de Login, selección interactiva de organización, aceptación de invitaciones públicas, bootstrap de sesión al arrancar, guards funcionales de rutas o logout funcional (SPEC 12).
- Coordinación de refresh rotativo entre múltiples pestañas con Web Locks API y/o `BroadcastChannel` (SPEC 12).
- Instalación de `react-hook-form` y `zod` (SPEC 12).
- Acciones granulares por módulo en `permissions.ts` y pantallas funcionales de Dashboard, Organizaciones, Usuarios, Inventario, Tickets, Mantenimiento o Auditoría (SPECs 13–19).
- Cambios en `backend/` o creación de carpetas vacías para módulos futuros.
