# SPEC 12 — Autenticación, gestión de sesión y protección de rutas del frontend

> **Estado:** Implemented
> **Depende de:** SPEC 01, SPEC 03, SPEC 11
> **Fecha:** 2026-12-06
> **Rama sugerida:** `spec-12-fe-autenticacion-y-sesion`
> **Objetivo:** Implementar en `frontend/` los flujos completos de login, bootstrap y renovación de sesión, selección y cambio de organización activa, logout, protección de rutas con RBAC y coordinación multi-pestaña sin modificar el backend.

## Historial de cambios

- **v1 (2026-12-06):** Versión inicial en estado `Draft`, tras relevamiento del estado real de `main` y definición de decisiones funcionales y arquitectónicas.
- **v2 (2026-12-06):** Extiende el Web Lock compartido (`nexoit:auth:session-lock`) a las cuatro operaciones que crean, rotan o destruyen `nexo_rt` (`login`, `refresh`, `selectOrganization`, `logout`), con reglas explícitas de no reentrancia en auto-selección, espera acotada y emisión `BroadcastChannel` tras completar/liberar el lock. Aprobación explícita de la spec (`Approved`).
- **v3 (2026-12-06):** Correcciones de auditoría (Bloques 2 y 3): política estricta *fail-closed* cuando Web Locks API (`navigator.locks`) no está disponible (eliminando la ejecución directa sin lock) y reconciliación completa de `SESSION_ESTABLISHED` también en pestañas ya autenticadas mediante `resetTenantSessionCache` + `refreshSession()`.

## Por qué existe esta spec

La SPEC 11 dejó construida la infraestructura base de `frontend/`: los clientes HTTP desacoplados (`authClient` y `apiClient`), el normalizador `ApiError`, el `refresh-manager.ts` *single-flight* intra-pestaña, el store de sesión en memoria (`useAuthStore` con `sessionEpoch`), `resetTenantSessionCache` sobre TanStack Query, el motor RBAC `can(ctx, resource, action)` y el `AppShell` responsivo con rutas placeholder.

Sin embargo, la aplicación aún no cuenta con pantallas ni flujos funcionales de autenticación: no bootstrappea la sesión al cargar, no protege rutas por estado de sesión o permisos, no permite iniciar o cerrar sesión, no gestiona la selección/cambio de organización activa y no coordina el refresh rotativo sin ventana de gracia entre múltiples pestañas abiertas. Esta spec cierra la capa de autenticación y seguridad de navegación del frontend antes de implementar los módulos operativos (SPECs 13–19).

### Hallazgos verificados en el código real (`main`)

Durante el relevamiento de `main` se verificaron los siguientes hechos contractuales:

1. **Contrato real de `/api/auth/*` (`backend/src/modules/auth/auth.controller.ts`, `auth.service.ts` y `frontend/src/api/generated/openapi.ts`):**
   - `POST /api/auth/login` (`@Public`, sin `CsrfGuard`, rate limit `loginEmail: 5/60s` y `loginIp: 20/60s`): acepta `{ email, password }`. Para `PLATFORM_ADMIN` responde `200` con `accessToken`, `requiresOrganizationSelection: false`, `activeOrganization: null` y `organizations: []`. Para usuarios de tenant con al menos una organización seleccionable responde `200` con `accessToken: null`, `requiresOrganizationSelection: true`, `activeOrganization: null` y `organizations` (incluso cuando `organizations.length === 1`). Para credenciales inválidas, usuario inactivo/eliminado, contraseña `> 72` bytes UTF-8 o usuario normal sin organizaciones seleccionables responde `401` (`"Credenciales inválidas"`).
   - `POST /api/auth/refresh` (`@Public`, `CsrfGuard`, `SessionCookieGuard`, rate limit `refresh: 30/60s`): sin body, requiere cookie `nexo_rt` y cabecera `X-CSRF-Protection: 1`. Rota el refresh token **sin ventana de gracia** (dos presentaciones simultáneas del mismo token disparan `auth.refresh_reused` y revocan toda la familia). Retorna `SessionResponseDto` completo (con `accessToken` si es sesión activa o `PLATFORM_ADMIN`, o `accessToken: null` + `requiresOrganizationSelection: true` si la sesión sigue pendiente). Ante `401` limpia la cookie `nexo_rt`.
   - `GET /api/auth/me` (`@Public`, `SessionCookieGuard`, sin `CsrfGuard`): valida la cookie sin rotarla, pero retorna **siempre `accessToken: null`** (incluso en sesión activa o `PLATFORM_ADMIN`). No entrega bearer token utilizable para `apiClient`.
   - `GET /api/auth/organizations` (`@Public`, `SessionCookieGuard`, sin `CsrfGuard`): retorna `{ organizations: OrganizationOptionDto[] }` (`[]` para `PLATFORM_ADMIN`).
   - `POST /api/auth/organizations/select` (`@Public`, `CsrfGuard`, `SessionCookieGuard`): recibe `{ organizationId }` (UUID v4), requiere `X-CSRF-Protection: 1`, rota el refresh token dentro de la misma familia, emite nuevo `accessToken` con `(orgId, mspId, role)` y responde `200` con `SessionResponseDto` (`404` si la organización no es seleccionable o pertenece a `PLATFORM_ADMIN`). Si ocurre una carrera concurrente sobre un token pendiente (`organizationId === null`), el perdedor recibe `401` sin revocar la familia; si ocurre sobre un token ya con organización activa, dispara `auth.refresh_reused`.
   - `POST /api/auth/logout` (`@Public`, `CsrfGuard`): idempotente, requiere `X-CSRF-Protection: 1`, revoca la familia del token en `nexo_rt`, limpia la cookie y responde `204 No Content`.
2. **Validación de `LoginDto` vs `PasswordPolicyService`:**
   - `LoginDto` valida `email` (`@IsEmail()`, normalizado `trim().toLowerCase()`) y `password` (`@IsString()`, `@IsNotEmpty()`, `@MaxLength(512)`), sin aplicar `trim()` ni reglas de complejidad de `PasswordPolicyService`.
3. **Rate limiting y cabecera `Retry-After` (`backend/src/app.setup.ts`):**
   - `AuthThrottlerGuard` responde `429` (`"Demasiadas solicitudes"`) con cabecera `Retry-After`. En desarrollo sobre proxy `/api` (mismo origen), la cabecera es legible directamente por Axios; en despliegues cross-origin puede no exponerse si `exposedHeaders` no la incluye. Por ello `ApiError` debe leer `Retry-After` de forma opcional y degradar limpiamente cuando falte.
4. **Estado actual de `frontend/` (SPEC 11):**
   - `frontend/package.json` aún no instala `react-hook-form`, `@hookform/resolvers` ni `zod`, ni existen primitivos `input`, `label` o `alert` en `src/components/ui/`.
   - `AppRouter` (`src/app/router/app-router.tsx`) redirige `'/'` a `/dashboard`, aunque `PLATFORM_ADMIN` tiene `can(ctx, 'dashboard', 'read') === false` (su ruta inicial válida es `/organizations`). Igualmente, `ForbiddenPage` y `NotFoundPage` enlazan de forma fija a `/dashboard`.
   - `SessionBridge` (`src/app/providers/session-bridge.tsx`) navega a `ROUTE_PATHS.ROOT` (`'/'`) al invalidarse la sesión y aún no está conectado a un coordinador multi-pestaña.
   - `AppTopbar` (`src/components/layout/app-topbar.tsx`) muestra únicamente un bloque estático de contexto de organización y un menú de usuario con enlace a `/profile` (sin selector de organización ni acción de logout).
