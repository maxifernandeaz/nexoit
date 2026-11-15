# SPEC 01 — Fundamentos de arquitectura y dominio

> **Estado:** Implementado
> **Depende de:** —
> **Fecha:** 2026-11-14
> **Objetivo:** Definir la arquitectura, el modelo de dominio multi-tenant y las reglas de aislamiento de NexoIT, junto con la estructura del repositorio y los límites de los módulos del MVP, sin implementar código.

## Por qué existe esta spec

NexoIT parte de un repositorio vacío. Antes de escribir la primera línea de código hay que fijar cómo se representa un tenant, cómo se autoriza un acceso y dónde vive cada cosa. Si estas decisiones se improvisan en la primera feature, se pagan con refactors de seguridad en todo el sistema.

Esta spec no produce software: produce decisiones vinculantes. Las specs posteriores las implementan.

## Alcance

**Incluido:**

- Visión y límites del SaaS multi-tenant para MSP.
- Modelo de tenancy con una entidad `Organization` de tipo `MSP` o `CLIENT`.
- Relación usuario–organización mediante `Membership` N:M con roles fijos.
- Nivel de plataforma (`PLATFORM_ADMIN`) fuera de la tenancy, sin acceso implícito a datos de tenants.
- Reglas de aislamiento, autorización y contexto de tenant.
- Estrategia de tokens: access JWT en memoria y refresh en cookie `httpOnly`.
- Estructura del monorepo: `backend/` y `frontend/` planos.
- Frontend: interfaz base prototipada/generada con Lovable sobre React + Vite + Tailwind + `shadcn/ui`, con alias estándar y consumo exclusivo de la API REST.
- Lista y límites de los módulos del MVP.
- Modelo Prisma canónico con modelos, enums, índices y restricciones.
- Modelo de auditoría.
- Convenciones de idioma, nombres y roadmap de specs.

**Fuera del alcance (specs futuras):**

- Código, scaffolding del monorepo, `package.json`, `tsconfig` o migraciones.
- Instalación de dependencias o creación de `docker-compose.yml`.
- Detalle funcional de cada módulo (reglas de negocio, pantallas, endpoints).
- Implementación de login, refresh, logout, invitaciones y envío de emails.
- Facturación, planes, cuotas y reportes.
- Notificaciones, MFA, SSO y roles personalizados.
- Asignación explícita de técnicos por empresa cliente.
- Varias MSP por empresa cliente, autoregistro de MSP o de usuarios cliente.
- App móvil, i18n e integraciones con RMM/PSA.

## Arquitectura y estructura del repositorio

Stack fijado en `AGENTS.md`: NestJS + PostgreSQL + Prisma en backend; React 19 + Vite + TypeScript + Zustand + TanStack Query + Axios + Tailwind v4 + shadcn/ui en frontend.

**Decisión de estructura:** monorepo con dos carpetas planas, sin workspace de paquetes compartidos. El contrato entre capas es OpenAPI generado por `@nestjs/swagger`; los tipos del frontend se mantienen en `frontend/src/types`.

**Decisión de frontend:** la interfaz base (componentes `shadcn/ui`, layouts y vistas) se prototipa y genera con Lovable sobre React + Vite + Tailwind + `shadcn/ui`. El resultado se integra en `frontend/` manteniendo los alias estándar de `shadcn/ui` (`@/components/ui`, `@/features`, `@/hooks`, `@/lib`, `@/types`) y consumiendo exclusivamente la API REST de NestJS mediante Axios (`withCredentials: true`) y TanStack Query. El cliente no contiene lógica de negocio ni conexiones directas a base de datos.

```text
NexoIT/
├─ backend/
│  ├─ prisma/
│  │  └─ schema.prisma
│  ├─ src/
│  │  ├─ modules/
│  │  │  ├─ auth/
│  │  │  ├─ organizations/
│  │  │  ├─ users/
│  │  │  ├─ inventory/
│  │  │  ├─ tickets/
│  │  │  ├─ maintenance/
│  │  │  ├─ dashboard/
│  │  │  ├─ audit/
│  │  │  └─ platform/
│  │  ├─ common/
│  │  │  ├─ guards/
│  │  │  ├─ decorators/
│  │  │  ├─ interceptors/
│  │  │  └─ filters/
│  │  └─ main.ts
│  ├─ test/
│  └─ package.json
├─ frontend/
│  ├─ src/
│  │  ├─ components/
│  │  │  ├─ ui/                  # shadcn/ui (generado por Lovable)
│  │  │  └─ layout/              # layouts y shells de la aplicación
│  │  ├─ features/
│  │  │  ├─ auth/
│  │  │  ├─ organizations/
│  │  │  ├─ inventory/
│  │  │  ├─ tickets/
│  │  │  ├─ maintenance/
│  │  │  ├─ dashboard/
│  │  │  └─ users/
│  │  ├─ pages/                  # vistas por ruta (generadas por Lovable)
│  │  ├─ hooks/                  # hooks de TanStack Query y estado de UI
│  │  ├─ stores/
│  │  │  └─ auth-store.ts        # estado de autenticación en memoria
│  │  ├─ lib/
│  │  │  ├─ api/                 # cliente Axios (withCredentials: true)
│  │  │  └─ utils.ts             # cn() y utilidades de shadcn/ui
│  │  ├─ types/                  # tipos derivados de OpenAPI
│  │  ├─ App.tsx
│  │  └─ main.tsx
│  └─ package.json
├─ specs/
└─ AGENTS.md
```

**Reglas de capas (backend):**

- Controladores: rutas, Swagger y delegación. Nunca `PrismaService`.
- Servicios: lógica de negocio y acceso a datos a través de Prisma.
- `common/`: guards, decoradores, interceptores y filtros transversales.
- Un módulo NestJS por dominio funcional.

**Reglas de capas (frontend):**

- Alias obligatorios, compatibles con `shadcn/ui`: `@/components/ui`, `@/features`, `@/hooks`, `@/lib`, `@/types`; configuración en `components.json` y `tsconfig`.
- `components/ui`: componentes de `shadcn/ui` sin lógica de negocio, tal como los genera Lovable.
- `components/layout` y `pages`: layouts y vistas generadas por Lovable; solo composición visual y navegación.
- `features/`: una carpeta por dominio, con componentes, hooks y servicios propios.
- `hooks/`: hooks de TanStack Query; estado global de UI en Zustand.
- `stores/auth-store.ts`: mantiene el access token exclusivamente en memoria, sin persistencia en `localStorage` ni `sessionStorage`.
- `lib/api`: única capa de comunicación con el backend, mediante Axios con `withCredentials: true`; el access token se adjunta en memoria desde un interceptor.
- `types/`: tipos derivados del contrato OpenAPI; sin modelos de base de datos.
- Sin lógica de negocio, cálculo de permisos ni validaciones autoritativas en el cliente; el frontend oculta, el backend decide.
- Sin acceso directo a base de datos, Prisma, SDKs de servidor ni secretos en el cliente.
- Lovable se usa solo para prototipar/generar la interfaz; los datos simulados se sustituyen por llamadas a la API REST de NestJS con TanStack Query antes de integrar.
- CORS, orígenes permitidos y protección CSRF se especifican en la spec de autenticación.

