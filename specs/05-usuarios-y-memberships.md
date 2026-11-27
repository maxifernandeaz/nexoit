# SPEC 05 — Usuarios, memberships, invitaciones y autogestión de cuenta

> **Estado:** Approved
> **Depende de:** SPEC 01, SPEC 02, SPEC 03, SPEC 04
> **Fecha:** 2026-11-26
> **Objetivo:** Implementar en el backend los módulos y endpoints para invitar y aceptar usuarios (incluido bootstrap de nuevas MSP por `PLATFORM_ADMIN`), gestionar memberships por organización, dar de baja lógica a usuarios y permitir la autogestión de perfil y contraseña con revocación transaccional de sesiones.

## Historial de cambios

- **v1 (2026-11-26):** Versión inicial.
- **v2 (2026-11-26):** Habilitación de bootstrap de `MSP_ADMIN` por `PLATFORM_ADMIN` en invitaciones; cambio de preview a `POST /api/invitations/preview` con `Cache-Control: no-store`; `bcrypt` fuera de advisory locks y lock por `email:${normalizedEmail}`; precisión de `sessionVersion` y revocación de sesiones tras verificar `TenantContextGuard` y `SessionService`; cierre de ambigüedades de DTOs, códigos HTTP, auditoría y lectura sobre `CLIENT` `SUSPENDED`; plan granular de 12 pasos.
- **v3 (2026-11-26):** Reemplazo de `OrganizationSessionRevocationService` por `UserSessionRevocationService` propio en `backend/src/modules/users/` (`revokeForUserInOrganizations` y `revokeAllForUser`) para filtrar estrictamente por `userId` sin afectar sesiones de otros usuarios; aprobación de la spec (`Approved`).

## Por qué existe esta spec

La Spec 01 definió las entidades `User`, `Membership` e `Invitation`, la matriz de roles, la precedencia de memberships y las reglas de `sessionVersion` y baja lógica. La Spec 02 materializó las tablas, índices y `CHECK` SQL en la migración inicial. La Spec 03 implementó login, refresh, logout, selección de organización y los guards de sesión/RBAC/tenant, delegando explícitamente a esta spec el cambio de contraseña, las invitaciones, el alta de usuarios, los cambios de rol y las bajas. La Spec 04 implementó el ciclo de vida de organizaciones y delegó el rechazo de invitaciones sobre organizaciones suspendidas o eliminadas y la reutilización de la revocación transaccional de sesiones.

Sin esta spec no existe forma operativa de hacer bootstrap del primer `MSP_ADMIN` de una MSP recién creada, incorporar nuevos usuarios a una MSP o empresa cliente, administrar sus roles o estado de membresía, ni cambiar la contraseña propia. Esta spec convierte esas decisiones en el contrato ejecutable de `/api/users` y `/api/invitations`.

## Alcance

**Incluido:**

- Módulo `users` en `backend/src/modules/users/` con controladores `/api/users` y `/api/invitations`.
- Flujo de invitaciones:
  - `POST /api/invitations`: crear invitación devolviendo el token en claro una única vez en la respuesta HTTP (`Cache-Control: no-store`), revocando automáticamente cualquier invitación pendiente previa para el mismo `(organizationId, email)`. Incluye bootstrap de `MSP_ADMIN` sobre organizaciones `MSP` activas por parte de `PLATFORM_ADMIN`.
  - `GET /api/invitations`: listar invitaciones paginadas por organización en ámbito (`PLATFORM_ADMIN` sobre MSPs; `MSP_ADMIN` sobre su MSP y sus CLIENT; `CLIENT_ADMIN` solo invitaciones `CLIENT_USER` de su CLIENT).
  - `DELETE /api/invitations/:id`: revocar invitación pendiente (`200 OK`, idempotente si ya estaba revocada).
  - `POST /api/invitations/preview`: endpoint público (`@Public()`, `AuthThrottlerGuard`, `Cache-Control: no-store`, `HTTP 200`) con `{ token }` en el body para consultar validez, organización, rol y si el email ya corresponde a una cuenta existente.
  - `POST /api/invitations/accept`: endpoint público (`@Public()`, `AuthThrottlerGuard`) para aceptar invitación; crea `User` nuevo si el email no existe o verifica contraseña actual si ya existe (sin sobrescribirla), y crea `Membership` activa en la misma transacción.
- Gestión de usuarios y memberships por ámbito:
  - `GET /api/users`: listar miembros de la organización objetivo con filtro por rol, estado de membership, búsqueda por nombre/email y paginación.
  - `GET /api/users/:id`: ver detalle del miembro y su membership en la organización objetivo (`TargetOrganizationQueryDto`).
  - `PATCH /api/users/:id/membership`: cambiar rol o activar/desactivar (`isActive`) la `Membership` dentro de la organización objetivo, con protección del último `MSP_ADMIN` activo, prohibición de auto-desactivación/auto-degradación, `no-op` sin auditoría y revocación transaccional de sesiones del usuario afectado mediante `UserSessionRevocationService`.
  - `DELETE /api/users/:id`: baja lógica de `User` (`204 No Content`, `deletedAt`, `isActive = false`, incremento de `sessionVersion`, revocación de todas las familias de refresh y revocación de invitaciones pendientes), permitida únicamente si el usuario no posee ninguna membership (activa o inactiva) fuera del ámbito permitido y no es el último `MSP_ADMIN` activo ni el propio actor.