5. **Guías visuales (`doc/ui/visual-guidelines.md`):**
   - El archivo `doc/ui/references/01-authentication/login-desktop.png` referenciado en las guías aún no existe en el repositorio (`doc/ui/references/01-authentication/` está vacío). Las decisiones textuales vigentes en `doc/ui/visual-guidelines.md` definen para login: pantalla dividida en dos paneles en escritorio (panel izquierdo blanco con logo NexoIT arriba y formulario centrado verticalmente con botón principal azul; panel derecho azul marino con cuadrícula/conexiones de red, oculto en móvil) y prohíben mostrar elementos que sugieran funcionalidades inexistentes en el backend.

## Alcance

**Incluido:**

- Instalación en `frontend/` de `react-hook-form`, `@hookform/resolvers` y `zod` (versiones compatibles con React 19 y TypeScript estricto), más primitivos UI reutilizables en `src/components/ui/` (`input.tsx`, `label.tsx`, `alert.tsx`).
- Ampliación compatible de `ApiError` (`retryAfterSeconds?: number | null`) en `src/api/error-normalizer.ts` para interpretar `Retry-After` en respuestas `429`.
- Coordinador multi-pestaña (`src/api/session-coordinator.ts`) mediante Web Locks API (`navigator.locks`, con comportamiento *fail-closed* cuando no esté disponible) para serializar bajo un mismo lock las cuatro operaciones sobre `nexo_rt` (`login`, `refresh`, `selectOrganization`, `logout`) y `BroadcastChannel` para propagar exclusivamente señales de ciclo de vida sin tokens ni secretos (`SESSION_ESTABLISHED`, `ORGANIZATION_CHANGED`, `LOGOUT`, `SESSION_INVALIDATED`).
- Integración de `refresh-manager.ts` con el Web Lock multi-pestaña manteniendo la garantía *single-flight* intra-pestaña, y extensión de `SessionBridge` para suscribirse a eventos de otras pestañas ejecutando `resetTenantSessionCache`, revalidación/refresh o limpieza y redirección segura.
- Módulo de API de autenticación (`src/features/auth/api/auth-api.ts`) sobre `authClient` y los tipos OpenAPI (`login`, `selectOrganization`, `logout`, `getMe`, `getOrganizations`), coordinando `login`, `selectOrganization` y `logout` bajo el Web Lock compartido sin reentrancia.
- Bootstrap inicial de sesión al montar la aplicación (`useBootstrapSession` / `SessionBootstrapGate`) ejecutando `refreshSession()` coordinado una única vez cuando `status === 'unknown'`, mostrando estado de carga accesible hasta resolver (`authenticated`, `pending_organization` o `unauthenticated` silencioso ante `401`).
- Flujo completo de Login (`/login`, `LoginPage` + `LoginForm`):
  - Diseño split-screen acorde a `doc/ui/visual-guidelines.md` (sin enlaces inexistentes de registro ni recuperación de contraseña).
  - Validación `zod` + `react-hook-form` alineada con `LoginDto`, botón accesible para alternar visibilidad de contraseña, manejo diferenciado de errores (`401`, `429` con mensaje de espera por `Retry-After`, red/timeout/5xx) y preservación segura del destino `?redirect=` validado.
  - Auto-selección transparente cuando un usuario normal recibe `requiresOrganizationSelection: true` y `organizations.length === 1`, cayendo a `/select-organization` solo si esa auto-selección falla.
- Flujo de selección de organización (`/select-organization`, `SelectOrganizationPage`):
  - Tarjeta centrada limpia con identidad del usuario, listado claro de organizaciones (`ScopeBadge` `MSP`/`CLIENT` y rol efectivo), filtro local por nombre/slug cuando haya más de una organización, estado de carga durante rotación, manejo de errores (`404` recargando organizaciones vía `getOrganizations`, `401`, `429`, red/5xx) y botón de cerrar sesión.
- Org Switcher interactivo en `AppTopbar` (activo únicamente cuando `scope !== 'PLATFORM'` y `organizations.length > 1`; indicador estático en el resto de casos):
  - Cambio de organización con Web Lock + `resetTenantSessionCache` (cancelando queries previas antes de aplicar la nueva sesión y limpiando `contextBanner`) + emisión de `ORGANIZATION_CHANGED` por `BroadcastChannel`.
  - Evaluación de la ruta actual tras el cambio: permanece en la ruta actual si el nuevo `PermissionContext` mantiene permiso `read`, o redirige a la ruta inicial por defecto si la ruta actual deja de estar permitida.
- Flujo completo de Logout desde el menú de usuario en `AppTopbar` y desde `/select-organization`:
  - Ejecución idempotente de `POST /api/auth/logout`, `resetTenantSessionCache` + `clearSession()`, limpieza de `contextBanner`, emisión de `LOGOUT` por `BroadcastChannel` y redirección a `/login` (`replace: true`), garantizando limpieza local incluso ante error de red o `5xx`.
- Protección funcional de rutas en `AppRouter` (`PublicOnlyRoute`, `PendingOrganizationRoute`, `ProtectedRoute`, `RequirePermission`), helpers puros de ruta (`sanitizeRedirectPath`, `getDefaultRouteForSession`, `getResourceForPath`) y adaptación dinámica de `'/'`, `ForbiddenPage` y `NotFoundPage` para soportar `PLATFORM_ADMIN` (`/organizations`) y roles tenant (`/dashboard`).
- Pruebas unitarias y de integración en Vitest + Testing Library para todos los flujos nuevos, concurrencia multi-pestaña y verificación manual WCAG 2.2 AA.

**Fuera del alcance (specs futuras):**

- Aceptación de invitaciones públicas y alta/registro de usuarios.
- Recuperación de contraseña (`forgot-password` / `reset-password`), cambio de contraseña y edición de perfil (`/profile` permanece como placeholder protegido por `ProtectedRoute` + `RequirePermission('profile')`).
- Refresh proactivo por timer en segundo plano antes de expirar `expiresIn` (la renovación se realiza en el bootstrap inicial y de forma reactiva ante `401` en `apiClient`).
- Cualquier modificación en `backend/` (controladores, servicios, DTOs, guards, CORS o migraciones).
- Implementación funcional de los módulos operativos (`/dashboard`, `/organizations`, `/users`, `/invitations`, `/assets`, `/tickets`, `/maintenance`, `/audit-logs`), que permanecen en `PlaceholderPage` protegidos por `ProtectedRoute` y `RequirePermission`.

## Decisiones heredadas que no se reabren

- El backend es la única autoridad de autenticación, autorización y derivación de tenant (`(orgId, mspId, role)`). Los guards del frontend gobiernan exclusivamente UX y navegación.
- Ningún token (`accessToken` ni `nexo_rt`) se almacena en `localStorage`, `sessionStorage`, `IndexedDB` ni cookies legibles por JS; tampoco se transmiten JWTs ni secretos por `BroadcastChannel`.
- `src/api/*` mantiene el grafo acíclico definido en SPEC 11: no importa `query-client.ts`, `query-keys.ts`, `app/*`, `components/*` ni `react-router`.
- `react-hook-form` + `zod` validan formularios con tipado estricto (`strict: true`, `noUncheckedIndexedAccess: true`, prohibido `any`).
- Todos los identificadores de código van en inglés; todos los textos visibles, etiquetas accesibles y mensajes de error van en español.
- No se introducen enlaces o botones que impliquen funcionalidades inexistentes en el backend (registro público, recuperación de contraseña, "recordarme" persistente).

