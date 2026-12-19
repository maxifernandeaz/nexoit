# SPEC 20 — Módulo de perfil de usuario (`/profile`)

> **Estado:** Approved
> **Depende de:** SPEC 01, SPEC 03, SPEC 05, SPEC 11, SPEC 12
> **Fecha:** 2026-12-18
> **Objetivo:** Implementar en `frontend/` la vista `/profile` sobre `GET /api/auth/me`, `PATCH /api/users/me` y `PATCH /api/users/me/password` para consultar datos de cuenta y contexto de organización, editar el nombre completo y cambiar la contraseña cerrando la sesión activa tras el cambio.

## Historial de cambios

- **v1 (2026-12-18):** Versión inicial en estado `Draft`, derivada de la inspección directa del backend (`backend/src/modules/users/`, `backend/src/modules/auth/`), el esquema OpenAPI (`frontend/src/api/generated/openapi.ts`), el cliente HTTP y el store de sesión del frontend.
- **v2 (2026-12-19):** Refinamiento documental en estado `Draft`: precisión de la distinción `401` en `apiClient`, salvaguardas de `syncProfileSession`, reutilización sin duplicación de `useLogout` / `SessionBridge`, matriz de pruebas de equivalencia con `PasswordPolicyService` y ampliación de criterios de aceptación.

## Por qué existe esta spec

El menú de usuario en `frontend/src/components/layout/app-topbar.tsx` enlaza a `/profile` y `frontend/src/permissions/permissions.ts` ya habilita `can(ctx, 'profile', 'read')` para todos los roles autenticados, pero `frontend/src/app/router/app-router.tsx` sigue mostrando `PlaceholderPage`. Además, el backend ya implementa `PATCH /api/users/me` y `PATCH /api/users/me/password` junto a `GET /api/auth/me`, pero con reglas específicas de seguridad (sin `GET /api/users/me`, `email` inmutable, política estricta de contraseña sin `trim`, invalidación global de sesiones al cambiar contraseña y restricción de acceso a `GET /api/organizations/:id`) que requieren alineación explícita en el frontend antes de implementar.

### Contratos reales verificados en el backend

- **Consulta de sesión y perfil (`backend/src/modules/auth/auth.controller.ts`, `auth.service.ts`, `session-response.dto.ts`):**
  - No existe `GET /api/users/me`.
  - `GET /api/auth/me` (`AuthController_getMe`, autenticado vía cookie `nexo_rt` con `SessionCookieGuard`) retorna `SessionResponseDto`:
    - `user`: `{ id, email, fullName, platformRole }`. No incluye `createdAt`, `updatedAt`, `isActive` ni `sessionVersion`.
    - `activeOrganization`: `OrganizationOptionDto | null` (`{ id, name, slug, type, mspId, role }`). No incluye `status` ni fechas de auditoría. Es `null` para `PLATFORM_ADMIN` o sesiones pendientes.
    - `organizations`: `OrganizationOptionDto[]` ordenado por nombre e `id` (`[]` para `PLATFORM_ADMIN`).
    - `accessToken: null`, `expiresIn: null`, `tokenType: null`, `requiresOrganizationSelection: boolean`.
- **Actualización de datos personales (`backend/src/modules/users/users.controller.ts`, `users.service.ts`, `dto/update-profile.dto.ts`):**
  - `PATCH /api/users/me` (`UsersController_updateMe`, protegido por `JwtAuthGuard` y `TenantContextGuard`).
  - Disponible para todo usuario autenticado con sesión activa (incluidos `PLATFORM_ADMIN`, `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER` en ámbito `PLATFORM`, `MSP` o `CLIENT`).
  - Entrada `UpdateProfileDto`: únicamente `fullName: string` (con `.trim()` en backend, longitud `2..120`, sin caracteres de control `/^[^\p{Cc}]+$/u`). `ValidationPipe` con `forbidNonWhitelisted: true` rechaza cualquier otro campo con `400`.
  - Si `fullName` normalizado coincide con el valor actual, responde `200` en modo no-op sin generar auditoría. Si cambia, registra `user.profile_updated` y retorna `UpdateProfileResponseDto` (`{ id, email, fullName, platformRole, updatedAt }`) sin invalidar tokens ni incrementar `sessionVersion`.