- Autogestión del usuario autenticado:
  - `PATCH /api/users/me`: actualizar `fullName` propio.
  - `PATCH /api/users/me/password`: cambiar contraseña propia exigiendo contraseña actual, validando `PasswordPolicyService` (sin `trim()`, hasta 72 bytes UTF-8), incrementando `sessionVersion` y revocando todas las familias de refresh del usuario en la misma transacción.
- Serialización transaccional con `pg_advisory_xact_lock` (`common/utils/advisory-lock.util.ts`) y reintento acotado ante deadlocks (`common/utils/transaction-retry.util.ts`), manteniendo `bcrypt` fuera de los locks.
- Auditoría obligatoria de invitaciones, memberships, bajas de usuario, cambios de contraseña (incluido `user.password_change_failed` fuera de transacción) y accesos cross-tenant (`404`).
- Variable de entorno `INVITATION_TTL_HOURS` (por defecto `168`, equivalente a 7 días).
- Documentación Swagger, pruebas unitarias, pruebas E2E y pruebas de concurrencia contra `nexoit_test`.
- Actualización de `README.md` y `.env.example`.

**Fuera del alcance (specs futuras):**

- Frontend y pantallas de usuarios/invitaciones en `frontend/`.
- Gestión de cuentas `PLATFORM_ADMIN` (crear, listar, desactivar admins de plataforma). Pertenece al módulo `platform/`.
- Recuperación de contraseña olvidada (`forgot-password` / `reset-password`).
- Envío real de correos electrónicos (SMTP/SES); en el MVP el token/enlace se retorna una única vez al administrador al crear la invitación.
- Creación directa de usuarios con contraseña sin invitación.
- Restauración de usuarios con baja lógica (`deletedAt != null`) o reutilización de su email.
- Borrado físico o purga de datos.
- Consulta, filtros y retención de `AuditLog` (pertenece a la Spec 10).
- Entidades, columnas, enums, índices o migraciones SQL nuevas.

## Decisiones heredadas que no se reabren

- `User.email` e `Invitation.email` se normalizan siempre con `trim().toLowerCase()`.
- `User.email` es único global, incluidos usuarios con `deletedAt != null`; un email dado de baja no se reutiliza.
- `Invitation.role` y `Membership.role` solo admiten `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER`; `PLATFORM_ADMIN` queda prohibido.
- `MSP_*` solo en organizaciones `type = MSP`; `CLIENT_*` solo en organizaciones `type = CLIENT`.
- `Invitation` solo puede aceptarse si `expiresAt > now`, `revokedAt IS NULL`, `acceptedAt IS NULL`, la organización destino está `ACTIVE` y `deletedAt IS NULL`, y (si es `CLIENT`) su MSP dueña está `ACTIVE` y `deletedAt IS NULL`.
- Contraseñas con bcrypt coste 12 y validación mediante `PasswordPolicyService` (mínimo 12 puntos de código Unicode, máximo 72 bytes UTF-8, sin `trim()`).
- Tokens de invitación de 256 bits aleatorios (32 bytes base64url, 43 caracteres), almacenados exclusivamente como hash SHA-256 en `invitations.token_hash`.
- `User.sessionVersion` se incrementa en cambio de contraseña y en desactivación o baja lógica del usuario, revocando todas las familias de refresh activas del usuario en la misma transacción.
- `TenantContextGuard` valida `User.sessionVersion` y llama a `SessionService.resolveEffectiveContext(user.id, claim.orgId)` en cada request: si una `Membership` fue desactivada (`isActive: false`) o cambió de `role`, `resolveEffectiveContext` devuelve `null` o un `role` distinto al claim, rechazando el access token inmediatamente con `401`.
- Recurso fuera de ámbito responde `404`, no `403`.
- `PLATFORM_ADMIN` no accede a datos ni gestión de usuarios de tenants; únicamente puede gestionar invitaciones `MSP_ADMIN` sobre organizaciones `MSP` para bootstrap.
- Prohibido `any`, `synchronize: true`, `throw new Error()` para errores HTTP y acceso a persistencia desde controladores.

## Modelo de datos

Esta spec **no introduce entidades, columnas, enums, índices ni migraciones**. Reutiliza `User`, `Membership`, `Invitation`, `Organization`, `RefreshToken` y `AuditLog` tal como los materializó la Spec 02.

Estructuras nuevas en memoria y en el contrato HTTP:

```ts
type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';

type UserMemberResponse = {
  id: string;
  email: string;
  fullName: string;
  userIsActive: boolean;
  membership: {
    id: string;
    organizationId: string;
    role: Role;
    isActive: boolean;
    createdAt: string;
    updatedAt: string;
  };
  createdAt: string;
  updatedAt: string;
};

type InvitationResponse = {
  id: string;
  email: string;
  organizationId: string;
  role: Role;
  invitedById: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  status: InvitationStatus;
  createdAt: string;
};

type CreateInvitationResponse = InvitationResponse & {
  invitationToken: string; // Retornado una única vez al crear; Header Cache-Control: no-store
};

type InvitationPreviewResponse = {
  email: string;
  organizationId: string;
  organizationName: string;
  organizationType: OrganizationType;
  role: Role;
  expiresAt: string;
  existingUser: boolean;
};

type UpdateProfileResponse = {
  id: string;
  email: string;
  fullName: string;
  platformRole: Role | null;
  updatedAt: string;
};
```

DTOs de entrada:

```ts
class TargetOrganizationQueryDto {
  organizationId?: string; // UUID v4 opcional; requerido para PLATFORM_ADMIN en /invitations; opcional para MSP_ADMIN; rechazado con 404 si difiere de auth.orgId para CLIENT_ADMIN
}

class CreateInvitationDto {
  email: string;           // requerido, trim().toLowerCase(), @IsEmail()
  role: Role;              // requerido, uno de los 4 roles de organización
  organizationId?: string; // requerido para PLATFORM_ADMIN (MSP); opcional para MSP_ADMIN; validado contra auth.orgId para CLIENT_ADMIN
}

class ListInvitationsQueryDto extends TargetOrganizationQueryDto {
  status?: InvitationStatus;
  page?: number;           // por defecto 1, min 1
  limit?: number;          // por defecto 20, 1..100
}

class PreviewInvitationDto {
  token: string;           // requerido, 43 caracteres base64url (^[A-Za-z0-9_-]{43}$)
}

class AcceptInvitationDto {
  token: string;           // requerido, 43 caracteres base64url (^[A-Za-z0-9_-]{43}$)
  password: string;        // requerido, SIN trim(); nueva contraseña si usuario nuevo, o contraseña actual si existingUser = true
  fullName?: string;       // requerido si el usuario no existe (2..120 tras trim, sin \p{Cc}); ignorado si el usuario ya existe
}

class ListUsersQueryDto extends TargetOrganizationQueryDto {
  role?: Role;
  isActive?: boolean;      // filtro por Membership.isActive
  search?: string;         // 1..100 tras trim ("" -> undefined), ILIKE en fullName o email
  page?: number;           // por defecto 1, min 1
  limit?: number;          // por defecto 20, 1..100
}

class UpdateMembershipDto {
  organizationId?: string; // opcional UUID para identificar la org cuando actúa MSP_ADMIN
  role?: Role;
  isActive?: boolean;
} // Al menos uno de role o isActive debe estar presente; null explícito en role o isActive se rechaza con 400

class UpdateProfileDto {
  fullName: string;        // requerido, 2..120 tras trim, sin caracteres de control \p{Cc}
}

class ChangePasswordDto {
  currentPassword: string; // requerido, SIN trim()
  newPassword: string;     // requerido, SIN trim(), validado con PasswordPolicyService, distinto de currentPassword
}
```

Convenciones:

- Nunca se exponen `passwordHash`, `tokenHash`, `sessionVersion` ni `deletedAt` en respuestas HTTP.
- Las fechas se serializan como `ISOString` (`format: date-time` en Swagger).
- `PreviewInvitationDto.token` y `AcceptInvitationDto.token` validan formato base64url de 43 caracteres (`^[A-Za-z0-9_-]{43}$`) antes de calcular `sha256`.
- `password`, `currentPassword` y `newPassword` **nunca** aplican `trim()`; se preservan espacios iniciales o finales exactos y se valida el límite de 72 bytes UTF-8 mediante `PasswordPolicyService`.
- Los campos `null` explícitos en `UpdateMembershipDto` se rechazan con `400` en el servicio mediante comprobación segura sin `any`.
- `search` en `ListUsersQueryDto` normaliza `""` o solo espacios tras `trim()` a `undefined` (sin producir `400`), escapando `%`, `_` y `\`.

## Contrato y reglas de negocio

### 1. Resolución de organización objetivo y autorización por rol

- Todos los endpoints privados exigen bearer JWT válido (`JwtAuthGuard`, `TenantContextGuard`, `RolesGuard`).
- **`PLATFORM_ADMIN`:**
  - En `/api/invitations`: habilitado exclusivamente en `POST /api/invitations`, `GET /api/invitations` y `DELETE /api/invitations/:id` para bootstrap de organizaciones `type = MSP` (`deletedAt IS NULL`).
    - En `POST` y `GET`: `organizationId` es **obligatorio** (`400` si falta). Si la organización no existe, está eliminada o es `type = CLIENT`, responde `404` (y audita `auth.cross_tenant_denied` si existe como `CLIENT`).
    - En `POST`: exige `role === Role.MSP_ADMIN` (`403` para cualquier otro rol) y organización `status === ACTIVE` (`409` si está `SUSPENDED`).
    - En `DELETE /api/invitations/:id`: la invitación debe pertenecer a una organización `type = MSP` (`404` + `auth.cross_tenant_denied` si es de una `CLIENT`) y tener `role === Role.MSP_ADMIN` (`403` si es `MSP_TECHNICIAN`).
  - En `/api/users`: prohibido (`403`) en listado, detalle, `PATCH /api/users/:id/membership` y `DELETE /api/users/:id`. Solo tiene acceso a `PATCH /api/users/me` y `PATCH /api/users/me/password`.
- **`MSP_TECHNICIAN` y `CLIENT_USER`:** no tienen acceso a `/api/invitations` ni a gestión en `/api/users` (`403` por `RolesGuard`); sí pueden usar `PATCH /api/users/me` y `PATCH /api/users/me/password`.
- **`MSP_ADMIN`:**
  - Su sesión debe tener organización activa de tipo `MSP` (`ACTIVE`, no eliminada). Un `MSP_ADMIN` con sesión activa en una `CLIENT` recibe `403` en gestión de usuarios e invitaciones.
  - Si no indica `organizationId`, la organización objetivo es su propia `MSP` (`auth.orgId`).
  - Si indica `organizationId`, la organización objetivo debe ser su propia `MSP` o una `CLIENT` cuyo `mspId === auth.orgId` y `deletedAt IS NULL`. Si pertenece a otra MSP o no existe, responde `404` (y audita `auth.cross_tenant_denied` si existe fuera de ámbito).
  - **Lectura vs. mutación sobre `CLIENT` `SUSPENDED`:** las consultas (`GET /api/users`, `GET /api/users/:id`, `GET /api/invitations`) están **permitidas** para `MSP_ADMIN` sobre una `CLIENT` `SUSPENDED` de su MSP (coherente con SPEC 04); las mutaciones (`POST /api/invitations`, `DELETE /api/invitations/:id`, `PATCH /api/users/:id/membership`, `DELETE /api/users/:id`) sobre una `CLIENT` `SUSPENDED` responden `409 Conflict`.
  - Puede invitar y gestionar `MSP_ADMIN` y `MSP_TECHNICIAN` en su `MSP`, y `CLIENT_ADMIN` y `CLIENT_USER` en sus `CLIENT`.
- **`CLIENT_ADMIN`:**
  - Su organización objetivo es siempre `auth.orgId` (su `CLIENT` activa). Si envía `organizationId` diferente a `auth.orgId`, responde `404` y audita `auth.cross_tenant_denied`.
  - Solo puede invitar, listar, consultar, modificar membership y dar de baja a usuarios cuyo rol en esa `CLIENT` sea `CLIENT_USER`.
  - No puede invitar con rol `CLIENT_ADMIN`, `MSP_ADMIN` ni `MSP_TECHNICIAN` (`403`).
  - En `GET /api/invitations`: devuelve únicamente invitaciones de su `CLIENT` con `role = CLIENT_USER`.
  - En `GET /api/users`: devuelve únicamente usuarios de su `CLIENT` cuya `Membership` tiene `role = CLIENT_USER`.
  - En `GET /api/users/:id`, `PATCH /api/users/:id/membership` y `DELETE /api/users/:id`: si el usuario objetivo pertenece a su `CLIENT` con rol `CLIENT_ADMIN`, responde `403`; si no pertenece a su `CLIENT`, responde `404` (y audita `auth.cross_tenant_denied` si existe fuera de ámbito).

### 2. Invitaciones (`/api/invitations`)

- **`POST /api/invitations`** (roles: `PLATFORM_ADMIN`, `MSP_ADMIN`, `CLIENT_ADMIN`; header `Cache-Control: no-store`):
  - Normaliza `email` (`trim().toLowerCase()`).
  - Valida coherencia `role` ↔ `organization.type`, permisos del actor y estado `ACTIVE` de la organización objetivo (`409` si está `SUSPENDED`).
  - Verifica que no exista un `User` con ese `email` que tenga `platformRole !== null`, `deletedAt !== null` o `isActive === false` (responde `409`).
  - Verifica que el `User` (si existe) no tenga ya una `Membership` (activa o inactiva) en esa `organizationId` (responde `409`; si está inactiva, debe reactivarse vía `PATCH /api/users/:id/membership`).
  - Dentro de transacción con `acquireAdvisoryLocks` ordenados sobre `org:${organizationId}` y `email:${normalizedEmail}`:
    - Revalida estado de organización y condiciones de `User` y `Membership`.
    - Revoca (`revokedAt = now`) cualquier invitación previa pendiente (`acceptedAt IS NULL AND revokedAt IS NULL`) para `(organizationId, email)`.
    - Genera token aleatorio de 32 bytes base64url, calcula `tokenHash = sha256(token)`, fija `expiresAt = now + INVITATION_TTL_HOURS`.
    - Persiste `Invitation` y registra `invitation.created` en `AuditLog` (sin incluir el token en metadata).
  - Retorna `201` con `CreateInvitationResponse` incluyendo `invitationToken` en claro una única vez.

- **`GET /api/invitations`** (roles: `PLATFORM_ADMIN`, `MSP_ADMIN`, `CLIENT_ADMIN`):
  - Lista paginada de invitaciones de la organización objetivo, filtrable por estado calculado (`PENDING`, `ACCEPTED`, `REVOKED`, `EXPIRED`).
  - `CLIENT_ADMIN` solo ve invitaciones con `role = CLIENT_USER`. Orden: `createdAt DESC, id ASC`.

- **`DELETE /api/invitations/:id`** (roles: `PLATFORM_ADMIN`, `MSP_ADMIN`, `CLIENT_ADMIN`):
  - Verifica que la invitación exista y pertenezca al ámbito del actor (`404` + `auth.cross_tenant_denied` si pertenece a otra organización; `404` si no existe).
  - Valida permisos del actor sobre el rol de la invitación (`PLATFORM_ADMIN` solo `MSP_ADMIN`; `CLIENT_ADMIN` solo `CLIENT_USER`; `403` en caso contrario) y que la organización esté `ACTIVE` (`409` si está `SUSPENDED`).
  - Si ya estaba revocada (`revokedAt !== null`), responde `200 OK` con `InvitationResponse` (idempotente, sin auditoría adicional).
  - Si ya fue aceptada (`acceptedAt !== null`) o expiró (`expiresAt <= now`), responde `409`.
  - Si está pendiente, fija `revokedAt = now`, registra `invitation.revoked` en `AuditLog` y responde `200 OK` con `InvitationResponse`.

- **`POST /api/invitations/preview`** (`@Public()`, `@HttpCode(200)`, `AuthThrottlerGuard`, header `Cache-Control: no-store`):
  - Recibe `PreviewInvitationDto` (`{ token }`), calcula `tokenHash = sha256(token)` y busca la invitación.
  - Valida que exista, no esté revocada, no esté aceptada, no esté expirada, y que la organización (y su MSP si es `CLIENT`) estén `ACTIVE` y no eliminadas. Si falla cualquier condición, responde `404` genérico ("Invitación inválida o expirada").
  - Verifica si existe `User` con ese `email` (incluidos eliminados/inactivos/plataforma): si `User` tiene `deletedAt !== null`, `isActive === false` o `platformRole !== null`, responde `404` genérico.
  - Retorna `200 OK` con `InvitationPreviewResponse` (`existingUser: boolean`).

- **`POST /api/invitations/accept`** (`@Public()`, `@HttpCode(200)`, `AuthThrottlerGuard`):
  - **Fase previa fuera de locks:** busca la invitación por `tokenHash` con su `organization` (y `msp` si es `CLIENT`) y busca el `User` por `email` (incluyendo `passwordHash` con `addSelect`, `sessionVersion`, `isActive`, `deletedAt`, `platformRole`).
    - Si la invitación no existe, está revocada, aceptada, expirada, o la organización/MSP no está `ACTIVE` o está eliminada: responde `404` genérico ("Invitación inválida o expirada").
    - Si el `User` existe:
      - Si `deletedAt !== null`, `isActive === false` o `platformRole !== null`: responde `404` genérico.
      - Ejecuta `bcrypt.compare(dto.password, user.passwordHash)` **fuera** de los locks; si no coincide, responde `401` genérico ("Credenciales inválidas").
    - Si el `User` no existe:
      - Valida `dto.fullName` (`2..120` tras `trim()`, sin `\p{Cc}`).
      - Valida `dto.password` con `PasswordPolicyService` (contexto `email` y `fullName`).
      - Ejecuta `bcrypt.hash(dto.password, 12)` **fuera** de los locks.
  - **Fase transaccional con locks:** dentro de `runWithTransactionRetry` adquiere `acquireAdvisoryLocks` ordenados: `invitation:${tokenHash}`, `email:${normalizedEmail}`, `org:${organizationId}`, `org:${mspId}` (si `CLIENT`) y `user:${userId}` (si existía).
    - Revalida invitación pendiente no expirada, organización y MSP `ACTIVE` y no eliminadas (`404` genérico si cambió), y compatibilidad `invitation.role` ↔ `organization.type`.
    - Revalida si existe `User` por `email`:
      - Si antes no existía y ahora existe (carrera concurrente): mapea `409` sin re-ejecutar `bcrypt` dentro del lock.
      - Si existía: verifica que `user.passwordHash`, `user.sessionVersion`, `user.isActive`, `user.deletedAt` y `user.platformRole` no hayan cambiado respecto a la lectura previa (si cambiaron, rechaza con `401` o `409` sin re-ejecutar `bcrypt`), y que no exista `Membership` previa en `(userId, organizationId)` (`409` si ya existe).
    - Si es nuevo, crea `User` (`isActive: true`, `sessionVersion: 0`, `platformRole: null`); mapea error PostgreSQL `23505` a `409` de forma defensiva.
    - Crea `Membership` (`role: invitation.role`, `isActive: true`), marca `invitation.acceptedAt = now` y registra `invitation.accepted` y `membership.created` en `AuditLog`.

### 3. Gestión de usuarios y memberships (`/api/users`)

- **`GET /api/users`** (roles: `MSP_ADMIN`, `CLIENT_ADMIN`):
  - Lista usuarios no eliminados (`User.deletedAt IS NULL`) con `Membership` en la organización objetivo (`ACTIVE` o `SUSPENDED` para `CLIENT` consultada por `MSP_ADMIN`).
  - Para `CLIENT_ADMIN`, filtra obligatoriamente `Membership.role = Role.CLIENT_USER` (y si envía `role` distinto de `CLIENT_USER` en query, devuelve lista vacía o `403` según filtro: si `role` query !== `CLIENT_USER`, `403`).
  - Orden: `fullName ASC, id ASC`.

- **`GET /api/users/:id`** (roles: `MSP_ADMIN`, `CLIENT_ADMIN`, con `TargetOrganizationQueryDto`):
  - Busca el usuario (`User.deletedAt IS NULL`) con `Membership` en la organización objetivo.
  - Si el usuario no existe, está eliminado o no tiene membership en la organización objetivo: responde `404` (y audita `auth.cross_tenant_denied` si el usuario existe activo fuera de ámbito).
  - Si `actor` es `CLIENT_ADMIN` y el usuario tiene `Membership.role = CLIENT_ADMIN`, responde `403`.

- **`PATCH /api/users/:id/membership`** (roles: `MSP_ADMIN`, `CLIENT_ADMIN`):
  - Adquiere locks ordenados sobre `org:${targetOrgId}`, `org:${mspId}` (si `targetOrg` es `CLIENT` o si aplica protección de último `MSP_ADMIN`) y `user:${targetUserId}`.
  - Valida organización objetivo `ACTIVE` (`409` si `SUSPENDED`), existencia de `User` (`deletedAt IS NULL`) y de `Membership` en `targetOrgId` (`404` + `auth.cross_tenant_denied` si existe fuera de ámbito).
  - Valida permisos (`CLIENT_ADMIN` solo sobre `CLIENT_USER`, y no puede promover a `CLIENT_ADMIN` -> `403`).
  - Prohíbe que el actor se desactive o cambie el rol a sí mismo (`409`).
  - **Comportamiento `no-op`:** si los campos enviados coinciden exactamente con los valores actuales (`role === membership.role` y/o `isActive === membership.isActive`), retorna `200 OK` con `UserMemberResponse` **sin** ejecutar `save`, **sin** revocar sesiones y **sin** registrar auditoría.
  - Si `targetOrg.type === OrganizationType.MSP` y el cambio implica desactivar (`isActive: true -> false`) o degradar (`role: MSP_ADMIN -> MSP_TECHNICIAN`) a un `MSP_ADMIN` activo: verifica que exista al menos otro `MSP_ADMIN` con `Membership.isActive = true`, `User.isActive = true` y `User.deletedAt IS NULL` en esa MSP; si sería el último, responde `409`.
  - Si `role` cambia: valida compatibilidad `role` ↔ `organization.type`, actualiza `Membership.role` y registra `membership.role_changed` en `AuditLog`.
  - Si `isActive` cambia a `false`: actualiza `Membership.isActive = false`, registra `membership.deactivated` en `AuditLog` y utiliza `UserSessionRevocationService.revokeForUserInOrganizations(manager, targetUserId, affectedOrgIds)` (que filtra estrictamente `userId = :userId` y `organizationId IN (:...organizationIds)`, además de revocar sesiones pendientes vía `SessionService.getSelectableOrganizations` si no conserva ninguna otra organización seleccionable):
    - Si `targetOrg.type === OrganizationType.CLIENT`: `affectedOrgIds = [targetOrgId]` (salvo si el usuario tiene membership activa en la MSP dueña, en cuyo caso su acceso a la CLIENT proviene de la MSP).
    - Si `targetOrg.type === OrganizationType.MSP`: `affectedOrgIds` incluye `targetOrgId` y todas sus `CLIENT` donde el usuario **no** conserve una membership directa activa.
  - Si `isActive` cambia a `true`: actualiza `Membership.isActive = true` y registra `membership.reactivated` en `AuditLog` (no revive tokens revocados).
  - Si en un mismo request cambian **ambos** (`role` e `isActive`), se registran ambos eventos (`membership.role_changed` y `membership.deactivated` o `membership.reactivated`) dentro de la misma transacción.
  - **Sobre `User.sessionVersion`:** **no** se incrementa en `PATCH /api/users/:id/membership`, porque `TenantContextGuard` (vía `SessionService.resolveEffectiveContext`) ya revalida en cada request `Membership.isActive` y `role` efectivo contra base de datos, rechazando cualquier access token desactualizado con `401` sin invalidar sesiones legítimas del usuario en otras organizaciones.

- **`DELETE /api/users/:id`** (roles: `MSP_ADMIN`, `CLIENT_ADMIN`, con `TargetOrganizationQueryDto`, `@HttpCode(204)`):
  - Baja lógica global del `User` (`deletedAt = now`, `isActive = false`), responde `204 No Content`.
  - Adquiere locks ordenados sobre `org:${targetOrgId}`, `org:${mspId}` (si `targetOrg` es `MSP` o su padre MSP para proteger último `MSP_ADMIN`), `user:${targetUserId}` y `email:${normalizedEmail}` (si el usuario existe).
  - Prohíbe auto-eliminación (`targetUserId === actor.userId` -> `409`).
  - Verifica que el usuario exista y no esté ya eliminado (`deletedAt === null`; si ya estaba eliminado o no existe, responde `404` sin auditoría cross-tenant) y que tenga `Membership` en `targetOrgId` (`404` + `auth.cross_tenant_denied` si existe activo fuera de ámbito).
  - Verifica que `targetOrg` esté `ACTIVE` (`409` si `SUSPENDED`).
  - Si `actor` es `CLIENT_ADMIN`, solo puede dar de baja a `CLIENT_USER` (`403` si el usuario tiene rol `CLIENT_ADMIN` en esa `CLIENT`).
  - Verifica que el usuario **no** tenga **ninguna** otra `Membership` (ni activa ni inactiva) en organizaciones fuera del ámbito del actor (para `CLIENT_ADMIN`: ninguna otra membership en ninguna otra organización; para `MSP_ADMIN`: ninguna otra membership fuera de su MSP y sus `CLIENT`). Si tiene memberships fuera de ámbito, responde `409` indicando que debe desactivarse su membership local en lugar de eliminar la cuenta global.
  - Verifica que no sea el último `MSP_ADMIN` activo de su MSP (`409`).
  - En la misma transacción:
    - Desactiva todas sus memberships dentro del ámbito (`isActive = false`).
    - Revoca todas las invitaciones pendientes (`acceptedAt IS NULL AND revokedAt IS NULL`) asociadas a `user.email` (`revokedAt = now`).
    - Marca `User.isActive = false`, `User.deletedAt = now`, incrementa `User.sessionVersion += 1`.
    - Revoca todas las familias de `RefreshToken` activas del usuario (incluidas las pendientes) mediante `UserSessionRevocationService.revokeAllForUser(manager, targetUserId)`.
    - Registra `user.deleted` en `AuditLog`.

### 4. Autogestión (`/api/users/me`)

- **`PATCH /api/users/me`** (cualquier usuario autenticado, incluido `PLATFORM_ADMIN`, sin requerir organización activa):
  - Actualiza `User.fullName` (normalizado con `trim()`, `2..120`, sin `\p{Cc}`).
  - Si `fullName` no cambia, es `no-op` (`200 OK` sin auditoría). Si cambia, registra `user.profile_updated` en `AuditLog`.

- **`PATCH /api/users/me/password`** (cualquier usuario autenticado, incluido `PLATFORM_ADMIN`, sin requerir organización activa):
  - Lee al usuario actual (con `passwordHash`) **fuera** de locks y verifica `bcrypt.compare(dto.currentPassword, user.passwordHash)` fuera de locks.
    - Si `currentPassword` no coincide: registra `user.password_change_failed` en `AuditLog` **fuera** de transacción (con `actorUserId`, `organizationId: auth.orgId`) y responde `401` ("Contraseña actual incorrecta").
  - Valida `newPassword` con `PasswordPolicyService` (sin `trim()`, límite 72 bytes UTF-8) y que sea distinta de `currentPassword` (`400` si es igual).
  - Ejecuta `bcrypt.hash(dto.newPassword, 12)` **fuera** de locks.
  - Adquiere lock `user:${actor.userId}` en transacción, revalida que `User` siga activo, no eliminado y con el mismo `sessionVersion`/`passwordHash`, actualiza `User.passwordHash`, incrementa `User.sessionVersion += 1`, revoca todas las familias de `RefreshToken` activas del usuario en la misma transacción mediante `UserSessionRevocationService.revokeAllForUser(manager, actor.userId)` y audita `user.password_changed`.
  - **Cookie de refresh (`nexo_rt`, `Path=/api/auth`):** `PATCH /api/users/me/password` no limpia ni rota la cookie `nexo_rt` (el endpoint vive en `/api/users`, fuera del `Path=/api/auth` de la cookie); la revocación transaccional de todas las familias en base de datos invalida de inmediato cualquier intento posterior en `/api/auth/refresh`, y el incremento de `sessionVersion` invalida de inmediato cualquier access token vigente.

## Plan de implementación

1. Verificar y ajustar exportaciones en `AuthModule` (`PasswordPolicyService`, `SessionService`) sin modificar `OrganizationsModule`, y definir `INVITATION_TTL_HOURS` en la configuración de entorno. Verificación: `npx tsc --noEmit` y `npm run lint`.
2. Crear el esqueleto de `backend/src/modules/users/` con `users.constants.ts`, `users.errors.ts`, `UserSessionRevocationService` (`revokeForUserInOrganizations` y `revokeAllForUser`), todos los DTOs con validación estricta (sin `trim()` en contraseñas, `null` rechazado en `UpdateMembershipDto`, normalización de `search`) y registrar `UsersModule` en `AppModule`. Verificación: `npx tsc --noEmit`, `npm run lint` y unitarias de `UserSessionRevocationService`.
3. Implementar la resolución de organización objetivo y autorización por rol (`PLATFORM_ADMIN`, `MSP_ADMIN`, `CLIENT_ADMIN`) con auditoría `auth.cross_tenant_denied` y pruebas unitarias de la matriz completa de permisos y `404` vs `403` vs `409`. Verificación: `npm test`.
4. Implementar `POST /api/invitations` (con `Cache-Control: no-store`, locks `org` + `email`, revocación de pendientes previas y bootstrap `PLATFORM_ADMIN` -> `MSP_ADMIN`) y `GET /api/invitations` con paginación y filtros. Verificación: unitarias + E2E de creación, duplicados, bootstrap y listado.
5. Implementar `DELETE /api/invitations/:id` (`200 OK` idempotente, validación de ámbito/rol y auditoría `invitation.revoked`). Verificación: E2E de revocación, idempotencia y errores `403`/`404`/`409`.
6. Implementar `POST /api/invitations/preview` (`@Public()`, `200 OK`, `Cache-Control: no-store`, `AuthThrottlerGuard`, `404` genérico) y `POST /api/invitations/accept` (con `bcrypt` fuera de locks, revalidación interna, mapeo `23505 -> 409` y auditoría). Verificación: E2E de preview y aceptación para usuario nuevo y existente.
7. Implementar `GET /api/users` y `GET /api/users/:id` (con `TargetOrganizationQueryDto`, lectura permitida en `CLIENT` `SUSPENDED` para `MSP_ADMIN`, y filtro estricto `CLIENT_USER` para `CLIENT_ADMIN`). Verificación: E2E de listado, búsqueda escapada, detalle y aislamiento.
8. Implementar `PATCH /api/users/:id/membership` (locks ordenados, `no-op` sin auditoría, protección último `MSP_ADMIN`, no auto-modificación, eventos combinados y revocación vía `UserSessionRevocationService.revokeForUserInOrganizations` sin incrementar `sessionVersion`). Verificación: unitarias + E2E de cambio de rol, desactivación, reactivación, aislamiento de sesiones de otros usuarios y rechazo de último admin.
9. Implementar `DELETE /api/users/:id` (`204 No Content`, locks con `org:${mspId}` y `email`, rechazo `409` ante cualquier membership fuera de ámbito, revocación de invitaciones pendientes, `sessionVersion += 1`, `UserSessionRevocationService.revokeAllForUser` y `404` si ya eliminado). Verificación: E2E de baja lógica, bloqueos y revocación inmediata de sesión.
10. Implementar `PATCH /api/users/me` y `PATCH /api/users/me/password` (`bcrypt` fuera de locks, `user.password_change_failed` fuera de transacción, `sessionVersion += 1` y `UserSessionRevocationService.revokeAllForUser`). Verificación: E2E de autogestión y rechazo inmediato de access token y refresh cookie tras cambio de contraseña.
11. Añadir `backend/test/users-concurrency.e2e-spec.ts` cubriendo aceptación concurrente del mismo token, creación concurrente de invitaciones para el mismo email, aceptación concurrente con suspensión de organización y cambio de contraseña/baja concurrente con refresh. Verificación: `npm run test:e2e`.
12. Completar documentación Swagger, actualizar `README.md` y `.env.example`, y ejecutar `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run test:e2e` y `npm run migration:show`. Verificación: cero errores y sin migraciones pendientes.

## Criterios de aceptación

- [ ] `PLATFORM_ADMIN` puede crear, listar y revocar invitaciones `MSP_ADMIN` sobre organizaciones `type = MSP` (`ACTIVE` para crear/revocar), y recibe `403` o `404` en cualquier otro rol, `CLIENT` o endpoint de gestión de `/api/users`.
- [ ] `POST /api/invitations` incluye `Cache-Control: no-store`, genera token de 256 bits, guarda solo su SHA-256, revoca invitaciones pendientes previas del mismo `(organizationId, email)`, rechaza usuarios con `isActive = false` (`409`) y retorna `invitationToken` una sola vez.
- [ ] `CLIENT_ADMIN` solo puede invitar, listar y gestionar `CLIENT_USER` de su `CLIENT`; cualquier intento sobre `CLIENT_ADMIN` o fuera de su `CLIENT` retorna `403` o `404` respectivamente.
- [ ] `MSP_ADMIN` puede consultar miembros e invitaciones de su `MSP` y de sus `CLIENT` (incluidas `SUSPENDED`), y puede mutar cuando la organización está `ACTIVE`; sobre organizaciones de otra MSP retorna `404` y registra `auth.cross_tenant_denied`.
- [ ] `POST /api/invitations/preview` (`200 OK`, `Cache-Control: no-store`) retorna `404` genérico ante token inválido, expirado, revocado, aceptado u organización suspendida/eliminada, e indica `existingUser` en caso válido.
- [ ] `POST /api/invitations/accept` ejecuta `bcrypt` fuera de los advisory locks, revalida dentro de la transacción con `email:${normalizedEmail}` y mapea `23505` a `409`; crea `User` + `Membership` si es nuevo o verifica contraseña actual si ya existe, y responde `404` genérico si la invitación o la organización es inválida.
- [ ] `PATCH /api/users/:id/membership` es `no-op` (`200` sin `save` ni auditoría) si no hay cambios, impide desactivar/degradar al último `MSP_ADMIN` activo y auto-modificarse, registra ambos eventos si cambian `role` e `isActive`, y al desactivar revoca solo las sesiones del usuario objetivo vía `UserSessionRevocationService.revokeForUserInOrganizations` sin incrementar `sessionVersion` ni revocar sesiones de otros usuarios.
- [ ] `DELETE /api/users/:id` (`204 No Content`) rechaza con `409` si el usuario tiene cualquier membership (activa o inactiva) fuera del ámbito o es el último `MSP_ADMIN` activo; al confirmar, revoca sus invitaciones pendientes, marca `deletedAt`, incrementa `sessionVersion` y revoca todas sus familias de refresh; responde `404` si ya estaba eliminado.
- [ ] `PATCH /api/users/me/password` prohíbe `trim()` en contraseñas, registra `user.password_change_failed` fuera de transacción si falla `currentPassword`, incrementa `sessionVersion` y revoca todas las familias de refresh del usuario en la misma transacción.
- [ ] `npx tsc --noEmit`, `npm run lint`, pruebas unitarias, pruebas E2E (incluido `users-concurrency.e2e-spec.ts`) y `npm run migration:show` pasan sin errores.

## Decisiones tomadas y descartadas

- **Sí:** Habilitar a `PLATFORM_ADMIN` en `/api/invitations` solo para `MSP_ADMIN` sobre organizaciones `MSP`. Resuelve el bootstrap de la primera cuenta administradora de una MSP sin crear endpoints paralelos.
- **No:** Endpoint separado `/api/platform/msp-bootstrap`. Duplicaría la lógica de `InvitationsService`.
- **Sí:** `POST /api/invitations/preview` con `{ token }` en el body y `Cache-Control: no-store`. Evita filtrar el token secreto de invitación en URLs, logs de acceso HTTP y cachés.
- **No:** `GET /api/invitations/preview?token=...` por query string.
- **Sí:** Ejecutar `bcrypt.compare` / `bcrypt.hash` fuera de advisory locks y revalidar hash/versión dentro de la transacción. Evita retener locks de PostgreSQL durante ~250ms de cómputo CPU de bcrypt.
- **No:** Ejecutar `bcrypt` dentro de la transacción con `pg_advisory_xact_lock`.
- **Sí:** No incrementar `User.sessionVersion` en `PATCH /api/users/:id/membership`. `TenantContextGuard` ya revalida `Membership` y rol efectivo en cada request sin invalidar otras organizaciones legítimas del usuario.
- **No:** Incrementar `sessionVersion` por cambios en una membership individual.

## Riesgos identificados

| Riesgo | Mitigación |
| --- | --- |
| Aceptación o creación concurrente del mismo email/token | Locks ordenados incluyendo `email:${normalizedEmail}` e `invitation:${tokenHash}` + mapeo defensivo `23505 -> 409`. |
| Contención de locks durante operaciones lentas de `bcrypt` | `bcrypt.hash` y `bcrypt.compare` se ejecutan fuera de la transacción y los locks, con revalidación posterior de `passwordHash` y `sessionVersion`. |
| Baja de organización concurrente con aceptación de invitación | Adquisición ordenada de `org:${organizationId}` y `org:${mspId}` (si es `CLIENT`) + revalidación de estado `ACTIVE`. |
| Exposición de `invitationToken` en URLs, logs o cachés | Token en body de `POST /api/invitations/preview`, `Cache-Control: no-store` en `POST /api/invitations` y `preview`, y prohibición de tokens en `AuditLog`. |

## Qué **no** está en esta spec

- Gestión de cuentas `PLATFORM_ADMIN` (pertenece a una futura spec de `platform/`).
- Recuperación de contraseña olvidada (`forgot-password` / `reset-password`).
- Envío de correos electrónicos.
- Vistas, formularios o rutas en `frontend/`.
- Consulta o filtrado de `AuditLog` (pertenece a la Spec 10).