## Modelo de datos y contratos del cliente

### 1. Extensión de `ApiError` (`src/api/error-normalizer.ts`)

```ts
export interface ApiError {
  status: number | null;
  message: string;
  messages: string[];
  isNetworkError: boolean;
  isTimeout: boolean;
  isAborted: boolean;
  retryAfterSeconds?: number | null;
}
```

Regla de extracción de `Retry-After`:

- En respuestas HTTP (típicamente `429`), si `error.response.headers` contiene `retry-after` como entero positivo en segundos (ej. `'45'`), `retryAfterSeconds` toma ese entero (`45`); si es una fecha HTTP futura válida, se calcula el delta redondeado hacia arriba en segundos positivos; si está ausente o no es interpretable, queda `null`.
- `isApiError` acepta `retryAfterSeconds === undefined || retryAfterSeconds === null || typeof retryAfterSeconds === 'number'` para mantener retrocompatibilidad total con SPEC 11.

### 2. Eventos de coordinación multi-pestaña (`src/api/session-coordinator.ts`)

```ts
export type AuthBroadcastEvent =
  | {
      type: 'SESSION_ESTABLISHED';
      senderId: string;
      userId: string;
      activeOrganizationId: string | null;
      requiresOrganizationSelection: boolean;
    }
  | {
      type: 'ORGANIZATION_CHANGED';
      senderId: string;
      userId: string;
      organizationId: string;
    }
  | {
      type: 'LOGOUT';
      senderId: string;
    }
  | {
      type: 'SESSION_INVALIDATED';
      senderId: string;
    };
```

Invariantes del contrato de coordinación:

- **Sin secretos en tránsito:** `AuthBroadcastEvent` nunca transporta `accessToken`, refresh tokens, cookies, email ni entidades de negocio.
- **Identificador de pestaña (`senderId`):** generado por módulo en memoria (`crypto.randomUUID()` con fallback seguro); el receptor ignora eventos emitidos por su propio `senderId`.
- **Nombre del canal y del lock:**
  - `BroadcastChannel`: `'nexoit:auth:channel'`.
  - Web Lock compartido para `login`, `refresh`, `selectOrganization` y `logout`: `'nexoit:auth:session-lock'`.

### 3. Rutas y navegación de autenticación (`src/app/router/route-paths.ts` y `route-access.ts`)

```ts
export const ROUTE_PATHS = {
  ROOT: '/',
  LOGIN: '/login',
  SELECT_ORGANIZATION: '/select-organization',
  DASHBOARD: '/dashboard',
  ORGANIZATIONS: '/organizations',
  USERS: '/users',
  INVITATIONS: '/invitations',
  ASSETS: '/assets',
  TICKETS: '/tickets',
  MAINTENANCE: '/maintenance',
  AUDIT_LOGS: '/audit-logs',
  PROFILE: '/profile',
  FORBIDDEN: '/403',
} as const;
```

Helpers puros de rutas (`src/app/router/route-access.ts`):

- `getDefaultRouteForSession(ctx: PermissionContext): string`:
  - `ctx.scope === 'PLATFORM'` → `ROUTE_PATHS.ORGANIZATIONS`.
  - `ctx.scope === 'MSP' || ctx.scope === 'CLIENT'` → `ROUTE_PATHS.DASHBOARD`.
  - `ctx.scope === 'NONE'` → `ROUTE_PATHS.LOGIN`.
- `sanitizeRedirectPath(raw: string | null | undefined): string | null`:
  - Acepta únicamente rutas internas que comiencen exactamente con `'/'` y **no** con `'//'`, sin backslashes (`'\\'`), sin caracteres de control ni esquema externo.
  - Excluye rutas de transición/error para evitar bucles (`ROUTE_PATHS.ROOT`, `ROUTE_PATHS.LOGIN`, `ROUTE_PATHS.SELECT_ORGANIZATION`, `ROUTE_PATHS.FORBIDDEN`).
  - Retorna el `pathname + search + hash` saneado o `null`.
- `getResourceForPath(pathname: string): PermissionResource | null`:
  - Mapea las rutas protegidas (`/dashboard`, `/organizations`, `/users`, `/invitations`, `/assets`, `/tickets`, `/maintenance`, `/audit-logs`, `/profile`) a su `PermissionResource` correspondiente para verificar `can(ctx, resource, 'read')` al cambiar de organización o resolver redirecciones.

### 4. Esquema de validación del formulario de Login (`src/features/auth/schemas/login-schema.ts`)

```ts
export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Ingresá tu correo electrónico')
    .email('Ingresá un correo electrónico válido')
    .transform((value) => value.toLowerCase()),
  password: z
    .string()
    .min(1, 'Ingresá tu contraseña')
    .max(512, 'La contraseña no puede superar los 512 caracteres'),
});
```

Regla crítica: `password` **no** aplica `.trim()` y **no** aplica reglas de `PasswordPolicyService`, manteniendo equivalencia exacta con `LoginDto` del backend.

## Flujos funcionales y comportamiento detallado

### 1. Coordinación multi-pestaña (`src/api/session-coordinator.ts`)

1. **Exclusión mutua compartida sobre `nexo_rt` (`runWithSessionLock`):**
   - Toda operación que crea, rota o revoca la cookie `nexo_rt` (`login`, `refresh`, `selectOrganization` y `logout`) se ejecuta dentro de `runWithSessionLock(fn)` sobre el mismo lock `'nexoit:auth:session-lock'`.
   - Además de serializar rotaciones entre `refresh` y `selectOrganization` (evitando `auth.refresh_reused`), incluir `logout` evita falsos positivos `auth.refresh_reused` cuando un `refresh` concurrente lee el token recién revocado por `logout`, e incluir `login` evita que un `refresh` tardío con `401` (`clearSessionCookie`) borre la cookie `nexo_rt` recién emitida por un `login`.
   - **Regla estricta de no reentrancia:** `navigator.locks.request` **no es reentrante**. Ninguna función ejecutada dentro de `runWithSessionLock` puede invocar otra operación que vuelva a solicitar `'nexoit:auth:session-lock'` (en particular, en `login` con auto-selección de 1 organización, el `login` libera el lock al finalizar `POST /auth/login` antes de invocar `selectOrganization`, o ambas llamadas HTTP comparten una única adquisición explícita del lock sin anidamiento).
   - **Espera acotada y política *fail-closed*:** si `typeof navigator !== 'undefined' && navigator.locks?.request`, adquiere `'nexoit:auth:session-lock'` con timeout acotado configurable para evitar bloqueos indefinidos si una pestaña colgara una petición; si `navigator.locks` no está disponible, **rechaza explícitamente** con un error tipado (`SessionLockError`) sin ejecutar `fn()` ni enviar la petición HTTP sobre `nexo_rt`. En entornos de test (`jsdom`), las pruebas que ejerciten operaciones de sesión proveen un mock explícito de `navigator.locks`.
