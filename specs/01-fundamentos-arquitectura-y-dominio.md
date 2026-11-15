# SPEC 01 — Fundamentos de arquitectura y dominio

> **Estado:** Borrador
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
  id           String    @id @default(uuid()) @db.Uuid
  email        String    @unique
  passwordHash String    @map("password_hash")
  fullName     String    @map("full_name")
  platformRole Role?     @map("platform_role")
  isActive     Boolean   @default(true) @map("is_active")
  deletedAt    DateTime? @map("deleted_at")
  createdAt    DateTime  @default(now()) @map("created_at")
  updatedAt    DateTime  @updatedAt @map("updated_at")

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
  @@index([familyId])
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

- `Organization.type = CLIENT` exige `mspId` no nulo; `type = MSP` exige `mspId` nulo. Se refuerza con `CHECK` en la migración SQL: `(type = 'MSP' AND msp_id IS NULL) OR (type = 'CLIENT' AND msp_id IS NOT NULL)`.
- Las reglas cross-table (que `mspId` apunte a una organización de tipo `MSP` y la correspondencia entre `Membership.role` y `Organization.type`) se garantizan transaccionalmente en la capa de servicio.
- Una empresa cliente pertenece a exactamente una MSP.
- `Membership.role` solo admite `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN` o `CLIENT_USER`.
- `MSP_*` solo en organizaciones `MSP`; `CLIENT_*` solo en organizaciones `CLIENT`.
- `User.platformRole` solo admite `PLATFORM_ADMIN` o `NULL`, y no requiere `Membership`.
- `Invitation.role` solo admite los cuatro roles de organización (`MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER`). `PLATFORM_ADMIN` nunca puede asignarse mediante una invitación.
- `MSP_ADMIN` y `MSP_TECHNICIAN` solo pueden invitarse a organizaciones `type = MSP`; `CLIENT_ADMIN` y `CLIENT_USER` solo pueden invitarse a organizaciones `type = CLIENT`.
- La correspondencia `Invitation.role` ↔ `Organization.type` se valida transaccionalmente en la capa de servicio tanto al crear como al aceptar la invitación. Una invitación con rol incompatible no puede persistirse ni aceptarse.
- Una invitación solo puede aceptarse si `expiresAt > now`, `revokedAt IS NULL` y `acceptedAt IS NULL`. La aceptación vuelve a validar estado, rol y tipo de organización dentro de la misma transacción que crea la `Membership` y marca `acceptedAt`.
- `User.email` e `Invitation.email` se normalizan siempre con `trim().toLowerCase()` antes de persistir o consultar.
- `User.email` es único global, incluidos usuarios con `deletedAt`; un email no se reutiliza.
- `Organization.slug` es único global.
- Cada inicio de sesión exitoso inaugura una cadena de sesión con un `familyId` UUID v4 propio y un único `RefreshToken` inicial.
- Cada rotación, dentro de una única transacción atómica, marca el token actual con `revokedAt = now` y emite un nuevo `RefreshToken` con el mismo `familyId`, el mismo `userId` y la `organizationId` activa.
- Al cambiar de organización activa se rota el `RefreshToken` actual actualizando `organizationId` dentro de la misma transacción, sin abrir una nueva familia.
- Si se presenta un token con `revokedAt != null` (reuso o robo), el backend revoca inmediatamente todos los tokens activos de ese `familyId`, incluido el recién emitido si corresponde, y registra `auth.refresh_reused` en `AuditLog`.
- El `logout` revoca todos los tokens activos de la familia actual.
- La desactivación o baja lógica del usuario, la suspensión de su organización y el cambio de contraseña revocan todos los `RefreshToken` activos afectados.
- `AuditLog.actorUserId` y `AuditLog.organizationId` son anulables únicamente para eventos previos a la autenticación o de alcance plataforma, por ejemplo `auth.login_failed` con email inexistente o acciones globales de `PLATFORM_ADMIN`. En eventos autenticados de tenant ambos deben registrarse.
- Las relaciones `AuditLog.actor` y `AuditLog.organization` usan `onDelete: Restrict`. Un borrado físico de un usuario u organización con auditoría asociada falla en base de datos.
- `User` y `Organization` no se eliminan físicamente: usan baja lógica mediante `deletedAt`. Prohibido el borrado físico de entidades vinculadas a auditoría.
- `AuditLog` es estrictamente append-only: sin `UPDATE` ni `DELETE` desde la aplicación; no se eliminan físicamente ni se modifican registros históricos.
- `AuditLog.metadata` jamás debe almacenar contraseñas, hashes de credenciales, tokens ni secretos.