- **Cambio de contraseña (`backend/src/modules/users/users.controller.ts`, `users.service.ts`, `dto/change-password.dto.ts`, `backend/src/modules/auth/password-policy.service.ts`):**
  - `PATCH /api/users/me/password` (`UsersController_changeMyPassword`, protegido por `JwtAuthGuard` y `TenantContextGuard`).
  - Disponible para todo usuario autenticado con sesión activa en todos los ámbitos (`PLATFORM`, `MSP` y `CLIENT`).
  - Entrada `ChangePasswordDto`: `{ currentPassword: string, newPassword: string }`, **sin `trim`** (se preservan espacios iniciales y finales) y con `@MinLength(1)`.
  - Reglas y respuestas verificadas:
    - `401 Unauthorized` (`"Contraseña actual incorrecta"`) si `currentPassword` no coincide con el hash almacenado; registra auditoría `user.password_change_failed`.
    - `400 Bad Request` si `newPassword === currentPassword` (`"La nueva contraseña debe ser distinta a la contraseña actual"`).
    - `400 Bad Request` con arreglo de mensajes si `newPassword` incumple `PasswordPolicyService`: mínimo `12` puntos de código Unicode, máximo `72` bytes UTF-8, al menos `3` de `4` clases (`mayúsculas`, `minúsculas`, `dígitos`, `símbolos`), sin contener el correo completo ni su parte local (`>= 3` caracteres, case-insensitive) ni tokens de `fullName` separados por `[\s,.-]+` (`>= 3` caracteres, case-insensitive).
    - `409 Conflict` si el estado de la cuenta cambió concurrentemente durante la operación.
    - `200 OK` (`{ message: 'Contraseña actualizada correctamente' }`): incrementa `sessionVersion`, revoca **todas** las familias de `RefreshToken` activas del usuario (invalidando inmediatamente todos los access tokens y refresh cookies en todas las sesiones/pestañas) y registra `user.password_changed`. No re-emite tokens ni cookie.
- **Restricciones de roles y organizaciones:**
  - `GET /api/organizations/:id` está restringido por `OrganizationAccessGuard` exclusivamente a `PLATFORM_ADMIN` y `MSP_ADMIN` en sesión `MSP` (`403` para `MSP_ADMIN` en sesión `CLIENT`, `MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER`), por lo que el módulo de perfil no debe consultar `/api/organizations`.
  - No existen endpoints para auto-modificar `email`, rol, membership o eliminar la propia cuenta (`CANNOT_SELF_MODIFY_MEMBERSHIP_MESSAGE`, `CANNOT_SELF_DELETE_MESSAGE`).

## Alcance

**Incluido:**

- Re-exportar en `frontend/src/api/generated/index.ts` los contratos de perfil existentes en `openapi.ts`: `UpdateProfileRequest`, `UpdateProfileResponse` y `ChangePasswordRequest` (sin modificar `openapi.ts`).
- Ajustar `frontend/src/api/client.ts` para distinguir el `401` funcional del `401` por access token vencido: únicamente cuando la petición original tenga método `PATCH`, ruta normalizada exacta `/users/me/password` y el cuerpo de la respuesta HTTP original (`error.response?.data`) contenga `message === 'Contraseña actual incorrecta'`, omitir `refreshSession()` y rechazar directamente el error normalizado; cualquier otro `401` (incluido un `401` por token expirado o inválido en `PATCH /users/me/password`) conserva exactamente el comportamiento actual de refresh y reintento único.
- Agregar en `frontend/src/stores/auth.store.ts` acciones seguras (`updateUserProfile` y `syncProfileSession`) para actualizar `user` (y `organizations` en `syncProfileSession`) sin cambiar el contexto de organización activa ni ejecutar transiciones de sesión, preservando intactos `status`, `accessToken`, `expiresIn`, `sessionEpoch` y `activeOrganization`, y descartando la sincronización si la respuesta corresponde a selección de organización pendiente o a un usuario diferente.
- Crear la capa HTTP `frontend/src/features/profile/api/profile-api.ts` con `getProfileSession()` (`GET /api/auth/me` vía `authApi.getMe()`), `updateProfile(payload)` (`PATCH /api/users/me`) y `changePassword(payload)` (`PATCH /api/users/me/password`).
- Crear los esquemas Zod en `frontend/src/features/profile/schemas/profile-schema.ts`:
  - `updateProfileSchema` para `fullName` (`trim()`, 2..120 caracteres, sin caracteres de control).
  - `createChangePasswordSchema(context)` replicando las reglas de `PasswordPolicyService` (sin `trim`), más confirmación local `confirmNewPassword` (no enviada al backend), manteniendo al backend como autoridad definitiva de validación.