## Modelo de datos

Modelo canónico Prisma. Esta spec lo define; la implementación crea `backend/prisma/schema.prisma` en una spec posterior.

```prisma
enum OrganizationType {
  MSP
  CLIENT
}

enum OrganizationStatus {
  ACTIVE
  SUSPENDED
}

enum Role {
  PLATFORM_ADMIN
  MSP_ADMIN
  MSP_TECHNICIAN
  CLIENT_ADMIN
  CLIENT_USER
}

model User {
  id             String    @id @default(uuid()) @db.Uuid
  email          String    @unique
  passwordHash   String    @map("password_hash")
  fullName       String    @map("full_name")
  platformRole   Role?     @map("platform_role")
  isActive       Boolean   @default(true) @map("is_active")
  sessionVersion Int       @default(0) @map("session_version")
  deletedAt      DateTime? @map("deleted_at")
  createdAt      DateTime  @default(now()) @map("created_at")
  updatedAt      DateTime  @updatedAt @map("updated_at")

  memberships   Membership[]
  invitations   Invitation[]   @relation("InvitedBy")
  refreshTokens RefreshToken[]
  auditLogs     AuditLog[]

  @@map("users")
}

model Organization {
  id        String             @id @default(uuid()) @db.Uuid
  name      String
  slug      String             @unique
  type      OrganizationType
  status    OrganizationStatus @default(ACTIVE)
  mspId     String?            @db.Uuid @map("msp_id")
  deletedAt DateTime?          @map("deleted_at")
  createdAt DateTime           @default(now()) @map("created_at")
  updatedAt DateTime           @updatedAt @map("updated_at")

  msp        Organization?  @relation("MspClients", fields: [mspId], references: [id], onDelete: Restrict)
  clients    Organization[] @relation("MspClients")

  memberships   Membership[]
  invitations   Invitation[]
  refreshTokens RefreshToken[]
  auditLogs     AuditLog[]

  @@index([mspId])
  @@index([type, status])
  @@map("organizations")
}

model Membership {
  id             String   @id @default(uuid()) @db.Uuid
  userId         String   @db.Uuid @map("user_id")
  organizationId String   @db.Uuid @map("organization_id")
  role           Role
  isActive       Boolean  @default(true) @map("is_active")
  createdAt      DateTime @default(now()) @map("created_at")
  updatedAt      DateTime @updatedAt @map("updated_at")

  user         User         @relation(fields: [userId], references: [id], onDelete: Restrict)
  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Restrict)

  @@unique([userId, organizationId])
  @@index([organizationId, role])
  @@map("memberships")
}

model Invitation {
  id             String    @id @default(uuid()) @db.Uuid
  email          String
  organizationId String    @db.Uuid @map("organization_id")
  role           Role
  tokenHash      String    @unique @map("token_hash")
  invitedById    String    @db.Uuid @map("invited_by_id")
  expiresAt      DateTime  @map("expires_at")
  acceptedAt     DateTime? @map("accepted_at")
  revokedAt      DateTime? @map("revoked_at")
  createdAt      DateTime  @default(now()) @map("created_at")
  updatedAt      DateTime  @updatedAt @map("updated_at")

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  invitedBy    User         @relation("InvitedBy", fields: [invitedById], references: [id], onDelete: Restrict)

  @@index([organizationId, email])
  @@index([expiresAt])
  @@map("invitations")
}

model RefreshToken {
  id             String    @id @default(uuid()) @db.Uuid
  userId         String    @db.Uuid @map("user_id")
  organizationId String?   @db.Uuid @map("organization_id")
  familyId       String    @db.Uuid @map("family_id")
  tokenHash      String    @unique @map("token_hash")
  expiresAt      DateTime  @map("expires_at")
  revokedAt      DateTime? @map("revoked_at")
  createdAt      DateTime  @default(now()) @map("created_at")

  user         User          @relation(fields: [userId], references: [id], onDelete: Restrict)
  organization Organization? @relation(fields: [organizationId], references: [id], onDelete: Restrict)

  @@index([userId, revokedAt])
  @@index([familyId, revokedAt])
  @@index([organizationId, revokedAt])
  @@map("refresh_tokens")
}

model AuditLog {
  id             String   @id @default(uuid()) @db.Uuid
  actorUserId    String?  @db.Uuid @map("actor_user_id")
  organizationId String?  @db.Uuid @map("organization_id")
  action         String
  entityType     String   @map("entity_type")
  entityId       String?  @map("entity_id")
  metadata       Json?
  ipAddress      String?  @map("ip_address")
  userAgent      String?  @map("user_agent")
  createdAt      DateTime @default(now()) @map("created_at")

  actor        User?         @relation(fields: [actorUserId], references: [id], onDelete: Restrict)
  organization Organization? @relation(fields: [organizationId], references: [id], onDelete: Restrict)

  @@index([organizationId, createdAt])
  @@index([actorUserId, createdAt])
  @@map("audit_logs")
}
```

**Invariantes del modelo:**