2. **Sincronización reactiva por `BroadcastChannel` (`subscribeAuthEvents` / `publishAuthEvent`):**
   - Degrada de forma segura a no-op si `typeof BroadcastChannel === 'undefined'`.
   - Los eventos (`SESSION_ESTABLISHED`, `ORGANIZATION_CHANGED`, `LOGOUT`, `SESSION_INVALIDATED`) se publican **exclusivamente después** de completar la operación y liberar el Web Lock, asegurando que las pestañas receptoras encuentren la cookie `nexo_rt` actualizada y el lock libre al reaccionar.
   - En `SessionBridge`:
     - **`LOGOUT` o `SESSION_INVALIDATED`:** si la pestaña no está ya en `unauthenticated`, ejecuta `resetTenantSessionCache` aplicando `clearSession()`, limpia `useUiStore.getState().setContextBanner(null)` y navega a `ROUTE_PATHS.LOGIN` (`replace: true`).
     - **`ORGANIZATION_CHANGED`:** cuando la pestaña receptora está autenticada o en selección pendiente y recibe cambio de organización desde otra pestaña, ejecuta `resetTenantSessionCache` y llama a `refreshSession()` (bajo `runWithSessionLock`, usando la nueva cookie `nexo_rt` ya rotada por la pestaña emisora) para obtener su propio `accessToken` fresco en memoria y el nuevo `activeOrganization`. Al completarse, si la ruta actual no está permitida para el nuevo `PermissionContext`, redirige a `getDefaultRouteForSession(newCtx)`.
     - **`SESSION_ESTABLISHED`:** cuando otra pestaña inicia o establece una sesión, si la pestaña actual está en `unauthenticated` o `pending_organization` ejecuta `refreshSession()` coordinado para sincronizar su estado en memoria y salir de `/login` o `/select-organization` hacia el destino correspondiente; si la pestaña actual ya estaba `authenticated`, reconcilia igualmente identidad, contexto y caché ejecutando `resetTenantSessionCache` (limpiando `contextBanner` y `QueryClient`) junto con `refreshSession()` coordinado y reevaluando la validez de la ruta actual.
3. **Resiliencia en `resetTenantSessionCache`:**
   - Todo cambio de sesión proveniente de otra pestaña o de la propia pestaña pasa por `resetTenantSessionCache` y verifica `isCurrentSessionEpoch` cuando corresponda para descartar efectos tardíos.

### 2. Bootstrap de sesión al montar la app (`useBootstrapSession` + `SessionBootstrapGate`)

1. Al montar la aplicación con `useAuthStore.status === 'unknown'`, `SessionBootstrapGate` dispara **una única vez** (idempotente ante `StrictMode` de React 19 mediante ref o promesa compartida) el bootstrap llamando a `refreshSession()` coordinado.
2. Mientras `status === 'unknown'`:
   - Se renderiza una vista de carga accesible (`role="status"`, `aria-live="polite"`, texto `"Verificando sesión..."`) sin montar las rutas ni disparar flashes de `/login` o `/dashboard`.
3. Resultados posibles del bootstrap:
   - **`200` con `accessToken !== null` y `requiresOrganizationSelection === false`:** `refreshSession()` deja `status = 'authenticated'` (sesión tenant activa o `PLATFORM_ADMIN`); el router evalúa la ruta solicitada con `ProtectedRoute` / `RequirePermission` o redirige desde `/login` / `/` a destino válido.
   - **`200` con `requiresOrganizationSelection === true`:** `refreshSession()` deja `status = 'pending_organization'`; el router dirige a `/select-organization`.
   - **`401` (sin cookie `nexo_rt`, cookie expirada o revocada):** `refreshSession()` deja `status = 'unauthenticated'` de forma silenciosa (sin toast de error en el arranque inicial); el router redirige rutas protegidas a `/login`.
   - **Error transitorio (`isNetworkError`, `isTimeout`, `5xx`, `429`, `403` CSRF):** **no** destruye el estado como `unauthenticated`; muestra pantalla de error de bootstrap recuperable con botón `"Reintentar"` que vuelve a invocar `refreshSession()`, evitando expulsar al usuario por una caída momentánea del backend. *(Nota: durante el bootstrap inicial, `SessionBridge` distingue un `401` durante bootstrap de una invalidación posterior de sesión ya activa para no mostrar toast de "Sesión expirada" cuando el usuario simplemente no tenía cookie previa).*

### 3. Flujo de Login (`/login`)

1. **Layout y UI (`src/features/auth/pages/login-page.tsx` y `components/login-form.tsx`):**
   - Accesible únicamente cuando `status === 'unauthenticated'` (`PublicOnlyRoute`).
   - En escritorio (`lg:`): layout dividido en 2 columnas (`50% / 50%` o proporción equilibrada):
     - Panel izquierdo (`bg-bg-surface`): logotipo/marca `NexoIT` en cabecera, título `"Iniciar sesión"`, subtítulo descriptivo breve, formulario verticalmente centrado con campos `Correo electrónico` (`type="email"`, `autoComplete="email"`) y `Contraseña` (`type="password"` / toggle `"Mostrar contraseña"` / `"Ocultar contraseña"` con `aria-pressed`, `autoComplete="current-password"`), región de alerta de error accesible (`role="alert"`) y botón principal azul de alto contraste `"Ingresar"`.
     - Panel derecho: superficie azul marino (`#0f172a` / patrón SVG sutil de cuadrícula y nodos de red), título y síntesis institucional de NexoIT MSP (`hidden lg:flex`, decorativo `aria-hidden` en el SVG).
   - No incluye enlaces de registro, "olvidé mi contraseña" ni checkbox "recordarme".
2. **Comportamiento al enviar:**
   - Valida con `zodResolver(loginSchema)` en el cliente.
   - Deshabilita envío mientras la mutación está en vuelo (`isPending`), mostrando indicador de carga en el botón (`"Ingresando..."`).
   - Llama a `authApi.login(values)` (`POST /auth/login` vía `authClient`, serializado bajo `runWithSessionLock`).
   - Captura `capturedEpoch = useAuthStore.getState().sessionEpoch` antes de ejecutar y verifica coherencia antes de aplicar efectos.
   - **Éxito `200`:**
     - **Caso `PLATFORM_ADMIN` (`!session.requiresOrganizationSelection && session.accessToken !== null`):** ejecuta `resetTenantSessionCache` aplicando `setSession(session)`, publica `SESSION_ESTABLISHED` en `BroadcastChannel` (una vez liberado el lock) y navega a `sanitizeRedirectPath(...)` (si está permitido para `PLATFORM_ADMIN`) o `ROUTE_PATHS.ORGANIZATIONS` (`replace: true`).
     - **Caso usuario normal con `organizations.length === 1`:** tras completar y liberar el lock de `login`, intenta auto-seleccionar llamando secuencialmente a `authApi.selectOrganization(session.organizations[0].id)` (nueva adquisición de `runWithSessionLock`, sin anidar locks):
       - Si tiene éxito: ejecuta `resetTenantSessionCache` aplicando la sesión activa resultante, publica `SESSION_ESTABLISHED` y navega a `sanitizeRedirectPath(...)` (si el nuevo contexto tiene permiso `read`) o `ROUTE_PATHS.DASHBOARD` (`replace: true`).
       - Si falla la auto-selección: actualiza la sesión pendiente (`setSession(session)`), publica `SESSION_ESTABLISHED` y navega a `/select-organization` mostrando un mensaje claro de error para que el usuario reintente manualmente.
     - **Caso usuario normal con `organizations.length > 1`:** ejecuta `resetTenantSessionCache` aplicando `setSession(session)` (`pending_organization`), publica `SESSION_ESTABLISHED` y navega a `/select-organization` preservando `?redirect=` en la URL o estado de navegación si existía.
   - **Errores en Login:**
     - `401`: muestra alerta inline `"Credenciales inválidas"` sin revelar si el correo existe o si carece de organizaciones.
     - `429`: muestra alerta inline con tiempo de espera si `retryAfterSeconds` está disponible (`"Demasiadas solicitudes. Esperá ${seconds} segundos antes de volver a intentar."`) o mensaje genérico si falta la cabecera, e inicia cooldown local en el botón mientras dura `retryAfterSeconds`.
     - `400`: muestra `apiError.message` del backend.
     - Red / timeout / `5xx`: muestra mensaje claro recuperable (`apiError.message`) sin limpiar los valores ingresados.