- Crear los hooks en `frontend/src/features/profile/hooks/use-profile.ts`:
  - `useProfileSession()` leyendo el estado inicial desde `useAuthStore` y sincronizando en segundo plano mediante TanStack Query (`queryKeys.profile.detail(scopeKey)`), manteniendo visible la UI con el estado actual de sesión si el store ya tiene datos.
  - `useUpdateProfile()` consumiendo `PATCH /api/users/me`, actualizando `useAuthStore` y `queryKeys.profile.detail(scopeKey)`, y mostrando feedback en español.
  - `useChangePassword()` consumiendo `PATCH /api/users/me/password`; al recibir `200`, muestra `toast.success` informando el cierre de sesión y reutiliza directamente el flujo de `useLogout()` (`frontend/src/features/auth/hooks/use-logout.ts`) para ejecutar una única limpieza idempotente (`authApi.logout()` best-effort que limpia la cookie `nexo_rt`, `resetTenantSessionCache` con `clearSession()` y `setContextBanner(null)`, `publishAuthEvent({ type: 'LOGOUT' })` hacia otras pestañas vía `SessionBridge`, y redirección a `ROUTE_PATHS.LOGIN`), sin duplicar limpiezas ni eventos.
- Crear los componentes de interfaz en `frontend/src/features/profile/components/` siguiendo `doc/ui/visual-guidelines.md`:
  - `profile-details-card.tsx`: resumen de identidad (`email` en solo lectura, rol/ámbito actual, `id` discreto opcional o badge) y formulario de edición de `fullName` con estado de carga, detección de cambios y manejo de errores.
  - `change-password-card.tsx`: formulario con `currentPassword`, `newPassword`, `confirmNewPassword`, botones accesibles para mostrar/ocultar cada campo, lista visible de requisitos de contraseña, aviso previo de cierre de todas las sesiones activas tras guardar y presentación diferenciada de errores `401`, `400` (`error.messages`), `409` y `429`.
  - `profile-organization-card.tsx`: tarjeta de solo lectura adaptada por ámbito:
    - En `PLATFORM` (`PLATFORM_ADMIN`): muestra ámbito `Plataforma` y rol `Administrador de Plataforma`, indicando que la cuenta opera sin organización tenant asociada.
    - En `MSP` y `CLIENT`: muestra la organización activa (`name`, `slug`, `ScopeBadge` de tipo `MSP`/`CLIENT` y rol efectivo) y el listado de solo lectura de organizaciones disponibles (`organizations`), destacando la activa y señalando que el cambio de contexto se realiza desde el selector del encabezado.