- `Organization.type = CLIENT` exige `mspId` no nulo; `type = MSP` exige `mspId` nulo. Se refuerza con el `CHECK` SQL versionado definido en “Restricciones SQL versionadas”.
- Las reglas cross-table (que `mspId` apunte a una organización de tipo `MSP` y la correspondencia entre `Membership.role` y `Organization.type`) se garantizan transaccionalmente en la capa de servicio.
- Una empresa cliente pertenece a exactamente una MSP.
- `Organization.type` y `Organization.mspId` son inmutables en el MVP. No se incluyen en DTOs de actualización ni se aceptan en endpoints ordinarios; el servicio rechaza cualquier intento de modificarlos, incluso si el `CHECK` SQL pudiera satisfacerse cambiando ambos a la vez.
- Un cambio de estructura de tenancy (tipo de organización o MSP propietaria) solo puede realizarse mediante un procedimiento controlado fuera de la operación normal: migración o script revisado, análisis de impacto, auditoría y aprobación de seguridad. No es una actualización ordinaria de organización.
- La creación de una `CLIENT` fija `type = CLIENT` y `mspId` en la misma transacción; la creación de una `MSP` fija `type = MSP` y `mspId = NULL`.
- `Membership.role` solo admite `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN` o `CLIENT_USER`.
- `MSP_*` solo en organizaciones `MSP`; `CLIENT_*` solo en organizaciones `CLIENT`.
- `User.platformRole` solo admite `PLATFORM_ADMIN` o `NULL`, y no requiere `Membership`.
- `User.sessionVersion` comienza en `0` y se incrementa transaccionalmente en cada cambio de contraseña y en la desactivación o baja lógica del usuario. El access token incluye el claim `ver` con ese valor; una discrepancia con base de datos invalida el access token de inmediato y exige refresh o nuevo login.
- `Invitation.role` solo admite los cuatro roles de organización (`MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER`). `PLATFORM_ADMIN` nunca puede asignarse mediante una invitación.
- `MSP_ADMIN` y `MSP_TECHNICIAN` solo pueden invitarse a organizaciones `type = MSP`; `CLIENT_ADMIN` y `CLIENT_USER` solo pueden invitarse a organizaciones `type = CLIENT`.
- La correspondencia `Invitation.role` ↔ `Organization.type` se valida transaccionalmente en la capa de servicio tanto al crear como al aceptar la invitación. Una invitación con rol incompatible no puede persistirse ni aceptarse.
- Una invitación solo puede aceptarse si `expiresAt > now`, `revokedAt IS NULL` y `acceptedAt IS NULL`. La aceptación vuelve a validar estado, rol y tipo de organización dentro de la misma transacción que crea la `Membership` y marca `acceptedAt`.
- `User.email` e `Invitation.email` se normalizan siempre con `trim().toLowerCase()` antes de persistir o consultar.
- `User.email` es único global, incluidos usuarios con `deletedAt`; un email no se reutiliza.
- `Organization.slug` es único global.
- Cada inicio de sesión exitoso inaugura una cadena de sesión con un `familyId` UUID v4 propio y un único `RefreshToken` inicial.
- Cada rotación, dentro de una única transacción atómica, marca el token actual con `revokedAt = now` y emite un nuevo `RefreshToken` con el mismo `familyId`, el mismo `userId` y la `organizationId` activa; en una sesión pendiente de selección, `organizationId` permanece `NULL` y no se emite access token operativo.
- Al cambiar de organización activa se revalida el estado, se rota el `RefreshToken` actual actualizando `organizationId` dentro de la misma transacción, sin abrir una nueva familia, y se recalculan `(orgId, mspId, role)` antes de reemitir el access token.
- Si se presenta un token con `revokedAt != null` (reuso o robo), el backend revoca inmediatamente todos los tokens activos de ese `familyId`, incluido el recién emitido si corresponde, y registra `auth.refresh_reused` en `AuditLog`.
- El `logout` revoca todos los tokens activos de la familia actual.
- La desactivación o baja lógica del usuario y el cambio de contraseña incrementan `User.sessionVersion`, revocan todas las familias activas del usuario, incluidas las pendientes, y se confirman en la misma transacción. La suspensión de una organización revoca las familias vinculadas a ella y, si es `MSP`, también las vinculadas a sus `CLIENT`; las familias pendientes se rigen por la revocación condicional definida en “Sesiones pendientes de selección”.
- `AuditLog.actorUserId` y `AuditLog.organizationId` son anulables. `actorUserId` puede ser `NULL` solo para eventos previos a la autenticación o sin actor identificable. `organizationId` puede ser `NULL` para eventos previos a la autenticación, de alcance plataforma o de identidad sin organización activa, por ejemplo `auth.login_failed`, acciones globales de `PLATFORM_ADMIN` o `auth.refresh_reused` de una familia pendiente de selección. En eventos autenticados con organización activa, ambos deben registrarse; nunca se registra el `organizationId` de una organización no relacionada con el evento.
- Las relaciones `AuditLog.actor` y `AuditLog.organization` usan `onDelete: Restrict`. Un borrado físico de un usuario u organización con auditoría asociada falla en base de datos.
- `User` y `Organization` no se eliminan físicamente: usan baja lógica mediante `deletedAt`. Prohibido el borrado físico de entidades vinculadas a auditoría.
- `AuditLog` es estrictamente append-only: sin `UPDATE` ni `DELETE` desde la aplicación; no se eliminan físicamente ni se modifican registros históricos.
- `AuditLog.metadata` jamás debe almacenar contraseñas, hashes de credenciales, tokens ni secretos.

**Restricciones SQL versionadas:**

Los siguientes `CHECK` se incorporan mediante migraciones SQL versionadas. No se crean con `prisma db push` ni se depende de él; la migración inicial de la Spec 02 los incluye y las migraciones posteriores deben preservarlos. Prisma no modela `CHECK` en `schema.prisma`, por lo que se agregan como SQL en la migración correspondiente y se verifican contra `pg_constraint` en las pruebas de infraestructura.

```sql
ALTER TABLE "organizations"
  ADD CONSTRAINT "organizations_msp_id_check"
  CHECK (
    ("type" = 'MSP' AND "msp_id" IS NULL)
    OR ("type" = 'CLIENT' AND "msp_id" IS NOT NULL)
  );

ALTER TABLE "users"
  ADD CONSTRAINT "users_platform_role_check"
  CHECK ("platform_role" IS NULL OR "platform_role" = 'PLATFORM_ADMIN');

ALTER TABLE "memberships"
  ADD CONSTRAINT "memberships_role_check"
  CHECK ("role" IN ('MSP_ADMIN', 'MSP_TECHNICIAN', 'CLIENT_ADMIN', 'CLIENT_USER'));

ALTER TABLE "invitations"
  ADD CONSTRAINT "invitations_role_check"
  CHECK ("role" IN ('MSP_ADMIN', 'MSP_TECHNICIAN', 'CLIENT_ADMIN', 'CLIENT_USER'));
```

- Los literales coinciden exactamente con los valores de los enums Prisma `OrganizationType` y `Role`; PostgreSQL los convierte al tipo enum de la columna. No se usan `@map` en valores de enum.
- `users.platform_role` sigue siendo `Role?`; el `CHECK` restringe el valor no nulo a `PLATFORM_ADMIN` y no requiere un enum nuevo.
- Las reglas cross-table (MSP dueña de tipo `MSP`, correspondencia rol ↔ tipo de organización) no se expresan con estos `CHECK`; se validan transaccionalmente en la capa de servicio.
- Cualquier alta futura de rol exige actualizar el enum Prisma, los `CHECK` de `memberships` e `invitations` y la matriz de roles en una migración revisada.
- La Spec 02 debe crear la migración inicial versionada con estos `CHECK` y una verificación automatizada de su existencia. `prisma db push` no es el mecanismo de creación ni de evolución del esquema.

**Convenciones:**