### 4. Flujo de selección de organización (`/select-organization`)

1. Accesible únicamente cuando `status === 'pending_organization'` (`PendingOrganizationRoute`).
2. Muestra tarjeta centrada sobre fondo `bg-bg-canvas` con:
   - Marca `NexoIT`, nombre y correo del usuario actual, y botón secundario `"Cerrar sesión"` en la cabecera/pie de tarjeta.
   - Campo de búsqueda local (`"Buscar organización..."`) visible cuando `organizations.length > 5` (o siempre disponible cuando hay `> 1` opciones) para filtrar por `name` o `slug`.
   - Listado de `organizations` ordenadas tal como vienen del backend (`name ASC, id ASC`), mostrando por cada tarjeta/botón: nombre de la organización, `slug` en `.font-code`, `ScopeBadge` (`MSP` vs `CLIENT`) y rol efectivo legible en español (`Administrador MSP`, `Técnico MSP`, `Administrador Cliente`, `Usuario Cliente`).
3. Al seleccionar una organización:
   - Bloquea temporalmente la selección de otras tarjetas mientras la mutación está en curso.
   - Llama a `authApi.selectOrganization(orgId)` (bajo `runWithSessionLock` con `X-CSRF-Protection: 1`).
   - En éxito: tras liberar el lock, ejecuta `resetTenantSessionCache` aplicando `setSession(nextSession)`, limpia `contextBanner`, publica `SESSION_ESTABLISHED` por `BroadcastChannel` y navega al `redirect` validado (si `can(newCtx, resource, 'read')`) o a `getDefaultRouteForSession(newCtx)` (`replace: true`).
   - En `404` (`"Organización no encontrada"`): muestra alerta en español, llama a `authApi.getOrganizations()` para refrescar la lista disponible en `useAuthStore` y permite elegir otra.
   - En `401` (`"Sesión inválida o expirada"`): limpia sesión vía `resetTenantSessionCache`, publica `SESSION_INVALIDATED` y redirige a `/login`.
   - En `429` / `5xx` / red: muestra error inline manteniendo la lista y permitiendo reintentar.

### 5. Cambio de organización activa en `AppTopbar` (`OrgSwitcher`)

1. Reemplaza el bloque estático de organización en `src/components/layout/app-topbar.tsx` por el componente `OrgSwitcher`:
   - Si `scope === 'PLATFORM'` o `organizations.length <= 1`: muestra exactamente el indicador no interactivo (`ScopeBadge` + nombre de organización o `"Administración de Plataforma"`).
   - Si `scope !== 'PLATFORM'` y `organizations.length > 1`: renderiza un `DropdownMenu` accesible con trigger mostrando `ScopeBadge` + nombre de `activeOrganization` + ícono indicador de menú (`aria-label="Cambiar organización activa"`).
   - En el desplegable muestra todas las `organizations` disponibles ordenadas por backend, con `ScopeBadge` (`MSP`/`CLIENT`), nombre, rol efectivo y marca visual/accesible en la organización actualmente activa (`aria-current` o check + deshabilitada para evitar re-selección redundante).
2. Al seleccionar una organización distinta:
   - Captura `capturedEpoch = useAuthStore.getState().sessionEpoch`.
   - Ejecuta `authApi.selectOrganization(targetOrg.id)` bajo `runWithSessionLock`.
   - Verifica si la transición sigue vigente; en éxito (ya liberado el lock) ejecuta `resetTenantSessionCache` (cancela queries en vuelo del tenant saliente, aplica `setSession(nextSession)` con el nuevo `accessToken` y limpia el `QueryClient`), limpia `useUiStore.getState().setContextBanner(null)` y publica `ORGANIZATION_CHANGED` por `BroadcastChannel`.
   - Calcula `newCtx = buildPermissionContext(...)` y evalúa el recurso de la ruta actual (`getResourceForPath(location.pathname)`):
     - Si la ruta actual sigue permitida (`can(newCtx, resource, 'read') === true`) o es `/profile`: permanece en la misma URL para que los componentes montados recarguen limpiamente bajo el nuevo `scopeKey`.
     - Si la ruta actual ya no está permitida (ej. `MSP_ADMIN` estando en `/organizations` o `/users` cambia a una organización `CLIENT`): navega con `replace: true` a `getDefaultRouteForSession(newCtx)` (`/dashboard`).
   - Si falla:
     - Con `401`: dispara flujo de invalidación de sesión (`clearSession` + `SESSION_INVALIDATED` + `/login`).
     - Con `404`: notifica con `toast.error` en español y refresca la lista de organizaciones con `authApi.getOrganizations()`; si la organización activa actual sigue siendo válida, conserva la sesión vigente.
     - Con `403` / `429` / `5xx` / red: muestra `toast.error(apiError.message)` y conserva la organización activa anterior sin vaciar la sesión.

### 6. Flujo de Logout (`useLogout`)

1. Disponible desde el menú de usuario en `AppTopbar` (`"Cerrar sesión"`) y en `SelectOrganizationPage`.
2. Evita doble disparo con estado `isLoggingOut` y muestra feedback de carga inmediato en el control disparador.
3. Secuencia:
   - Ejecuta `authApi.logout()` (`POST /auth/logout` con `X-CSRF-Protection: 1` bajo `runWithSessionLock`) dentro de `try / finally` (best-effort en red y ante expiración de espera del lock: aunque falle con `5xx`/`429`/red/timeout, el bloque `finally` garantiza que el usuario siempre salga de la sesión local del navegador sin quedar bloqueado).
   - En `finally` (una vez liberado o abortado el lock): ejecuta `resetTenantSessionCache` aplicando `clearSession()`, limpia `useUiStore.getState().setContextBanner(null)`, publica `{ type: 'LOGOUT' }` por `BroadcastChannel` y navega a `ROUTE_PATHS.LOGIN` (`replace: true`).

### 7. Guards de rutas y resolución de destinos (`src/app/router/`)

| Guard / Ruta | Condición `status` | Comportamiento |
| --- | --- | --- |
| `SessionBootstrapGate` | `'unknown'` | Muestra pantalla de carga accesible; al fallar por error no-401 muestra recuperación con botón `"Reintentar"`. |
| `PublicOnlyRoute` (`/login`) | `'authenticated'` | Redirige (`replace`) a `redirect` validado (si permitido por RBAC) o a `getDefaultRouteForSession(ctx)`. |
| `PublicOnlyRoute` (`/login`) | `'pending_organization'` | Redirige (`replace`) a `/select-organization` preservando `?redirect=` si existe. |
| `PendingOrganizationRoute` (`/select-organization`) | `'unauthenticated'` | Redirige (`replace`) a `/login`. |
| `PendingOrganizationRoute` (`/select-organization`) | `'authenticated'` | Redirige (`replace`) a `redirect` validado (si permitido) o a `getDefaultRouteForSession(ctx)`. |
| `ProtectedRoute` (`AppShellLayout`) | `'unauthenticated'` | Redirige (`replace`) a `/login?redirect=<encodedPath>` (cuando la ruta original sea sanitizable). |
| `ProtectedRoute` (`AppShellLayout`) | `'pending_organization'` | Redirige (`replace`) a `/select-organization` (preservando `?redirect=` si aplica). |
| `ProtectedRoute` index (`'/'`) | `'authenticated'` | Redirige (`replace`) a `getDefaultRouteForSession(ctx)` (`/organizations` para `PLATFORM_ADMIN`, `/dashboard` para roles tenant). |
| `RequirePermission` (`resource`) | `'authenticated'` | Si `can(ctx, resource, 'read') === false`, renderiza `<ForbiddenPage />` sin redirigir la URL (de modo que si cambia de organización desde el Topbar a una que sí tenga permiso, la vista se habilita automáticamente). |
| `ForbiddenPage` (`403`) y `NotFoundPage` (`404`) | `'authenticated'` | Botón principal apunta a `getDefaultRouteForSession(ctx)` (`/organizations` para `PLATFORM_ADMIN`, `/dashboard` para tenant). |