- Crear `frontend/src/features/profile/pages/profile-page.tsx` con `<PageHeader title="Mi perfil" ... />`, manejo explícito de error recuperable en la sincronización de `/auth/me` (botón `Reintentar`) y diseño responsive consistente con el sistema.
- Conectar `ProfilePage` en `frontend/src/app/router/app-router.tsx` reemplazando `PlaceholderPage` dentro de `<RequirePermission resource="profile">`.
- Cubrir la implementación con pruebas unitarias e integración (`client.spec.ts`, `auth.store.spec.ts`, `profile-api.spec.ts`, `profile-schema.spec.ts`, `use-profile.spec.tsx`, `profile-page.spec.tsx` y `app-router.spec.tsx`) y verificar `typecheck`, `lint`, `test` y `build`.

**Fuera del alcance (specs futuras):**

- Cualquier modificación en `backend/` o edición manual/regeneración de `frontend/src/api/generated/openapi.ts`.
- Instalación de dependencias npm adicionales.
- Creación de `GET /api/users/me` o visualización de campos inexistentes en `SessionResponse` (`createdAt` del usuario, `isActive`, `status` de organización, último acceso).
- Edición de `email`, foto/avatar, teléfono, cargo, idioma, zona horaria o preferencias de tema/notificaciones.
- Recuperación de contraseña olvidada, autenticación multifactor (MFA/2FA), listado o cierre selectivo de sesiones/dispositivos activos.
- Auto-modificación de rol, membership o eliminación de la propia cuenta.
- Selector interactivo para cambiar de organización activa dentro de `/profile` o consultas a `GET /api/organizations/:id`.

## Modelo de datos y contratos del cliente

Esta spec no introduce entidades ni endpoints nuevos en el backend; reutiliza `SessionResponseDto`, `UpdateProfileDto`, `UpdateProfileResponseDto` y `ChangePasswordDto` ya definidos en `frontend/src/api/generated/openapi.ts`.

### 1. Re-exports OpenAPI (`frontend/src/api/generated/index.ts`)

```ts
// Perfil propio (SPEC 20)
export type UpdateProfileRequest = RawSchemas['UpdateProfileDto'];
export type UpdateProfileResponse = RawSchemas['UpdateProfileResponseDto'];
export type ChangePasswordRequest = RawSchemas['ChangePasswordDto'];
```

### 2. Tipos y contratos del módulo (`frontend/src/features/profile/`)

```ts
// api/profile-api.ts
export interface ChangePasswordResponse {
  message: string;
}

profileApi.getProfileSession(): Promise<SessionResponse>;
profileApi.updateProfile(payload: UpdateProfileRequest): Promise<UpdateProfileResponse>;
profileApi.changePassword(payload: ChangePasswordRequest): Promise<ChangePasswordResponse>;
```

```ts
// schemas/profile-schema.ts
export interface UpdateProfileFormValues {
  fullName: string;
}

export interface ChangePasswordFormValues {
  currentPassword: string;
  newPassword: string;
  confirmNewPassword: string;
}
```

### 3. Sincronización segura en `useAuthStore` (`frontend/src/stores/auth.store.ts`)

- `updateUserProfile(profile: Pick<UserSummary, 'id' | 'email' | 'fullName' | 'platformRole'>): void`
  - Actualiza únicamente `state.user` cuando `state.status === 'authenticated'` y `state.user?.id === profile.id` (sin cambiar `platformRole`, `activeOrganization`, `status`, `accessToken`, `expiresIn` ni `sessionEpoch`).
- `syncProfileSession(session: SessionResponse): void`
  - No puede cambiar el contexto de organización activa ni ejecutar transiciones de sesión.
  - Descarta la sincronización sin modificar el estado cuando:
    - `state.status !== 'authenticated'` o `state.user === null`;
    - `session.requiresOrganizationSelection === true`;
    - `session.user.id !== state.user.id` o `session.user.platformRole !== state.user.platformRole` (usuario diferente o cambio de rol de plataforma);
    - el ámbito/organización activa reportado difiere del contexto actual (`(session.activeOrganization?.id ?? null) !== (state.activeOrganization?.id ?? null)` o `(session.activeOrganization?.role ?? null) !== (state.activeOrganization?.role ?? null)`).
  - Si supera todas las guardas, actualiza únicamente `user` y `organizations`, preservando intactos `status`, `accessToken`, `expiresIn`, `sessionEpoch` y `activeOrganization` (ignorando el `accessToken: null` propio de `GET /api/auth/me`).