- IDs UUID v4.
- Tablas en `snake_case` vía `@@map` y columnas escalares compuestas en `snake_case` vía `@map`. Modelos Prisma en `PascalCase`, campos en `camelCase`. Las propiedades virtuales de relación no llevan `@map`. `Organization.mspId` usa `@map("msp_id")` para coincidir con el `CHECK` SQL.
- `createdAt`/`updatedAt` en toda entidad mutable. Excepciones explícitas: `RefreshToken` y `AuditLog` no llevan `updatedAt`; `RefreshToken` solo agrega `revokedAt` y `AuditLog` es append-only. `Invitation` sí incluye `updatedAt`.
- Soft delete solo en `Organization` y `User` mediante `deletedAt`; `Membership` se desactiva con `isActive`.
- Contraseñas con bcrypt (coste 12).
- Tokens de refresh e invitación: 256 bits aleatorios, almacenados como hash SHA-256.

## Reglas de aislamiento y autorización

**Contexto de tenant:**

- El access token es un JWT de 15 minutos con claims: `sub`, `orgId`, `mspId`, `role`, `platformRole`, `ver`, `jti`, `typ`, `iat`, `exp`.
  - MSP: `orgId = Organization.id`, `mspId = Organization.id`.
  - CLIENT: `orgId = Organization.id`, `mspId = Organization.mspId`.
  - PLATFORM_ADMIN: `orgId = null`, `mspId = null`, `platformRole = PLATFORM_ADMIN`.
  - `ver` es `User.sessionVersion` al momento de emitir. Se compara en cada request; si no coincide con el valor vigente, el access token se rechaza y se exige refresh o nuevo login.
- Derivación canónica del ámbito, obligatoria en emisión de JWT, refresh, selección y cambio de organización, validación de claims y consultas agregadas:
  - Organización activa `MSP`: `orgId = Organization.id` y `mspId = Organization.id`.
  - Organización activa `CLIENT`: `orgId = Organization.id` y `mspId = Organization.mspId`, que no puede ser `NULL` por el `CHECK`.
  - `PLATFORM_ADMIN`: `orgId = NULL` y `mspId = NULL`.
- Para una organización `MSP` nunca se copia `Organization.mspId`: ese campo es `NULL` por invariante. El `mspId` de una MSP se deriva de su `id`.
- `mspId` identifica el ámbito MSP de la sesión, pero no autoriza por sí solo consultas agregadas. Una sesión con organización activa `CLIENT` no puede ejecutar endpoints agregados de MSP aunque su claim `mspId` tenga valor; las consultas agregadas requieren organización activa `MSP` y rol efectivo `MSP_ADMIN` o `MSP_TECHNICIAN`.
- En la validación de claims, el backend carga la organización activa y recalcula `(orgId, mspId, role, ver)`. Si el par no coincide con el token, o la organización, el usuario o la MSP no están activos o están eliminados lógicamente, se rechaza la solicitud y se exige refresh o nuevo login.
- La selección de organización solo recibe del cliente el identificador de la organización candidata; el backend deriva `orgId`, `mspId` y `role` y no acepta esos valores desde body, query o header.
- El refresh token es una cookie `nexo_rt` de 7 días, `httpOnly`, `Secure` en producción, `SameSite=Lax`, `Path=/auth`.
- Al cambiar de organización activa se revalidan usuario, membership, organización y MSP, se recalcula `(orgId, mspId, role)` con la derivación canónica y la precedencia de Membership, se reemite el access token y se rota el `RefreshToken` actual actualizando su `organizationId` en la misma transacción.
- El refresh rota en cada uso de forma atómica; la reutilización de un token revocado revoca todos los refresh de su familia.
- El access token vive solo en memoria del cliente. Nunca en `localStorage` ni `sessionStorage`.

**Concurrencia y revocación de sesiones:**

- Rotación, revocación por reuso, logout, cambio de organización, suspensión de organización, desactivación o baja de usuario, cambio de contraseña y creación de familias por login deben ser linealizables respecto de las familias afectadas.
- La serialización no puede limitarse a la fila del refresh token presentado. Debe cubrir la familia completa (`familyId`) y las revocaciones por usuario y organización, de modo que ninguna operación concurrente pueda crear, rotar o dejar vigente un refresh token después de una revocación que deba alcanzarlo.
- Un login que crea una familia revalida, dentro de la misma transacción y del mismo dominio de serialización, `User` activo y no eliminado, `Membership` activa y compatible con el tipo de organización, `Organization` activa y no eliminada y, para `CLIENT`, la MSP activa. Si la revalidación falla, no se crea familia ni token.
- Un refresh concurrente sobre el mismo token tiene un único ganador. Las demás presentaciones del mismo token se consideran reuso y aplican la revocación de familia. El frontend debe serializar el refresh (single-flight) para no presentar el mismo token en paralelo.
- El cambio de contraseña incrementa `User.sessionVersion` y revoca todas las familias en la misma transacción. La baja lógica o desactivación también incrementa `sessionVersion` y revoca todas las familias.
- La revocación por reuso, la suspensión y la baja de usuario registran su evento de auditoría en la misma transacción que la revocación. Las demás revocaciones son atómicas con su efecto y no dejan tokens válidos de familias afectadas.
- La Spec 03 debe definir: mecanismo de serialización; orden total y consistente de bloqueos; prevención o manejo de deadlocks con política de reintento o aborto; revalidación del estado antes de crear una familia; nivel de aislamiento y consistencia transaccional; y pruebas de concurrencia para refresh, logout, reuso, suspensión, baja de usuario, cambio de contraseña y login concurrente con revocación.
- La Spec 03 puede definir una ventana de gracia explícita para refresh concurrente solo si documenta duración, justificación de seguridad y pruebas. Por defecto no existe ventana de gracia.

**Sesiones pendientes de selección:**