## Dependencias y configuración

Dependencias a instalar en `frontend/package.json`:

| Paquete | Tipo | Propósito |
| --- | --- | --- |
| `react-hook-form` | `dependency` | Gestión tipada y performante de formularios |
| `@hookform/resolvers` | `dependency` | Integración oficial de esquemas `zod` con `react-hook-form` |
| `zod` | `dependency` | Validación declarativa e inferencia de tipos para formularios |

No se requiere ninguna nueva variable de entorno ni cambios en `backend/`.

## Estructura de archivos

Archivos nuevos o modificados en `frontend/`:

```text
frontend/
├── package.json                                  # Agrega react-hook-form, @hookform/resolvers, zod
└── src/
    ├── api/
    │   ├── error-normalizer.ts                   # Agrega parsing opcional de retryAfterSeconds (429)
    │   ├── error-normalizer.spec.ts              # Tests Retry-After en 429
    │   ├── session-coordinator.ts                # NUEVO: Web Locks + BroadcastChannel sin secretos
    │   ├── session-coordinator.spec.ts           # NUEVO: Tests de lock multi-pestaña y broadcast
    │   ├── refresh-manager.ts                    # Envuelve executeRefresh en runWithSessionLock
    │   └── refresh-manager.spec.ts               # Amplía tests con lock/coordinación
    ├── components/
    │   ├── ui/
    │   │   ├── alert.tsx                         # NUEVO: Primitivo Alert accesible
    │   │   ├── input.tsx                         # NUEVO: Primitivo Input accesible
    │   │   └── label.tsx                         # NUEVO: Primitivo Label accesible
    │   ├── layout/
    │   │   ├── app-topbar.tsx                    # Integra OrgSwitcher y botón Cerrar sesión
    │   │   ├── app-shell.tsx                     # Pasa props de organizations/orgSwitch/logout al Topbar
    │   │   ├── app-shell.spec.tsx                # Actualiza/amplía tests de Topbar (switcher + logout)
    │   │   └── org-switcher.tsx                  # NUEVO: Selector interactivo cuando organizations.length > 1
    │   └── shared/
    │       ├── forbidden-page.tsx                # Enlace dinámico según rol (getDefaultRouteForSession)
    │       └── not-found-page.tsx                # Enlace dinámico según rol (getDefaultRouteForSession)
    ├── features/
    │   └── auth/
    │       ├── api/
    │       │   └── auth-api.ts                   # NUEVO: login, selectOrganization, logout (todos bajo runWithSessionLock), getMe, getOrganizations
    │       ├── components/
    │       │   ├── login-form.tsx                # NUEVO: RHF + Zod + toggle password + errores 401/429
    │       │   └── org-selector-list.tsx         # NUEVO: Listado filtrable con ScopeBadge y rol legible
    │       ├── hooks/
    │       │   ├── use-bootstrap-session.ts      # NUEVO: Bootstrap único al montar con manejo de error recuperable
    │       │   └── use-logout.ts                 # NUEVO: Flujo de logout coordinado
    │       ├── pages/
    │       │   ├── login-page.tsx                # NUEVO: Layout split-screen según visual-guidelines.md
    │       │   └── select-organization-page.tsx  # NUEVO: Tarjeta centrada limpia + logout
    │       ├── schemas/
    │       │   └── login-schema.ts               # NUEVO: Esquema Zod alineado con LoginDto
    │       └── __tests__/
    │           ├── login-page.spec.tsx           # NUEVO: Validación, 401, 429, PLATFORM_ADMIN, auto-select 1 org, multi-org
    │           ├── select-organization-page.spec.tsx # NUEVO: Selección, filtro, 404, 401, logout
    │           └── org-switcher.spec.tsx         # NUEVO: Cambio de org en Topbar, limpieza caché, redirección por RBAC
    └── app/
        ├── layouts/
        │   └── app-shell-layout.tsx              # Conecta OrgSwitcher y Logout con AppShell
        ├── providers/
        │   ├── app-providers.tsx                 # Integra SessionBootstrapGate
        │   ├── session-bootstrap-gate.tsx        # NUEVO: Gate inicial mientras status === 'unknown'
        │   └── session-bridge.tsx                # Conecta BroadcastChannel + refresh-manager + navegación a /login
        └── router/
            ├── route-paths.ts                    # Agrega LOGIN y SELECT_ORGANIZATION
            ├── route-access.ts                   # NUEVO: sanitizeRedirectPath, getDefaultRouteForSession, getResourceForPath
            ├── route-guards.tsx                  # NUEVO: PublicOnlyRoute, PendingOrganizationRoute, ProtectedRoute, RequirePermission
            ├── app-router.tsx                    # Cablea rutas públicas, pendientes y protegidas por RBAC
            └── app-router.spec.tsx               # NUEVO: Tests de matriz de guards, redirect y PLATFORM_ADMIN
```

## Plan de implementación

Cada paso deja el proyecto `frontend/` compilable, formateado y con sus pruebas ejecutables:

1. **Bloque 1 — Dependencias de formularios, primitivos UI y `Retry-After` en `ApiError`:**
   - Instalar `react-hook-form`, `@hookform/resolvers` y `zod` en `frontend/`.
   - Agregar `src/components/ui/input.tsx`, `src/components/ui/label.tsx` y `src/components/ui/alert.tsx` coherentes con Tailwind v4 y accesibilidad `:focus-visible`.
   - Ampliar `src/api/error-normalizer.ts` para parsear opcionalmente `Retry-After` (`retryAfterSeconds`) en `429` y ampliar `error-normalizer.spec.ts`.
   - Verificación: `npx tsc --noEmit`, `npm run lint`, `npm run test`.
2. **Bloque 2 — Coordinador multi-pestaña (`Web Locks` + `BroadcastChannel`) e integración con `refresh-manager`:**
   - Implementar `src/api/session-coordinator.ts` (`runWithSessionLock`, `publishAuthEvent`, `subscribeAuthEvents`, `getCoordinatorTabId`) con espera acotada y sin transmitir tokens ni secretos.
   - Integrar `runWithSessionLock` en `src/api/refresh-manager.ts` manteniendo la serialización *single-flight* intra-pestaña.
   - Crear `src/api/session-coordinator.spec.ts` verificando serialización bajo lock simulado, ausencia de deadlock ante llamadas secuenciales, espera acotada, rechazo explícito *fail-closed* sin `navigator.locks` (sin ejecutar la función ni enviar HTTP), filtrado de eventos propios (`senderId`) y ausencia de tokens en los payloads emitidos.
   - Verificación: `npx tsc --noEmit`, `npm run test`.