### 4. Reglas de validación en cliente (`profile-schema.ts`)

> El backend (`PasswordPolicyService` y `UsersService.changePassword`) sigue siendo la autoridad definitiva de validación; el esquema Zod replica sus reglas para dar feedback inmediato sin recortar ni transformar las contraseñas.

- `fullName`:
  - Aplica `.trim()`.
  - Longitud mínima `2`, máxima `120`.
  - Expresión regular `/^[^\p{Cc}]+$/u` (sin caracteres de control).
- `currentPassword`:
  - Sin `.trim()`.
  - Longitud mínima `1` (`'Ingresá tu contraseña actual'`).
- `newPassword`:
  - Sin `.trim()`.
  - Mínimo `12` puntos de código Unicode (`Array.from(value).length >= 12`).
  - Máximo `72` bytes UTF-8 (`new TextEncoder().encode(value).length <= 72`).
  - Al menos `3` de `4` clases: mayúscula (`/[A-Z]/` o `/\p{Lu}/u`), minúscula (`/[a-z]/` o `/\p{Ll}/u`), dígito (`/[0-9]/` o `/\p{Nd}/u`) y símbolo (`/[^\p{L}\p{N}]/u`).
  - Distinta de `currentPassword`.
  - No contener el `email` completo ni la parte local del `email` (`>= 3` caracteres, case-insensitive).
  - No contener tokens de `fullName` separados por `/[\s,.-]+/` (`>= 3` caracteres, case-insensitive).
- `confirmNewPassword`:
  - Sin `.trim()`, obligatorio y debe coincidir exactamente con `newPassword`.

### 5. Interceptor HTTP y cierre de sesión reutilizado

- **Distinción del `401` en `frontend/src/api/client.ts`:**
  - Ante `error.response?.status === 401`, antes de invocar `refreshSession()`, inspeccionar la respuesta HTTP original y la configuración de la petición (`originalConfig`):
    1. **Método exacto:** `(originalConfig.method ?? '').toLowerCase() === 'patch'`.
    2. **Ruta exacta normalizada:** quitar query string (`split('?')[0]`) y asegurar barra inicial (`/users/me/password`, siguiendo el mismo patrón de normalización que `isAuthEndpoint`).
    3. **Mensaje exacto en la respuesta original:** comprobar directamente en `error.response?.data` que sea un objeto no nulo con `message === 'Contraseña actual incorrecta'` (sin depender del mensaje fallback de `normalizeApiError`).
  - Si se cumplen las tres condiciones simultáneamente, rechazar directamente con `apiError` sin llamar a `refreshSession()` ni reintentar.
  - Todo otro `401` fuera de `/auth/*` —incluido un `401` en `PATCH /users/me/password` cuyo mensaje original sea `'Token de acceso inválido o expirado.'` (`JwtAuthGuard`) o `'Sesión inválida o expirada'` (`TenantContextGuard`)— conserva el comportamiento actual de `apiClient` (`refreshSession()` y reintento único con el nuevo `accessToken`).