- Un login que no fija organización activa crea una familia con `RefreshToken.organizationId = NULL` y no emite access token con claims de tenant. Esa familia solo permite consultar las organizaciones seleccionables y seleccionar una; no habilita acceso operativo.
- El refresh de una familia pendiente rota el refresh token y vuelve a validar `User` activo y no eliminado y que exista al menos una organización seleccionable con `Membership` activa. No emite access token operativo. Si no queda ninguna organización seleccionable, revoca la familia.
- La selección de organización revalida en la misma transacción `User`, `Membership` activa y compatible, `Organization` activa y no eliminada y, para `CLIENT`, la MSP activa. Solo entonces actualiza `organizationId`, deriva `(orgId, mspId, role)` y emite el access token.
- `organizationId = NULL` no identifica por sí solo una sesión pendiente: una sesión de `PLATFORM_ADMIN` también usa `NULL` y solo emite claims de plataforma. El backend distingue ambos casos por `User.platformRole` y el tipo de token; una cuenta `PLATFORM_ADMIN` no obtiene sesión de tenant en el MVP.
- La suspensión de una organización revoca las familias vinculadas a ella y, en el caso de una `MSP`, también las vinculadas a sus `CLIENT`. No revoca por sí sola las familias pendientes, porque no están adheridas a un tenant y podrían servir a otra organización legítima del usuario.
- Si tras la suspensión el usuario no conserva ninguna organización seleccionable fuera del ámbito suspendido, la familia pendiente se revoca en la misma operación de suspensión. Si conserva otras, la familia sigue pendiente, no puede seleccionar la organización suspendida ni sus `CLIENT`, y no obtiene acceso operativo.
- La reactivación de una `MSP` o `CLIENT` no revive familias revocadas. Una familia pendiente que sobrevivió a la suspensión por tener otras organizaciones legítimas solo puede seleccionar la organización reactivada después de la revalidación completa; si la familia fue revocada, el usuario debe iniciar sesión de nuevo.
- Escenario de referencia: usuario MSP inicia sesión y queda pendiente; su MSP se suspende; la familia tiene `organizationId = NULL`; la MSP se reactiva. Si no tenía otra organización seleccionable, la familia fue revocada y no se recupera. Si tenía otra, la familia permanece pendiente y no puede operar en la MSP reactivada sin una nueva selección y revalidación.
- Si en el login no existe ninguna organización seleccionable para un usuario sin `platformRole`, no se crea familia ni se emite refresh token; la respuesta es genérica para no revelar el estado de las organizaciones. `PLATFORM_ADMIN` queda exceptuado porque su sesión es de plataforma y no de tenant.
- Esta decisión no requiere modelos ni columnas nuevas: se implementa con `RefreshToken`, `Membership`, `Organization` y `User`. Si la Spec 03 concluye que una tabla o columna adicional es indispensable, deberá justificarlo y aprobarse una modificación de esta spec antes de implementarlo.

**Precedencia de Membership y rol efectivo:**

- El rol efectivo de una sesión se calcula en el backend y es único. No se combinan ni se suman permisos de varias memberships.
- Organización activa `MSP`: se exige una `Membership` activa `MSP_ADMIN` o `MSP_TECHNICIAN` en esa organización; ese es el rol efectivo. Una `Membership` `CLIENT_*` en una organización `MSP` es inválida y se rechaza.
- Organización activa `CLIENT`: se consideran solo memberships activas compatibles con el tipo `CLIENT`.
  - Si existe `Membership` activa en la MSP dueña (`Organization.mspId`) y también `Membership` activa directa en la `CLIENT`, prevalece la `Membership` de la MSP.
  - Si solo existe `Membership` activa en la MSP dueña, prevalece esa.
  - Si solo existe `Membership` activa directa en la `CLIENT`, prevalece esa.
  - Si no existe ninguna, se deniega el acceso.
- La precedencia MSP solo aplica cuando la `CLIENT` pertenece a esa MSP y ambas memberships están activas. Una membership MSP en otra MSP no otorga acceso ni rol sobre la `CLIENT`. La membership MSP que prevalece es la de la organización `Organization.mspId`, no una membership en la `CLIENT`.
- Ejemplos obligatorios:
  - `MSP_ADMIN` + `CLIENT_USER` en una `CLIENT` de esa MSP → rol efectivo `MSP_ADMIN`.
  - `MSP_TECHNICIAN` + `CLIENT_ADMIN` en una `CLIENT` de esa MSP → rol efectivo `MSP_TECHNICIAN`.
  - Sin `Membership` MSP + `CLIENT_ADMIN` → rol efectivo `CLIENT_ADMIN`.
  - Sin `Membership` MSP + `CLIENT_USER` → rol efectivo `CLIENT_USER`.
- La misma precedencia se aplica en la lista de organizaciones seleccionables, en la emisión del JWT, en los guards y en la autorización contra base de datos. El claim `role` se emite con el rol efectivo y es informativo para el frontend; la autorización usa el rol efectivo vigente en base de datos. Si el claim no coincide, el backend no autoriza basándose en él y exige refresh para alinear la sesión.
- `PLATFORM_ADMIN` queda fuera de esta precedencia: no obtiene rol de tenant ni acceso a datos de tenants.

**Autorización:**

- `orgId` y `mspId` se obtienen solo del token; nunca de body, query o header del cliente.
- En cada request el backend valida contra base de datos: `User` activo y no eliminado, `Membership` activa y compatible con el tipo de organización, `Organization` activa y no eliminada y, si es `CLIENT`, la MSP dueña con `type = MSP` y `status = ACTIVE`. Excepción: las operaciones administrativas de un `MSP_ADMIN` sobre una `CLIENT` suspendida de su MSP se autorizan desde el contexto `MSP` activo, sin habilitar acceso operativo a los datos de la `CLIENT`.
- El `role` del token es informativo para el frontend; la autorización usa el rol efectivo vigente en base de datos, calculado con la precedencia de Membership de esta spec. Si el rol del claim no coincide con el efectivo, no se autoriza con el claim y se exige refresh.
- Si `orgId` es una empresa cliente, el usuario debe tener una `Membership` activa directa en esa empresa (`CLIENT_*`) o una `Membership` activa en su `mspId` (`MSP_*`). Si ambas existen y son activas, prevalece la de la MSP.
- Si `orgId` es una MSP, el usuario debe tener una `Membership` activa con rol `MSP_ADMIN` o `MSP_TECHNICIAN` en esa MSP.
- `PLATFORM_ADMIN` no accede a datos de tenants en el MVP. Sus endpoints viven en `platform/` y no aceptan `orgId` de tenant.
- `PLATFORM_ADMIN` no necesita ni obtiene `Membership` operativa por su rol de plataforma.
- Si una organización MSP está `SUSPENDED`, se bloquea automáticamente el acceso operativo a esa MSP y a todas sus organizaciones CLIENT asociadas, aunque estas últimas estén individualmente `ACTIVE`.
- Todo recurso fuera del ámbito del usuario responde `404`, no `403`, para evitar enumeración.
- Toda consulta Prisma filtra por `organizationId` del contexto. Las consultas agregadas filtran por el `mspId` derivado y solo se permiten con organización activa `MSP` y rol efectivo `MSP_ADMIN` o `MSP_TECHNICIAN`; una sesión `CLIENT` no puede usar su claim `mspId` para ampliar el ámbito.
- Prohibido `findMany`/`findUnique` sin filtro de tenant fuera de `platform/` y `audit/`.
- Los errores no exponen detalles de Prisma ni datos de otras organizaciones.

**Matriz de roles (detalle fino por módulo en su propia spec):**