**Convenciones:**

- IDs UUID v4.
- Tablas en `snake_case` vía `@@map` y columnas escalares compuestas en `snake_case` vía `@map`. Modelos Prisma en `PascalCase`, campos en `camelCase`. Las propiedades virtuales de relación no llevan `@map`. `Organization.mspId` usa `@map("msp_id")` para coincidir con el `CHECK` SQL.
- `createdAt`/`updatedAt` en toda entidad mutable.
- Soft delete solo en `Organization` y `User` mediante `deletedAt`; `Membership` se desactiva con `isActive`.
- Contraseñas con bcrypt (coste 12).
- Tokens de refresh e invitación: 256 bits aleatorios, almacenados como hash SHA-256.

## Reglas de aislamiento y autorización

**Contexto de tenant:**

- El access token es un JWT de 15 minutos con claims: `sub`, `orgId`, `mspId`, `role`, `platformRole`, `jti`, `typ`, `iat`, `exp`.
  - MSP: `orgId = msp.id`, `mspId = msp.id`.
  - CLIENT: `orgId = client.id`, `mspId = client.mspId`.
  - PLATFORM_ADMIN: `orgId = null`, `mspId = null`, `platformRole = PLATFORM_ADMIN`.
- El refresh token es una cookie `nexo_rt` de 7 días, `httpOnly`, `Secure` en producción, `SameSite=Lax`, `Path=/auth`.
- Al cambiar de organización activa se reemite el access token y se rota el `RefreshToken` actual actualizando su `organizationId` en la misma transacción.
- El refresh rota en cada uso de forma atómica; la reutilización de un token revocado revoca todos los refresh de su familia.
- El access token vive solo en memoria del cliente. Nunca en `localStorage` ni `sessionStorage`.

**Autorización:**

- `orgId` y `mspId` se obtienen solo del token; nunca de body, query o header del cliente.
- En cada request el backend valida contra base de datos: `Membership` activa, `User` activo y `Organization.status = ACTIVE`.
- El `role` del token es informativo para el frontend; la autorización usa el rol vigente en base de datos.
- Si `orgId` es una empresa cliente, el usuario debe tener `Membership` en esa empresa (`CLIENT_*`) o `Membership` en su `mspId` (`MSP_*`).
- Si `orgId` es una MSP, el usuario debe tener `Membership` en esa MSP.
- `PLATFORM_ADMIN` no accede a datos de tenants en el MVP. Sus endpoints viven en `platform/` y no aceptan `orgId` de tenant.
- `PLATFORM_ADMIN` no necesita ni obtiene `Membership` operativa por su rol de plataforma.
- Si una organización MSP está `SUSPENDED`, se bloquea automáticamente el acceso operativo a esa MSP y a todas sus organizaciones CLIENT asociadas, aunque estas últimas estén individualmente `ACTIVE`.
- Todo recurso fuera del ámbito del usuario responde `404`, no `403`, para evitar enumeración.
- Toda consulta Prisma filtra por `organizationId` del contexto, o por `mspId` cuando la vista es agregada de la MSP.
- Prohibido `findMany`/`findUnique` sin filtro de tenant fuera de `platform/` y `audit/`.
- Los errores no exponen detalles de Prisma ni datos de otras organizaciones.

**Matriz de roles (detalle fino por módulo en su propia spec):**

| Rol | Ámbito | Puede |
| --- | --- | --- |
| `PLATFORM_ADMIN` | Plataforma | Crear y suspender MSPs; gestionar admins de plataforma. Sin datos de tenants. |
| `MSP_ADMIN` | Su MSP y sus clientes | Todo en su MSP y sus empresas cliente; crear clientes, invitar staff y usuarios cliente. |
| `MSP_TECHNICIAN` | Su MSP y sus clientes | Operar inventario, tickets y mantenimiento de sus empresas cliente. Sin gestión de usuarios ni organizaciones. |
| `CLIENT_ADMIN` | Su empresa cliente | Gestionar usuarios `CLIENT_USER` de su empresa y operar los módulos de su empresa. |
| `CLIENT_USER` | Su empresa cliente | Operar lo que su módulo permita; sin gestión de usuarios ni organización. |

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