- **Mecanismo de cierre de sesión tras `PATCH /api/users/me/password`:**
  - El hook existente `useLogout()` (`frontend/src/features/auth/hooks/use-logout.ts`) ya coordina el ciclo completo de cierre de sesión:
    1. Ejecuta `authApi.logout()` (`POST /api/auth/logout` bajo `runWithSessionLock`), que en `AuthService.logout` es idempotente (`204` incluso cuando `changePassword` ya revocó los `RefreshToken`) y además limpia la cookie `nexo_rt` (con `path: '/api/auth'`), tolerando fallos de red/lock en su `catch` best-effort.
    2. En su bloque `finally`, ejecuta `resetTenantSessionCache` (`frontend/src/lib/query-client.ts`) —que internamente activa `isTransitioningContext`, invoca `bumpSessionEpoch()`, cancela queries, corre `useAuthStore.getState().clearSession()` y `useUiStore.getState().setContextBanner(null)`, y limpia `queryClient.clear()`—.
    3. Emite `publishAuthEvent({ type: 'LOGOUT' })` (`frontend/src/api/session-coordinator.ts`), el cual descarta la pestaña emisora mediante `senderId` y notifica al resto de pestañas activas.
    4. En otras pestañas, `SessionBridge` (`frontend/src/app/providers/session-bridge.tsx`) recibe `LOGOUT`, corta si `currentStatus === 'unauthenticated'` y ejecuta su propia limpieza (`resetTenantSessionCache` + `clearSession` + `setContextBanner(null)` + `navigate(ROUTE_PATHS.LOGIN, { replace: true })`).
    5. Navega a `ROUTE_PATHS.LOGIN` con `{ replace: true }`.
  - `useChangePassword` debe reutilizar directamente `logout()` de `useLogout()` (después de mostrar `toast.success(...)`), sin duplicar llamadas a `resetTenantSessionCache`, `clearSession`, `setContextBanner`, `publishAuthEvent` ni `navigate`.

## Plan de implementación

1. **Contratos y salvaguardas base:** Agregar `UpdateProfileRequest`, `UpdateProfileResponse` y `ChangePasswordRequest` en `frontend/src/api/generated/index.ts`; actualizar `frontend/src/api/client.ts` para excluir de `refreshSession()` únicamente el `401` con método `PATCH`, ruta normalizada `/users/me/password` y mensaje `'Contraseña actual incorrecta'` inspeccionado en `error.response?.data`, manteniendo el refresh para el `401` por token vencido, y cubrir ambos casos en `frontend/src/api/client.spec.ts`.
2. **Acciones de store sin pérdida de token ni transición de contexto:** Agregar `updateUserProfile` y `syncProfileSession` en `frontend/src/stores/auth.store.ts` garantizando la preservación de `status`, `accessToken`, `expiresIn`, `sessionEpoch` y `activeOrganization`, así como el descarte ante `requiresOrganizationSelection: true`, usuario distinto o discrepancia de contexto, y cubrir todos esos casos en `frontend/src/stores/auth.store.spec.ts`.
3. **Capa HTTP y esquemas de validación:** Crear `frontend/src/features/profile/api/profile-api.ts` con sus pruebas en `profile-api.spec.ts`, y crear `frontend/src/features/profile/schemas/profile-schema.ts` replicando `UpdateProfileDto` y `PasswordPolicyService`, cubierto en `profile-schema.spec.ts` con matriz de equivalencia completa (Unicode, caracteres acentuados en `\p{Lu}`/`\p{Ll}`, emojis de distinta longitud UTF-16 vs puntos de código, límite exacto `11`/`12` puntos de código, límite exacto `72`/`73` bytes UTF-8 con ASCII y multibyte, email completo y parte local, tokens del nombre `>= 3` e ignorar `< 3` caracteres, y preservación exacta de espacios sin `trim()`).
4. **Hooks de consulta y mutaciones:** Crear `frontend/src/features/profile/hooks/use-profile.ts` (`useProfileSession`, `useUpdateProfile`, `useChangePassword`) reutilizando `queryKeys.profile.detail(scopeKey)` y delegando el cierre de sesión tras `200` en `useLogout()` sin duplicar limpiezas ni eventos, cubierto en `use-profile.spec.tsx`.
5. **Componentes visuales del módulo:** Crear `profile-details-card.tsx`, `change-password-card.tsx` y `profile-organization-card.tsx` en `frontend/src/features/profile/components/` respetando `doc/ui/visual-guidelines.md`, accesibilidad WCAG 2.2 AA y diferenciación de vista para `PLATFORM`, `MSP` y `CLIENT`.
6. **Página, enrutamiento y verificación integral:** Crear `frontend/src/features/profile/pages/profile-page.tsx`, conectarla en `frontend/src/app/router/app-router.tsx` reemplazando `PlaceholderPage`, agregar `frontend/src/features/profile/__tests__/profile-page.spec.tsx`, actualizar `frontend/src/app/router/app-router.spec.tsx` y ejecutar `npm run typecheck`, `npm run lint`, `npm test` y `npm run build` en `frontend/`.