| Rol | Ámbito | Puede |
| --- | --- | --- |
| `PLATFORM_ADMIN` | Plataforma | Crear, suspender y reactivar MSPs; gestionar admins de plataforma. Sin datos de tenants. |
| `MSP_ADMIN` | Su MSP y sus clientes | Todo en su MSP y sus empresas cliente; crear, suspender y reactivar clientes, invitar staff y usuarios cliente. La administración de una `CLIENT` suspendida se realiza desde el contexto MSP y no habilita acceso operativo a sus datos. |
| `MSP_TECHNICIAN` | Su MSP y sus clientes | Operar inventario, tickets y mantenimiento de sus empresas cliente. Sin gestión de usuarios ni organizaciones. |
| `CLIENT_ADMIN` | Su empresa cliente | Gestionar usuarios `CLIENT_USER` de su empresa y operar los módulos de su empresa. |
| `CLIENT_USER` | Su empresa cliente | Operar lo que su módulo permita; sin gestión de usuarios ni organización. |

**Organizaciones suspendidas:**

- Una `CLIENT` con `status = SUSPENDED` no puede seleccionarse como organización activa. Si se suspende durante una sesión, las requests operativas siguientes se rechazan y las familias vinculadas se revocan.
- Un `MSP_ADMIN` puede administrar una `CLIENT` suspendida de su MSP desde el contexto activo de la MSP: consultar y editar sus datos básicos permitidos, excluyendo `type` y `mspId`, y reactivarla, siempre que la MSP esté `ACTIVE`. Esto no habilita acceso operativo a inventario, tickets, mantenimiento, dashboard ni datos operativos de la `CLIENT` mientras siga suspendida.
- La reactivación de una `CLIENT` no revive familias de refresh revocadas. Los usuarios deben iniciar sesión de nuevo si su familia fue revocada.
- Los accesos operativos a la `CLIENT` permanecen bloqueados hasta que `status = ACTIVE` y, si corresponde, la MSP dueña también esté `ACTIVE`.
- La suspensión de una MSP bloquea el acceso operativo a la MSP y a todas sus `CLIENT`, aunque estén individualmente `ACTIVE`. La reactivación de la MSP no reactiva por sí sola las `CLIENT` suspendidas ni revive familias revocadas.
- Un recurso de una `CLIENT` que no pertenece a la MSP del contexto responde `404`, conforme a la regla general de no enumeración.

**Auditoría obligatoria (mínimo):**

- `organization.created`, `organization.suspended`, `organization.reactivated`.
- `membership.created`, `membership.role_changed`, `membership.deactivated`.
- `invitation.created`, `invitation.accepted`, `invitation.revoked`.
- `user.deleted`.
- `auth.login_failed`, `auth.cross_tenant_denied`, `auth.refresh_reused`.

## Módulos del MVP

Esta spec los declara y delimita; no detalla su comportamiento.

| Módulo | Límite en el MVP |
| --- | --- |
| Auth y sesión | Login, refresh, logout y selección de organización activa. |
| Organizaciones | MSPs creadas por `PLATFORM_ADMIN`; empresas cliente creadas por su MSP; estado y datos básicos. |
| Usuarios y memberships | Invitaciones, roles, activación y baja lógica. |
| Inventario IT | Activos asignados a una empresa cliente, con categoría y estado. |
| Tickets de soporte | Solicitudes con estado y asignación dentro del ámbito MSP/cliente. |
| Mantenimiento | Tareas preventivas programadas por empresa cliente. |
| Dashboard operativo | KPIs básicos de tickets abiertos, activos e intervenciones de mantenimiento en el ámbito activo, sin reportes avanzados. |
| Auditoría | Registro de las operaciones sensibles listadas arriba. |
| Plataforma | Administración de MSPs por `PLATFORM_ADMIN`. |

## Plan de implementación

Esta spec no produce código. Su materialización es documental y de aprobación.

1. Crear `specs/01-fundamentos-arquitectura-y-dominio.md` con este contenido en estado `Borrador`.
2. Crear `specs/.spec-config.yml` con `AutoCreateBranch: true` si no existe.
3. Revisar coherencia con `AGENTS.md` y corregir contradicciones antes de aprobar.
4. Aprobación explícita del usuario; el estado pasa a `Aprobado`.
5. Confirmar que no se creó ningún archivo de código, carpeta `backend/`, carpeta `frontend/`, dependencia ni migración.

## Criterios de aceptación