3. **Bloque 3 — Capa `auth-api.ts`, bootstrap de sesión y actualización de `SessionBridge`:**
   - Implementar `src/features/auth/api/auth-api.ts` (`login`, `selectOrganization` y `logout` bajo `runWithSessionLock`, más `getMe` y `getOrganizations`).
   - Implementar `src/features/auth/hooks/use-bootstrap-session.ts` y `src/app/providers/session-bootstrap-gate.tsx`.
   - Actualizar `src/app/providers/session-bridge.tsx` para suscribirse a eventos `LOGOUT`, `SESSION_INVALIDATED`, `ORGANIZATION_CHANGED` y `SESSION_ESTABLISHED` de `session-coordinator.ts`, redirigiendo a `ROUTE_PATHS.LOGIN` ante invalidación y revalidando rutas ante cambio de organización.
   - Verificación: `npx tsc --noEmit`, `npm run test`.
4. **Bloque 4 — Flujo de Login (`/login`) con auto-selección de organización única:**
   - Implementar `login-schema.ts`, `login-form.tsx` y `login-page.tsx` con diseño split-screen (`visual-guidelines.md`), toggle de visibilidad de contraseña, manejo de errores `401`/`429`/`400`/red y auto-selección transparente cuando `organizations.length === 1`.
   - Crear `src/features/auth/__tests__/login-page.spec.tsx`.
   - Verificación: `npx tsc --noEmit`, `npm run test`.
5. **Bloque 5 — Flujo de Selección de organización (`/select-organization`):**
   - Implementar `org-selector-list.tsx` (búsqueda local, `ScopeBadge`, rol efectivo en español) y `select-organization-page.tsx` (tarjeta centrada limpia, manejo de `404` refrescando lista, `401`, `429`/red y botón de cerrar sesión).
   - Crear `src/features/auth/__tests__/select-organization-page.spec.tsx`.
   - Verificación: `npx tsc --noEmit`, `npm run test`.
6. **Bloque 6 — `OrgSwitcher` en `AppTopbar` y flujo de Logout (`use-logout.ts`):**
   - Implementar `src/features/auth/hooks/use-logout.ts` y `src/components/layout/org-switcher.tsx`.
   - Actualizar `app-topbar.tsx`, `app-shell.tsx` y `app-shell-layout.tsx` para conectar el switcher condicional (`organizations.length > 1`) y la acción `"Cerrar sesión"` en el menú de usuario.
   - Crear `src/features/auth/__tests__/org-switcher.spec.tsx` y actualizar `app-shell.spec.tsx`.
   - Verificación: `npx tsc --noEmit`, `npm run test`.
7. **Bloque 7 — Guards de ruta, RBAC y rutas públicas/protegidas en `AppRouter`:**
   - Actualizar `route-paths.ts`, implementar `route-access.ts` (`sanitizeRedirectPath`, `getDefaultRouteForSession`, `getResourceForPath`) y `route-guards.tsx` (`PublicOnlyRoute`, `PendingOrganizationRoute`, `ProtectedRoute`, `RequirePermission`).
   - Actualizar `app-router.tsx`, `forbidden-page.tsx` y `not-found-page.tsx` para soportar rutas por rol (`PLATFORM_ADMIN` → `/organizations`, tenant → `/dashboard`).
   - Crear `src/app/router/app-router.spec.tsx` cubriendo todos los estados de sesión, matriz RBAC de rutas, sanitización de `redirect` (bloqueo de open-redirect `//evil.com`, `https://...`) y comportamiento de `PLATFORM_ADMIN` en `'/'`.
   - Verificación: `npx tsc --noEmit`, `npm run test`.
8. **Bloque 8 — Verificación integral, accesibilidad WCAG 2.2 AA y documentación:**
   - Ejecutar `npx tsc --noEmit`, `npm run lint`, `npm run format:check`, `npm run test` y `npm run build` en `frontend/`.
   - Ejecutar verificación manual WCAG 2.2 AA en `/login`, `/select-organization` y `OrgSwitcher` (contraste AA, etiquetas `label`, `aria-invalid` / `aria-describedby`, `role="alert"`, navegación por teclado `Tab`/`Shift+Tab`/`Enter`/`Escape` y focos visibles en desktop y mobile).
   - Confirmar que `backend/` no sufrió modificaciones y actualizar el roadmap de `README.md` reflejando la finalización de SPEC 12.

## Criterios de aceptación

- [x] **AC-01:** `frontend/package.json` incluye `react-hook-form`, `@hookform/resolvers` y `zod`; no existen usos de `any` en `frontend/src/`.
- [x] **AC-02:** Al montar la aplicación en estado `unknown`, `SessionBootstrapGate` ejecuta exactamente un `refreshSession()` coordinado (incluso bajo `React.StrictMode`), resolviendo `authenticated`, `pending_organization` o `unauthenticated` silencioso ante `401`, y mostrando recuperación con reintento ante errores de red/`5xx`/`429`/`403`.
- [x] **AC-03:** `session-coordinator.ts` serializa `login`, `refresh`, `selectOrganization` y `logout` mediante un único Web Lock compartido (`'nexoit:auth:session-lock'` vía `navigator.locks`, con espera acotada, rechazo explícito *fail-closed* si `navigator.locks` no está disponible y sin llamadas anidadas reentrantes) y sincroniza eventos entre pestañas por `BroadcastChannel` tras liberar el lock sin incluir jamás `accessToken`, `nexo_rt` ni credenciales en los mensajes.
- [x] **AC-04:** Ante dos pestañas ejecutando concurrentemente `login`, `refresh`, `selectOrganization` o `logout`, las operaciones se serializan ordenadamente bajo el mismo lock sin provocar `auth.refresh_reused` ni sobrescritura/borrado cruzado de `nexo_rt`; ante `LOGOUT` o `ORGANIZATION_CHANGED` en una pestaña, las demás pestañas purgan su caché mediante `resetTenantSessionCache` y sincronizan su estado o redirigen a `/login`.
- [x] **AC-05:** `/login` renderiza el diseño split-screen en escritorio y columna única en móvil, valida con `react-hook-form` + `zod` sin recortar ni aplicar políticas de complejidad sobre la contraseña, ofrece toggle accesible de visibilidad de contraseña y no muestra enlaces de registro ni de recuperación de contraseña.
- [x] **AC-06:** En `/login`, un `401` muestra `"Credenciales inválidas"` sin fuga de información y un `429` muestra mensaje de límite temporal aprovechando `Retry-After` cuando esté disponible.
- [x] **AC-07:** Tras un `login` exitoso: `PLATFORM_ADMIN` accede directamente a `/organizations` (o `redirect` permitido); un usuario normal con `organizations.length === 1` auto-selecciona su organización transparente y entra a `/dashboard` (o `redirect` permitido), cayendo a `/select-organization` solo si falla la auto-selección; y un usuario con `organizations.length > 1` navega a `/select-organization`.
- [x] **AC-08:** `/select-organization` muestra las organizaciones seleccionables con `ScopeBadge` (`MSP`/`CLIENT`), rol efectivo en español, filtro local cuando corresponde, botón de `"Cerrar sesión"` y manejo de `404` refrescando la lista mediante `GET /auth/organizations`.
- [x] **AC-09:** `OrgSwitcher` en `AppTopbar` es interactivo exclusivamente cuando `scope !== 'PLATFORM'` y `organizations.length > 1`; al cambiar de organización ejecuta `selectOrganization` bajo lock + `resetTenantSessionCache`, limpia `contextBanner`, difunde `ORGANIZATION_CHANGED`, permanece en la ruta actual si el nuevo rol tiene permiso `read` o redirige a `/dashboard` si deja de tenerlo.
- [x] **AC-10:** La acción `"Cerrar sesión"` ejecuta `POST /auth/logout` con `X-CSRF-Protection: 1` bajo `runWithSessionLock`, limpia caché/store local en `finally` incluso ante fallo de red/`5xx`/timeout de lock, difunde `LOGOUT` a otras pestañas tras liberar el lock y redirige a `/login`.
- [x] **AC-11:** `AppRouter` aplica `PublicOnlyRoute`, `PendingOrganizationRoute`, `ProtectedRoute` y `RequirePermission`: redirige sesiones no autenticadas a `/login?redirect=...` validando contra open-redirect (`sanitizeRedirectPath`), redirige `'/'` a `/organizations` para `PLATFORM_ADMIN` o `/dashboard` para roles tenant, y muestra `ForbiddenPage` cuando un usuario autenticado carece de permiso `read` para una ruta.
- [x] **AC-12:** Verificación automatizada (`npx tsc --noEmit`, `npm run lint`, `npm run format:check`, `npm run test`, `npm run build` en `frontend/`) y verificación manual WCAG 2.2 AA en `/login`, `/select-organization` y `OrgSwitcher` finalizan aprobadas sin cambios en `backend/`.