## Criterios de aceptación

- [ ] **AC-1:** Todos los roles autenticados (`PLATFORM_ADMIN`, `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER`) acceden a `/profile` desde el menú de usuario del topbar o por navegación directa, viendo `ProfilePage` en lugar de `PlaceholderPage`.
- [ ] **AC-2:** Al ingresar a `/profile`, la página muestra de inmediato los datos del usuario desde `useAuthStore` y sincroniza en segundo plano con `GET /api/auth/me` sin disparar `GET /api/organizations/:id`; tras `syncProfileSession`, `accessToken`, `status`, `sessionEpoch` y `activeOrganization` permanecen intactos, y la sincronización se descarta si la respuesta trae `requiresOrganizationSelection: true`, un usuario distinto o discrepancia de contexto.
- [ ] **AC-3:** Si `GET /api/auth/me` falla con error recuperable, se muestra un banner de error con botón `Reintentar` sin perder la visualización base disponible ni expulsar al usuario (salvo `401`).
- [ ] **AC-4:** El campo `email` y los datos de rol/organización se muestran exclusivamente en solo lectura; no existen controles para editar correo, rol, membership ni eliminar la cuenta propia.
- [ ] **AC-5:** El formulario de datos personales permite editar `fullName` enviando `PATCH /api/users/me`, valida longitud `2..120` y ausencia de caracteres de control, actualiza el nombre mostrado en el topbar (`useAuthStore`) y conserva la sesión activa.
- [ ] **AC-6:** El formulario de cambio de contraseña valida en cliente las reglas equivalentes a `PasswordPolicyService` (incluidos Unicode, caracteres acentuados, emojis, 12 puntos de código, 72 bytes UTF-8, email, tokens del nombre y preservación de espacios sin `trim()`), exige confirmación coincidente, advierte que todas las sesiones activas se cerrarán al confirmar y refleja errores `400` devueltos por el backend como autoridad definitiva.
- [ ] **AC-7:** En `PATCH /api/users/me/password`, si el backend responde `401` con el mensaje original `'Contraseña actual incorrecta'`, `apiClient` no dispara `refreshSession()` ni reintenta la petición y el formulario muestra el error; si responde `401` por token de acceso vencido (`'Token de acceso inválido o expirado.'` / `'Sesión inválida o expirada'`), `apiClient` conserva el flujo normal de `refreshSession()` y reintenta la petición una vez.
- [ ] **AC-8:** Si `PATCH /api/users/me/password` responde `200`, se muestra toast informativo y se reutiliza `useLogout()` (una única ejecución de limpieza de caché y `authStore`, un único evento `LOGOUT` por `BroadcastChannel` y redirección a `/login`), verificando también que otra pestaña conectada vía `SessionBridge` limpia su sesión/caché y navega a `/login` al recibir el evento `LOGOUT`.
- [ ] **AC-9:** La sección de organización muestra vista `Plataforma` (sin organización activa ni lista de organizaciones) para `PLATFORM_ADMIN`, y muestra organización activa + listado de organizaciones disponibles en solo lectura para usuarios `MSP` y `CLIENT`.
- [ ] **AC-10:** En `frontend/`, `npm run typecheck`, `npm run lint`, `npm test` y `npm run build` pasan con 0 errores sin modificar `backend/` ni `frontend/src/api/generated/openapi.ts`.

## Decisiones tomadas y descartadas