- [x] La spec define los dos niveles de tenancy y la relación `mspId`.
- [x] `Organization.type` admite solo `MSP` y `CLIENT`, con el `CHECK` SQL de `mspId` documentado explícitamente.
- [x] El modelo Prisma lista los 6 modelos, 3 enums, índices y restricciones únicas, incluyendo `User.sessionVersion`, `Invitation.updatedAt` y los índices de `RefreshToken`.
- [x] `Invitation` incluye `revokedAt` y las condiciones de aceptación (no vencida, no revocada, no aceptada) están escritas.
- [x] `RefreshToken` incluye `familyId`, los índices `@@index([userId, revokedAt])`, `@@index([familyId, revokedAt])` y `@@index([organizationId, revokedAt])`, y las reglas de rotación atómica y revocación de familia.
- [x] Los invariantes de `Membership.role`, `Invitation.role`, `User.platformRole`, normalización de emails y `AuditLog` están escritos.
- [x] `AuditLog` es append-only y su `metadata` prohíbe contraseñas, hashes, tokens y secretos.
- [x] Todos los campos escalares compuestos de los 6 modelos usan `@map` a `snake_case`; las relaciones y campos de una palabra no llevan `@map`.
- [x] `Organization.mspId` usa `@map("msp_id")` y coincide con el `CHECK` SQL.
- [x] `Invitation` prohíbe `PLATFORM_ADMIN` y valida la correspondencia rol ↔ tipo de organización de forma transaccional al crear y aceptar.
- [x] `AuditLog` usa `onDelete: Restrict` en sus relaciones con `User` y `Organization`, y sus reglas de anulabilidad y append-only están documentadas.
- [x] El ciclo de vida de `RefreshToken` define familia por login, rotación atómica, cambio de organización, detección de reuso, logout y revocaciones masivas.
- [x] Los claims del access token, incluido `ver` vinculado a `User.sessionVersion`, y las propiedades de la cookie de refresh están definidos.
- [x] Los claims distinguen MSP, CLIENT y `PLATFORM_ADMIN` con sus valores de `orgId`/`mspId`.
- [x] Las reglas de autorización cubren MSP, empresa cliente y `PLATFORM_ADMIN`, con derivación de `mspId` y precedencia de Membership.
- [x] La suspensión de una MSP bloquea su acceso operativo y el de sus CLIENT asociadas; una `CLIENT` suspendida no es seleccionable y `MSP_ADMIN` puede administrarla y reactivarla desde el contexto MSP sin habilitar acceso operativo.
- [x] La regla de respuesta `404` para recursos fuera de ámbito está escrita.
- [x] La estructura del monorepo usa `backend/` y `frontend/` sin `packages/shared`.
- [x] El árbol no incluye `README.md` y sí incluye los módulos `dashboard/` y `frontend/src/stores/auth-store.ts`.
- [x] La interfaz base se define como prototipada/generada con Lovable sobre React + Vite + Tailwind + `shadcn/ui`.
- [x] La estructura del frontend es compatible con los alias `@/components/ui`, `@/features`, `@/hooks`, `@/lib` y `@/types`.
- [x] El frontend consume exclusivamente la API REST de NestJS mediante Axios (`withCredentials: true`) y TanStack Query.
- [x] El access token se mantiene en memoria en `auth-store.ts`, sin `localStorage` ni `sessionStorage`.
- [x] Se prohíbe lógica de negocio y acceso directo a base de datos en el cliente.
- [x] CORS, orígenes y CSRF quedan diferidos a la spec de autenticación.
- [x] Los 9 módulos del MVP están listados con su límite, incluido `Dashboard operativo`.
- [x] El roadmap de specs 02–10 está definido, con `dashboard-operativo` entre mantenimiento y auditoría.
- [x] La spec no contiene código de aplicación, dependencias instaladas ni archivos de migración; solo define el SQL de los `CHECK` para que la Spec 02 lo materialice.
- [x] No se creó `backend/`, `frontend/` ni `backend/prisma/schema.prisma`.
- [x] La spec es coherente con `AGENTS.md` en stack y reglas de arquitectura.
- [x] La derivación de `mspId` está escrita como regla única y se aplica en emisión de JWT, refresh, selección, validación de claims y consultas agregadas.
- [x] Se prohíbe copiar `Organization.mspId` para una MSP y se documenta que para `MSP` ese campo es `NULL`.
- [x] Las consultas agregadas de MSP exigen organización activa `MSP` y rol efectivo `MSP_*`; una sesión `CLIENT` no puede ampliar ámbito con su claim `mspId`.
- [x] La validación de claims recalcula `(orgId, mspId, role, ver)` y rechaza discrepancias o estados inválidos.
- [x] La spec exige serialización por `familyId` y por usuario/organización para revocaciones, no solo por el token presentado.
- [x] La spec exige que el login revalide el estado del usuario antes de crear una familia.
- [x] La Spec 03 queda obligada a definir mecanismo de serialización, orden de bloqueos, protección frente a deadlocks, revalidación y consistencia transaccional.
- [x] El refresh concurrente tiene un único ganador; las demás presentaciones se tratan como reuso y el frontend usa single-flight.
- [x] Ninguna operación concurrente puede dejar un refresh token válido después de una revocación que deba alcanzarlo.
- [x] La sesión pendiente no emite access token operativo; su refresh solo rota y revalida; la selección revalida todo antes de habilitar acceso.
- [x] La suspensión de una MSP define el tratamiento de familias pendientes sin afectar otras organizaciones legítimas del usuario.
- [x] La reactivación de una organización no revive familias revocadas.
- [x] La precedencia de Membership incluye los cuatro ejemplos y se aplica en selección, JWT, guards y autorización de base de datos.
- [x] `Organization.type` y `Organization.mspId` son inmutables en operaciones ordinarias.
- [x] Los cuatro `CHECK` SQL están definidos, son compatibles con los enums Prisma y se crean en migraciones versionadas, no con `prisma db push`.
- [x] `AuditLog.organizationId` admite `NULL` para sesiones pendientes o eventos de identidad sin organización activa.
- [x] `User.sessionVersion` y el claim `ver` invalidan de inmediato el access token tras cambio de contraseña o baja de usuario.
- [x] `Invitation` incluye `updatedAt` y la excepción de `updatedAt` para `RefreshToken` y `AuditLog` está documentada.
- [x] Se mantienen exclusivamente los 6 modelos y 3 enums canónicos (incluyendo `User.sessionVersion` e `Invitation.updatedAt`), sin agregar tablas adicionales como `RefreshTokenFamily`.
- [x] El estado permanece en `Borrador` hasta aprobación explícita.

## Decisiones tomadas y descartadas

- **Sí:** una entidad `Organization` con `type` y `mspId`. Evita duplicar modelos de scoping.
- **No:** tablas separadas `MspOrganization` y `ClientCompany`. Duplicaba relaciones y autorización.
- **Sí:** `User` global con `Membership` N:M. Permite múltiples organizaciones por identidad y una sola autenticación.
- **No:** un usuario por organización. Fragmentaba identidades y contraseñas.
- **Sí:** `PLATFORM_ADMIN` como `User.platformRole`, fuera de la tenancy. Mantiene el enum de 5 roles sin crear una organización ficticia.
- **No:** `PLATFORM_ADMIN` como `Membership` en una organización reservada. Añadía un tipo de organización no previsto.
- **Sí:** enum fijo de 5 roles. El MVP no necesita editor de permisos.
- **No:** roles personalizados por tenant. Es una spec propia por su complejidad.
- **Sí:** acceso implícito de `MSP_*` a todas las empresas cliente de su MSP. Coincide con la operación real de un MSP.
- **No:** asignación explícita de técnicos por empresa cliente. Se pospone.
- **Sí:** una sola MSP por empresa cliente. Simplifica el scoping a una columna.
- **No:** múltiples MSP por empresa cliente. Requeriría una tabla de relación y reglas de conflicto.
- **Sí:** access token en memoria y refresh en cookie `httpOnly` con rotación. Reduce la exposición a XSS.
- **Sí:** familias de refresh con `familyId` y rotación atómica. La reutilización de un token revocado revoca toda la familia y corta el robo de sesión.
- **No:** tokens en `localStorage` o `sessionStorage`. Expuestos a XSS.
- **No:** sesión server-side con Redis. Añade infraestructura no prevista en el MVP.
- **Sí:** el rol del token no autoriza; se lee de base de datos en cada request. Evita privilegios obsoletos.
- **Sí:** `404` para recursos fuera de ámbito. Evita enumeración entre tenants.
- **Sí:** `PLATFORM_ADMIN` sin acceso a datos de tenants. Reduce el radio de impacto de una cuenta comprometida.
- **Sí:** soft delete en `Organization` y `User`. Conserva historial y auditoría.
- **Sí:** `OrganizationStatus = ACTIVE | SUSPENDED`. Permite bloquear sin borrar.
- **Sí:** la suspensión de una MSP bloquea también a sus organizaciones CLIENT asociadas. Evita operar bajo un tenant suspendido.
- **Sí:** revocación explícita de invitaciones con `revokedAt`. Una invitación vencida, revocada o ya aceptada no puede reutilizarse.
- **Sí:** normalización de emails con `trim().toLowerCase()`. Evita duplicados por mayúsculas o espacios.
- **Sí:** `AuditLog.metadata` sin contraseñas, hashes, tokens ni secretos. Reduce la exposición de datos sensibles en auditoría.
- **Sí:** `Dashboard operativo` dentro del MVP con KPIs básicos. Aporta valor operativo sin entrar en reportes avanzados.
- **Sí:** auditoría con tabla `AuditLog` en el MVP. Es requisito de seguridad multi-tenant.
- **No:** auditoría total de CRUD. Coste alto y poco valor en el MVP.
- **Sí:** alta de MSP manual por `PLATFORM_ADMIN`. Sin registro público ni abuso.
- **Sí:** invitación de usuarios cliente por la MSP, con gestión delegada al `CLIENT_ADMIN`. Todo el flujo de invitaciones queda unificado en la spec `usuarios-y-memberships`.
- **Sí:** monorepo plano `backend/` + `frontend/`. Estructura simple, sin configuración de workspaces.
- **No:** monorepo con `apps/api`, `apps/web` y `packages/shared`. Se descartó por la configuración adicional de workspaces.
- **Sí:** contrato entre capas vía OpenAPI; tipos del frontend en `frontend/src/types`. Sustituye al paquete compartido.
- **Sí:** prototipado/generación de la interfaz base con Lovable sobre React + Vite + Tailwind + `shadcn/ui`. Acelera layouts y vistas sin comprometer el stack acordado.
- **Sí:** alias estándar de `shadcn/ui` (`@/components/ui`, `@/features`, `@/hooks`, `@/lib`, `@/types`). Permite integrar el resultado de Lovable sin reescritura de imports.
- **Sí:** Axios con `withCredentials: true` y TanStack Query como única comunicación con NestJS. Centraliza el acceso a la API y mantiene el refresh en cookie `httpOnly`.
- **No:** lógica de negocio, validaciones autoritativas o acceso a datos en el cliente. La fuente de verdad y la autorización viven en el backend.
- **No:** datos simulados o integraciones de Lovable (por ejemplo, conexiones directas a servicios de datos) en la versión integrada. Todo consumo pasa por la API REST.
- **Sí:** documentos y specs en español; código, tablas y columnas en inglés.
- **Sí:** esquema Prisma canónico dentro de la spec, sin crear archivos.
- **Sí:** esta spec entrega solo el documento; no crea README ni `docs/`.
- **No:** scaffolding del monorepo en esta spec. Contradice “no implementar código ni instalar dependencias”. Se traslada a la spec `infraestructura-y-base-datos`.