- [ ] La spec define los dos niveles de tenancy y la relación `mspId`.
- [ ] `Organization.type` admite solo `MSP` y `CLIENT`, con el `CHECK` SQL de `mspId` documentado explícitamente.
- [ ] El modelo Prisma lista los 6 modelos, 3 enums, índices y restricciones únicas.
- [ ] `Invitation` incluye `revokedAt` y las condiciones de aceptación (no vencida, no revocada, no aceptada) están escritas.
- [ ] `RefreshToken` incluye `familyId`, su índice y las reglas de rotación atómica y revocación de familia.
- [ ] Los invariantes de `Membership.role`, `Invitation.role`, `User.platformRole`, normalización de emails y `AuditLog` están escritos.
- [ ] `AuditLog` es append-only y su `metadata` prohíbe contraseñas, hashes, tokens y secretos.
- [ ] Todos los campos escalares compuestos de los 6 modelos usan `@map` a `snake_case`; las relaciones y campos de una palabra no llevan `@map`.
- [ ] `Organization.mspId` usa `@map("msp_id")` y coincide con el `CHECK` SQL.
- [ ] `Invitation` prohíbe `PLATFORM_ADMIN` y valida la correspondencia rol ↔ tipo de organización de forma transaccional al crear y aceptar.
- [ ] `AuditLog` usa `onDelete: Restrict` en sus relaciones con `User` y `Organization`, y sus reglas de anulabilidad y append-only están documentadas.
- [ ] El ciclo de vida de `RefreshToken` define familia por login, rotación atómica, cambio de organización, detección de reuso, logout y revocaciones masivas.
- [ ] Los claims del access token y las propiedades de la cookie de refresh están definidos.
- [ ] Los claims distinguen MSP, CLIENT y `PLATFORM_ADMIN` con sus valores de `orgId`/`mspId`.
- [ ] Las reglas de autorización cubren MSP, empresa cliente y `PLATFORM_ADMIN`.
- [ ] La suspensión de una MSP bloquea su acceso operativo y el de sus CLIENT asociadas.
- [ ] La regla de respuesta `404` para recursos fuera de ámbito está escrita.
- [ ] La estructura del monorepo usa `backend/` y `frontend/` sin `packages/shared`.
- [ ] El árbol no incluye `README.md` y sí incluye los módulos `dashboard/` y `frontend/src/stores/auth-store.ts`.
- [ ] La interfaz base se define como prototipada/generada con Lovable sobre React + Vite + Tailwind + `shadcn/ui`.
- [ ] La estructura del frontend es compatible con los alias `@/components/ui`, `@/features`, `@/hooks`, `@/lib` y `@/types`.
- [ ] El frontend consume exclusivamente la API REST de NestJS mediante Axios (`withCredentials: true`) y TanStack Query.
- [ ] El access token se mantiene en memoria en `auth-store.ts`, sin `localStorage` ni `sessionStorage`.
- [ ] Se prohíbe lógica de negocio y acceso directo a base de datos en el cliente.
- [ ] CORS, orígenes y CSRF quedan diferidos a la spec de autenticación.
- [ ] Los 9 módulos del MVP están listados con su límite, incluido `Dashboard operativo`.
- [ ] El roadmap de specs 02–10 está definido, con `dashboard-operativo` entre mantenimiento y auditoría.
- [ ] La spec no contiene código ejecutable, dependencias ni migraciones.
- [ ] No se creó `backend/`, `frontend/` ni `backend/prisma/schema.prisma`.
- [ ] La spec es coherente con `AGENTS.md` en stack y reglas de arquitectura.
- [ ] El estado permanece en `Borrador` hasta aprobación explícita.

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
| 02 | `infraestructura-y-base-datos` | Scaffolding de `backend/` y `frontend/`, integración de la interfaz base generada con Lovable con alias de `shadcn/ui`, cliente Axios (`withCredentials: true`) y TanStack Query, `docker-compose.yml` para PostgreSQL, configuración de Prisma con migración inicial del modelo canónico, `ValidationPipe` global y Swagger. |
| 03 | `auth-y-sesion` | Login, refresh, logout, selección de organización activa, recuperación de contraseña, CORS, orígenes permitidos y protección CSRF. |
| 04 | `organizaciones` | CRUD de MSPs y empresas cliente, estados y provisión por `PLATFORM_ADMIN`. |
| 05 | `usuarios-y-memberships` | Gestión de usuarios, flujo completo de invitaciones, roles y bajas dentro de cada ámbito. |
| 06 | `inventario-it` | Activos por empresa cliente: categorías, estados y asignación. |
| 07 | `tickets-de-soporte` | Ciclo de vida del ticket, estados, prioridad y asignación. |
| 08 | `mantenimiento` | Tareas preventivas programadas por empresa cliente. |
| 09 | `dashboard-operativo` | KPIs básicos de tickets abiertos, activos e intervenciones de mantenimiento en el ámbito activo, sin reportes avanzados. |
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