- **Sí — Usar `authStore` como fuente inicial y sincronizar con `GET /api/auth/me` vía TanStack Query (`queryKeys.profile.detail`):** No existe `GET /api/users/me`; sincronizar contra `/auth/me` mantiene frescos nombre y organizaciones disponibles ante cambios externos sin bloquear la primera renderización.
- **No — Usar `authStore.setSession()` con la respuesta de `GET /api/auth/me`:** El endpoint `/auth/me` devuelve `accessToken: null` por diseño; pasarlo a `setSession()` provocaría que el store interprete la sesión como `pending_organization`. Se agrega `syncProfileSession` / `updateUserProfile` preservando el contexto activo intacto y descartando respuestas de otro usuario o selección pendiente.
- **Sí — Excluir únicamente `PATCH /users/me/password` con mensaje original `'Contraseña actual incorrecta'` del reintento automático de `apiClient`:** Evita duplicar intentos fallidos y auditoría `user.password_change_failed` sin romper la renovación automática ante `401` por access token vencido en la misma ruta.
- **Sí — Reutilizar `useLogout()` tras `200` en `PATCH /api/users/me/password`:** El backend revoca todas las familias de refresh tokens e incrementa `sessionVersion` en el mismo acto, pero no limpia la cookie `nexo_rt` (acotada a `path: '/api/auth'`). Reutilizar `useLogout()` ejecuta `POST /api/auth/logout` idempotente, una única limpieza vía `resetTenantSessionCache` + `clearSession` + `setContextBanner(null)`, una única emisión de `LOGOUT` por `BroadcastChannel` hacia `SessionBridge` en otras pestañas y la redirección a `/login`.
- **No — Permitir cambio de organización activa desde la tarjeta de `/profile`:** Se mantiene el cambio de organización centralizado en `OrgSwitcher` del topbar para evitar duplicar flujos de transición de caché y `SessionBridge`.
- **No — Consultar `GET /api/organizations/:id` para mostrar `status` de la organización activa:** `OrganizationAccessGuard` bloquea ese endpoint (`403`) para `MSP_ADMIN` en cliente, `MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER`.

## Riesgos identificados

| Riesgo | Mitigación |
| --- | --- |
| Pasar la respuesta de `GET /api/auth/me` (`accessToken: null`) a `setSession()` o mutar `activeOrganization` degradaría el aislamiento tenant | Implementar `syncProfileSession` preservando `status`, `accessToken`, `expiresIn`, `sessionEpoch` y `activeOrganization`, descartando selección pendiente o usuario/contexto distinto, y cubrirlo en `auth.store.spec.ts` |
| `apiClient` reintenta ante cualquier `401` fuera de `/auth/*` o, a la inversa, bloquea el refresh cuando expira el JWT en `/users/me/password` | Requerir coincidencia exacta de método (`PATCH`), ruta (`/users/me/password`) y `error.response.data.message === 'Contraseña actual incorrecta'`, cubriendo ambos `401` en `client.spec.ts` |
| Diferencias de conteo Unicode o bytes UTF-8 entre Zod y `PasswordPolicyService` (ej. emojis, acentos o espacios en los bordes) | Validar con `Array.from(pwd).length >= 12` y `new TextEncoder().encode(pwd).length <= 72` sin `trim()`, respaldado por pruebas de equivalencia y manteniendo al backend como autoridad definitiva |
| Duplicación de limpiezas o eventos `LOGOUT` entre `useChangePassword`, `useLogout` y `SessionBridge` | Reutilizar directamente `useLogout()` tras `200` sin llamadas adicionales a `clearSession`, `resetTenantSessionCache` o `publishAuthEvent`, cubierto con test entre pestañas de `SessionBridge` |

## Qué **no** entra en esta spec

- Modificaciones en `backend/` ni regeneración o edición manual de `frontend/src/api/generated/openapi.ts`.
- Instalación de dependencias npm adicionales.
- Creación de `GET /api/users/me` ni consulta a `GET /api/organizations/:id`.
- Edición de `email`, foto/avatar, preferencias de usuario, recuperación de contraseña olvidada o MFA/2FA.
- Gestión/revocación selectiva de sesiones activas o auto-eliminación/auto-edición de rol.
- Selector interactivo de cambio de organización dentro de `/profile`.