## Riesgos

| Riesgo | Mitigación |
| --- | --- |
| Fuga entre tenants por una consulta sin filtro | Guard de tenant, repositorios con scoping obligatorio, `404` fuera de ámbito y tests de aislamiento por módulo. |
| Privilegios obsoletos en el token | Autorización con el rol de base de datos; refresh con rotación y validación de membership en cada request. |
| Duplicación de tipos entre `backend/` y `frontend/` | OpenAPI como contrato; generación de tipos evaluable en una spec futura. |
| Código de Lovable con datos simulados o integraciones no previstas | Revisión obligatoria al integrar: eliminar mocks, conexiones directas a datos y sustituirlas por hooks de TanStack Query sobre `@/lib/api`. |
| `PLATFORM_ADMIN` comprometido | Sin acceso a datos de tenants, endpoints separados y auditoría de todas sus acciones. |
| Crecimiento indefinido de `AuditLog` | Índices por organización y fecha; política de retención en la spec de auditoría. |
| Email único que impide reutilizar una cuenta borrada | Se acepta por diseño; la baja lógica conserva la identidad y evita suplantaciones. |
| Refresh token robado | Rotación atómica por `familyId`, detección de reutilización y revocación de toda la familia de tokens. |
| Invitación vencida, revocada o ya aceptada reutilizada | Validación de `expiresAt`, `revokedAt` y `acceptedAt` en la aceptación; revocación explícita y auditoría. |
| Acceso operativo a una CLIENT bajo una MSP suspendida | Bloqueo en cascada del estado de la MSP en cada request, además del estado individual de la CLIENT. |
| Secretos filtrados en `AuditLog.metadata` | Prohibición explícita de contraseñas, hashes, tokens y secretos; revisión de los metadatos auditados. |
| Emails duplicados por mayúsculas o espacios | Normalización obligatoria con `trim().toLowerCase()` antes de persistir o consultar. |

## Roadmap de specs

Cada una se redacta y aprueba por separado con `/spec`.

| Spec | Slug | Objetivo |
| --- | --- | --- |
| 02 | `infraestructura-y-base-datos` | Scaffolding de `backend/` y `frontend/`, integración de la interfaz base generada con Lovable con alias de `shadcn/ui`, cliente Axios (`withCredentials: true`) y TanStack Query, `docker-compose.yml` para PostgreSQL, configuración de Prisma con migración inicial del modelo canónico, los cuatro `CHECK` SQL versionados y su verificación, `ValidationPipe` global y Swagger. |
| 03 | `auth-y-sesion` | Login, refresh, logout, selección de organización activa, derivación de `mspId`, precedencia de Membership, sesiones pendientes, serialización de refresh y revocaciones, recuperación de contraseña, CORS, orígenes permitidos y protección CSRF. |
| 04 | `organizaciones` | CRUD de MSPs y empresas cliente, estados, administración de `CLIENT` suspendida, inmutabilidad de `type` y `mspId`, y provisión de MSPs por `PLATFORM_ADMIN` y de empresas cliente por su MSP. |
| 05 | `usuarios-y-memberships` | Gestión de usuarios, flujo completo de invitaciones, roles, precedencia de Membership y bajas dentro de cada ámbito. |
| 06 | `inventario-it` | Activos por empresa cliente: categorías, estados y asignación. |
| 07 | `tickets-de-soporte` | Ciclo de vida del ticket, estados, prioridad y asignación. |
| 08 | `mantenimiento` | Tareas preventivas programadas por empresa cliente. |
| 09 | `dashboard-operativo` | KPIs básicos de tickets abiertos, activos e intervenciones de mantenimiento en el ámbito activo, sin reportes avanzados; los agregados MSP solo se permiten desde contexto MSP con rol `MSP_*`. |
| 10 | `auditoria` | Consulta de `AuditLog`, filtros y política de retención. |

## Lo que **no** está en esta spec

- Código, scaffolding, dependencias, migraciones o `docker-compose.yml`.
- Detalle funcional o endpoints de cualquier módulo.
- Autenticación implementada y envío de emails.
- Facturación, planes, cuotas y reportes.
- MFA, SSO y roles personalizados.
- Asignación explícita de técnicos y múltiples MSP por cliente.
- Autoregistro de MSP o de usuarios cliente.
- App móvil, i18n e integraciones externas.

Cada uno de esos puntos, si se aborda, va en su propia spec.