## Decisiones tomadas y descartadas

- **Sí:** Web Locks API (`navigator.locks`, con espera acotada y comportamiento *fail-closed* cuando no está disponible) compartiendo un único lock (`'nexoit:auth:session-lock'`) entre `login`, `refresh`, `selectOrganization` y `logout`, más `BroadcastChannel` únicamente con señales de ciclo de vida sin tokens emitidas tras liberar el lock. Evita `auth.refresh_reused` en backend (incluidos falsos positivos por carrera `refresh` vs `logout`) y evita que un `refresh` tardío con `401` (`clearSessionCookie`) borre la cookie recién emitida por un `login`, sin exponer JWTs fuera de la memoria de cada pestaña ni permitir peticiones sin exclusión mutua.
- **No:** Limitar el Web Lock solo a `refresh`/`selectOrganization`, anidar locks en auto-selección (provocaría deadlock por no reentrancia de `navigator.locks`), o compartir `SessionResponse`/`accessToken` por `BroadcastChannel` o `localStorage`.
- **Sí:** Bootstrap directo con `refreshSession()` coordinado al montar la app. Resuelve los tres estados posibles y entrega `accessToken` en 1 sola petición HTTP (ya que `GET /api/auth/me` del backend retorna `accessToken: null`).
- **No:** Llamar primero a `GET /api/auth/me` y luego a `POST /api/auth/refresh`. Duplicaría la latencia de arranque en cada recarga para sesiones activas y de plataforma.
- **Sí:** Auto-seleccionar automáticamente cuando el login devuelve `organizations.length === 1`, cayendo a `/select-organization` únicamente si falla. Mejora la experiencia de usuarios pertenecientes a una sola organización sin modificar el contrato del backend.
- **No:** Forzar siempre la pantalla `/select-organization` con 1 única organización. Agrega un paso manual innecesario en cada inicio de sesión.
- **Sí:** Permanecer en la ruta actual al cambiar de organización desde el Topbar si el nuevo ámbito mantiene permiso `read`, o redirigir a `/dashboard` si deja de tenerlo; y preservar `redirect` interno validado tras login. Permite cambiar de cliente mientras se trabaja en `/tickets` o `/assets` sin perder contexto y evita `403` accidentales al pasar de `MSP` a `CLIENT` desde `/organizations` o `/users`.
- **No:** Redirigir siempre a `/dashboard` o mostrar `/403` fijo a `PLATFORM_ADMIN` al entrar en `'/'`.
- **Sí:** Bootstrap + refresh reactivo ante `401` en `apiClient` sin timer periódico en background. Evita consumo innecesario de cuota `refresh` (`30/60s`) y actividad en pestañas inactivas.
- **No:** Timer proactivo en background. Complejidad adicional y mayor tráfico de rotación en pestañas abiertas sin uso.
- **Sí:** `OrgSwitcher` interactivo en `AppTopbar` exclusivamente cuando `organizations.length > 1` (indicador estático para 1 organización o `PLATFORM_ADMIN`). Evita menús vacíos o sin acción real.
- **No:** Mostrar dropdown interactivo para una sola organización.
- **Sí:** Layout split-screen en `/login` acorde a `doc/ui/visual-guidelines.md` con `react-hook-form` + `zod` + `@hookform/resolvers`, y tarjeta centrada limpia en `/select-organization`.

## Riesgos y limitaciones

| Riesgo | Mitigación |
| --- | --- |
| Revocación de familia (`auth.refresh_reused`) o pérdida de `nexo_rt` por carreras entre `login`, `refresh`, `select` y `logout` en distintas pestañas | Serializar las cuatro operaciones bajo el Web Lock compartido `'nexoit:auth:session-lock'` además del *single-flight* intra-pestaña, sin llamadas anidadas reentrantes y con espera acotada. |
| Navegador o contexto no seguro sin soporte de `navigator.locks` | Comportamiento *fail-closed* en `session-coordinator.ts`: rechaza explícitamente la operación antes de ejecutar peticiones sobre `nexo_rt` para impedir revocaciones por carreras multi-pestaña (los tests `jsdom` proveen un mock explícito de `navigator.locks`). |
| Entornos sin soporte de `BroadcastChannel` (`jsdom` o navegadores antiguos) | Degradación segura a no-op en `publishAuthEvent` / `subscribeAuthEvents` sin afectar la atomicidad sobre `nexo_rt` garantizada por el Web Lock. |
| Límite de rate limiting de `refresh` (`30/60s` por IP) ante decenas de pestañas recargadas a la vez | El Web Lock serializa las llamadas y `refresh-manager.ts` conserva la sesión ante `429` sin expulsar al usuario; el usuario puede reintentar en segundos. |
| Open-redirect vía query `?redirect=` manipulada | `sanitizeRedirectPath` exige ruta relativa interna que empiece por `'/'` único, sin `'\\'`, sin esquema externo y fuera de `/login`, `/select-organization` y `/403`. |
| Cabecera `Retry-After` ausente en respuestas `429` cross-origin | `retryAfterSeconds` es opcional/nullable en `ApiError` y la UI degrada al mensaje genérico en español cuando no está disponible. |
| Usuario `PLATFORM_ADMIN` redirigido a `/dashboard` recibe `403` | `getDefaultRouteForSession` resuelve `/organizations` para `PLATFORM_ADMIN` en `'/'`, redirecciones post-login, `ForbiddenPage` y `NotFoundPage`. |

## Documentación a actualizar durante la implementación

> Esta actualización corresponde **exclusivamente al último bloque durante la ejecución de `/spec-impl`**, no a la redacción de esta SPEC.

- `README.md`: actualizar la sección **Estado del roadmap (Frontend)** indicando la implementación de **SPEC 12** (login, bootstrap y renovación de sesión, selección/cambio de organización, logout, guards de rutas con RBAC y coordinación multi-pestaña).

## Lo que **no** está en esta spec

- Aceptación de invitaciones públicas (`/invitations/accept`), registro de usuarios, recuperación o cambio de contraseña y edición de perfil.
- Refresh proactivo automático por temporizador en background.
- Cualquier modificación de código, DTOs, guards o configuración en `backend/`.
- Implementación funcional de Dashboard, Organizaciones, Usuarios, Invitaciones, Inventario, Tickets, Mantenimiento o Auditoría (SPECs 13–19).
