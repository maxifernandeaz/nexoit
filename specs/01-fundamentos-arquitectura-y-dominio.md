# SPEC 01 — Fundamentos de arquitectura y dominio

> **Estado:** Aprobado
> **Depende de:** —
> **Fecha:** 2026-11-14
> **Objetivo:** Definir la arquitectura, el modelo de dominio multi-tenant y las reglas de aislamiento de NexoIT, junto con la estructura del repositorio y los límites de los módulos del MVP, sin implementar código.

## Historial de cambios

- **v2 (2026-11-15):** Migración estratégica de Prisma a TypeORM (Modelo ORM-agnóstico + Mapeo explícito). Se sustituye la capa de persistencia y el modelo de datos; no se modifican reglas de negocio, dominio ni lógica de autenticación, salvo el `Path` de la cookie de refresh.
- **v1 (2026-11-14):** Versión inicial.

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
- Modelo de datos ORM-agnóstico con las 6 entidades lógicas, enums, atributos, relaciones, índices y restricciones.
- Apéndice de mapeo explícito del modelo a TypeORM.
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

Stack fijado en `AGENTS.md`: NestJS + PostgreSQL + TypeORM (`@nestjs/typeorm`, `pg`) en backend; React 19 + Vite + TypeScript + Zustand + TanStack Query + Axios + Tailwind v4 + shadcn/ui en frontend.

**Capa de persistencia:** se implementa exclusivamente con TypeORM sobre PostgreSQL. Quedan fuera de la lista de tecnologías permitidas Supabase, Drizzle, Sequelize, Mongoose y Prisma.

**Decisión de estructura:** monorepo con dos carpetas planas, sin workspace de paquetes compartidos. El contrato entre capas es OpenAPI generado por `@nestjs/swagger`; los tipos del frontend se mantienen en `frontend/src/types`.

**Decisión de frontend:** la interfaz base (componentes `shadcn/ui`, layouts y vistas) se prototipa y genera con Lovable sobre React + Vite + Tailwind + `shadcn/ui`. El resultado se integra en `frontend/` manteniendo los alias estándar de `shadcn/ui` (`@/components/ui`, `@/features`, `@/hooks`, `@/lib`, `@/types`) y consumiendo exclusivamente la API REST de NestJS mediante Axios (`withCredentials: true`) y TanStack Query. El cliente no contiene lógica de negocio ni conexiones directas a base de datos.

```text
NexoIT/
├─ backend/
│  ├─ src/
│  │  ├─ database/
│  │  │  ├─ entities/            # entidades TypeORM (mapeo explícito)
│  │  │  ├─ migrations/          # migraciones SQL puras, versionadas e inmutables
│  │  │  └─ data-source.ts       # DataSource de TypeORM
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

- Controladores: rutas, Swagger y delegación. Nunca inyectan `DataSource`, `EntityManager` ni repositorios.
- Servicios: lógica de negocio y acceso a datos mediante repositorios TypeORM inyectados (`@InjectRepository(Entity)`).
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
- Sin acceso directo a base de datos, TypeORM, SDKs de servidor ni secretos en el cliente.
- Lovable se usa solo para prototipar/generar la interfaz; los datos simulados se sustituyen por llamadas a la API REST de NestJS con TanStack Query antes de integrar.
- CORS, orígenes permitidos y protección CSRF se especifican en la spec de autenticación.

## Modelo de datos

Modelo de dominio ORM-agnóstico. Esta spec define las entidades lógicas, sus atributos, relaciones, índices e invariantes. El mapeo físico a TypeORM se detalla en el “Apéndice A — Mapeo a TypeORM”. La implementación materializa `backend/src/database/entities/` y `backend/src/database/migrations/` en una spec posterior; esta spec no crea archivos.

**Enums de dominio:**

- `OrganizationType`: `MSP`, `CLIENT`.
- `OrganizationStatus`: `ACTIVE`, `SUSPENDED`.
- `Role`: `PLATFORM_ADMIN`, `MSP_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER`.

**Entidades lógicas (6):**

**`User`** — identidad global, independiente de la organización.

- Atributos: `id` (UUID v4), `email` (texto, único global), `passwordHash` (texto), `fullName` (texto), `platformRole` (`Role`, anulable, solo `PLATFORM_ADMIN`), `isActive` (booleano, por defecto `true`), `sessionVersion` (entero, por defecto `0`), `deletedAt` (timestamp, anulable), `createdAt`, `updatedAt`.
- Relaciones: 1:N con `Membership`, 1:N con `Invitation` como invitador, 1:N con `RefreshToken`, 1:N con `AuditLog` como actor.
- Índices/restricciones: `email` único global; sin borrado físico.

**`Organization`** — organización `MSP` o empresa `CLIENT`.

- Atributos: `id` (UUID v4), `name` (texto), `slug` (texto, único global), `type` (`OrganizationType`), `status` (`OrganizationStatus`, por defecto `ACTIVE`), `mspId` (UUID, anulable, autorreferencia), `deletedAt` (timestamp, anulable), `createdAt`, `updatedAt`.
- Relaciones: autorreferencia N:1 `msp` ↔ 1:N `clients`; 1:N con `Membership`, `Invitation`, `RefreshToken` y `AuditLog`.
- Índices/restricciones: índice por `mspId`; índice compuesto por `(type, status)`; `CHECK` de coherencia `type` ↔ `mspId`.

**`Membership`** — vínculo N:M entre `User` y `Organization` con rol.

- Atributos: `id` (UUID v4), `userId` (UUID), `organizationId` (UUID), `role` (`Role`), `isActive` (booleano, por defecto `true`), `createdAt`, `updatedAt`.
- Relaciones: N:1 con `User` y N:1 con `Organization`, ambas con `ON DELETE RESTRICT`.
- Índices/restricciones: único `(userId, organizationId)`; índice `(organizationId, role)`; `CHECK` de roles de organización.

**`Invitation`** — invitación a incorporarse a una organización.

- Atributos: `id` (UUID v4), `email` (texto), `organizationId` (UUID), `role` (`Role`), `tokenHash` (texto, único), `invitedById` (UUID), `expiresAt` (timestamp), `acceptedAt` (timestamp, anulable), `revokedAt` (timestamp, anulable), `createdAt`, `updatedAt`.
- Relaciones: N:1 con `Organization` y N:1 con `User` como invitador, ambas con `ON DELETE RESTRICT`.
- Índices/restricciones: índice `(organizationId, email)`; índice `(expiresAt)`; `CHECK` de roles de organización; `PLATFORM_ADMIN` prohibido.

**`RefreshToken`** — token de refresco perteneciente a una familia de sesión.

- Atributos: `id` (UUID v4), `userId` (UUID), `organizationId` (UUID, anulable), `familyId` (UUID v4), `tokenHash` (texto, único), `expiresAt` (timestamp), `revokedAt` (timestamp, anulable), `createdAt`. Sin `updatedAt`.
- Relaciones: N:1 con `User` y N:1 con `Organization` (anulable), ambas con `ON DELETE RESTRICT`.
- Índices/restricciones: índice `(userId, revokedAt)`, índice `(familyId, revokedAt)`, índice `(organizationId, revokedAt)`.

**`AuditLog`** — registro de auditoría append-only.

- Atributos: `id` (UUID v4), `actorUserId` (UUID, anulable), `organizationId` (UUID, anulable), `action` (texto), `entityType` (texto), `entityId` (texto, anulable), `metadata` (JSON, anulable), `ipAddress` (texto, anulable), `userAgent` (texto, anulable), `createdAt`. Sin `updatedAt`.
- Relaciones: N:1 con `User` como actor (anulable) y N:1 con `Organization` (anulable), ambas con `ON DELETE RESTRICT`.
- Índices/restricciones: índice `(organizationId, createdAt)`; índice `(actorUserId, createdAt)`; append-only.

**Acceso a datos:** los controladores NUNCA inyectan `DataSource`, `EntityManager` ni repositorios. Los servicios usan repositorios TypeORM inyectados (`@InjectRepository(Entity)`) y encapsulan las transacciones; ningún controlador ejecuta consultas ni conoce detalles de persistencia.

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
- Las relaciones `AuditLog.actor` y `AuditLog.organization` usan `ON DELETE RESTRICT` en la migración SQL. Un borrado físico de un usuario u organización con auditoría asociada falla en base de datos.
- `User` y `Organization` no se eliminan físicamente: usan baja lógica mediante `deletedAt`. Prohibido el borrado físico de entidades vinculadas a auditoría.
- `AuditLog` es estrictamente append-only: sin `UPDATE` ni `DELETE` desde la aplicación; no se eliminan físicamente ni se modifican registros históricos.
- `AuditLog.metadata` jamás debe almacenar contraseñas, hashes de credenciales, tokens ni secretos.

**Restricciones SQL versionadas:**

Los siguientes `CHECK` se incorporan mediante migraciones SQL versionadas y son la única fuente de verdad y el único mecanismo de aplicación de estas restricciones. No se generan desde decoradores de entidad ni desde sincronización automática de esquema. La migración inicial de la Spec 02 los incluye y las migraciones posteriores deben preservarlos. Los `@Check` de TypeORM son solo documentales; las restricciones se verifican contra `pg_constraint` en las pruebas de infraestructura.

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

- Los literales coinciden exactamente con los valores de los enums nativos de PostgreSQL `OrganizationType` y `Role`; PostgreSQL los convierte al tipo enum de la columna. No se renombran ni se usan alias de valores de enum.
- `users.platform_role` usa el enum `Role`; el `CHECK` restringe el valor no nulo a `PLATFORM_ADMIN` y no requiere un enum nuevo.
- Las reglas cross-table (MSP dueña de tipo `MSP`, correspondencia rol ↔ tipo de organización) no se expresan con estos `CHECK`; se validan transaccionalmente en la capa de servicio.
- Cualquier alta futura de rol exige actualizar el enum nativo `Role`, los `CHECK` de `memberships` e `invitations` y la matriz de roles en una migración revisada.
- La Spec 02 debe crear la migración inicial versionada con estos `CHECK` y una verificación automatizada de su existencia. La sincronización automática de esquema de TypeORM (`synchronize: true`, `schema:sync`) está prohibida; las migraciones SQL versionadas son el único mecanismo de creación y evolución del esquema.

**Convenciones:**

- IDs UUID v4 generados por la base de datos mediante `gen_random_uuid()`.
- Tablas y columnas en `snake_case`; entidades en `PascalCase` y propiedades en `camelCase`. El mapeo explícito de cada columna se define en el “Apéndice A — Mapeo a TypeORM”.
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
- El refresh token es una cookie `nexo_rt` de 7 días, `httpOnly`, `Secure` en producción, `SameSite=Lax`, `Path=/api/auth`.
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
- Toda consulta a repositorios TypeORM / QueryBuilder filtra por `organizationId` del contexto. Las consultas agregadas filtran por el `mspId` derivado y solo se permiten con organización activa `MSP` y rol efectivo `MSP_ADMIN` o `MSP_TECHNICIAN`; una sesión `CLIENT` no puede usar su claim `mspId` para ampliar el ámbito.
- Prohibido usar repositorios o `QueryBuilder` sin filtro de tenant fuera de `platform/` y `audit/`.
- Los errores no exponen detalles de TypeORM, de la base de datos ni datos de otras organizaciones.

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
- [x] El modelo de datos ORM-agnóstico lista las 6 entidades lógicas, 3 enums, atributos, relaciones, índices y restricciones únicas, incluyendo `User.sessionVersion`, `Invitation.updatedAt` y los índices de `RefreshToken`.
- [x] `Invitation` incluye `revokedAt` y las condiciones de aceptación (no vencida, no revocada, no aceptada) están escritas.
- [x] `RefreshToken` incluye `familyId`, los índices `(userId, revokedAt)`, `(familyId, revokedAt)` y `(organizationId, revokedAt)`, y las reglas de rotación atómica y revocación de familia.
- [x] Los invariantes de `Membership.role`, `Invitation.role`, `User.platformRole`, normalización de emails y `AuditLog` están escritos.
- [x] `AuditLog` es append-only y su `metadata` prohíbe contraseñas, hashes, tokens y secretos.
- [x] Todos los atributos lógicos de las 6 entidades tienen su mapeo explícito a columnas `snake_case` en el Apéndice A.
- [x] `Organization.mspId` se mapea a `msp_id` y coincide con el `CHECK` SQL.
- [x] `Invitation` prohíbe `PLATFORM_ADMIN` y valida la correspondencia rol ↔ tipo de organización de forma transaccional al crear y aceptar.
- [x] `AuditLog` usa `ON DELETE RESTRICT` en sus relaciones con `User` y `Organization`, y sus reglas de anulabilidad y append-only están documentadas.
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
- [x] No se creó `backend/`, `frontend/`, `backend/src/database/entities/` ni `backend/src/database/migrations/`.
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
- [x] Los cuatro `CHECK` SQL están definidos, son compatibles con los enums nativos de PostgreSQL y se crean en migraciones SQL versionadas, no con sincronización automática de esquema.
- [x] `AuditLog.organizationId` admite `NULL` para sesiones pendientes o eventos de identidad sin organización activa.
- [x] `User.sessionVersion` y el claim `ver` invalidan de inmediato el access token tras cambio de contraseña o baja de usuario.
- [x] `Invitation` incluye `updatedAt` y la excepción de `updatedAt` para `RefreshToken` y `AuditLog` está documentada.
- [x] Se mantienen exclusivamente las 6 entidades y 3 enums canónicos (incluyendo `User.sessionVersion` e `Invitation.updatedAt`), sin agregar tablas adicionales como `RefreshTokenFamily`.
- [x] El Apéndice A fija nomenclatura `snake_case` con `name` explícito, `text` para cadenas, `timestamptz(3)` para timestamps, UUID v4 con `gen_random_uuid()` y `enumName` en enums nativos.
- [x] `User` y `Organization` usan `@DeleteDateColumn` y se exigen pruebas estrictas de que las consultas omiten registros con baja lógica por defecto.
- [x] `password_hash` y `token_hash` usan `select: false` y requieren `addSelect` explícito en el módulo de auth.
- [x] Los `@Check` y `@Index` son documentales; la única fuente de verdad y aplicación de restricciones es la migración SQL pura, versionada e inmutable.
- [x] Se especifica que los controladores nunca inyectan `DataSource`, `EntityManager` ni repositorios.
- [x] La cookie de refresh usa `Path=/api/auth`.
- [x] El estado pasa a `Aprobado` con la aprobación explícita del usuario.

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
- **Sí:** modelo de datos ORM-agnóstico dentro de la spec, sin crear archivos.
- **Sí:** TypeORM (`@nestjs/typeorm`, `pg`) como única capa de persistencia; los controladores nunca inyectan `DataSource`, `EntityManager` ni repositorios.
- **Sí:** mapeo explícito con `name` en `snake_case`, `text`, `timestamptz(3)` y UUID v4 generado con `gen_random_uuid()`.
- **Sí:** migraciones SQL puras, versionadas e inmutables como única fuente de verdad de los `CHECK` e índices; `@Check`/`@Index` son solo documentales.
- **No:** Supabase, Drizzle, Sequelize, Mongoose y Prisma. Se sustituyen por TypeORM.
- **No:** sincronización automática de esquema (`synchronize: true`). Las migraciones versionadas son el único mecanismo de evolución.
- **Sí:** esta spec entrega solo el documento; no crea README ni `docs/`.
- **No:** scaffolding del monorepo en esta spec. El backend se traslada a la spec `infraestructura-y-base-de-datos`; el frontend tendrá su propia spec dedicada en el futuro. Contradice “no implementar código ni instalar dependencias”.

## Riesgos

| Riesgo | Mitigación |
| --- | --- |
| Fuga entre tenants por una consulta sin filtro | Guard de tenant, repositorios con scoping obligatorio, `404` fuera de ámbito y tests de aislamiento por módulo. |
| Filtración de `password_hash` o `token_hash` en respuestas o logs | `select: false` en la entidad, `addSelect` explícito solo en el módulo de auth y prohibición de serializar o registrar estos campos. |
| Consultas que devuelven registros con baja lógica | `@DeleteDateColumn` en `User` y `Organization`, `withDeleted: false` por defecto y pruebas estrictas de repositorios y `QueryBuilder`. |
| Restricciones `CHECK` o índices divergentes entre entidad y base de datos | Migración SQL pura, versionada e inmutable como única fuente de verdad; `@Check`/`@Index` solo documentales y verificación contra `pg_constraint`. |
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
| 02 | `infraestructura-y-base-de-datos` | Infraestructura Backend y Base de Datos (TypeORM): scaffolding de `backend/`, `docker-compose.yml` para PostgreSQL, configuración de TypeORM (`@nestjs/typeorm`, `pg`) con `DataSource`, migración SQL inicial del modelo canónico, los cuatro `CHECK` SQL versionados y su verificación, `ValidationPipe` global y Swagger. |
| 03 | `auth-y-sesion` | Login, refresh, logout, selección de organización activa, derivación de `mspId`, precedencia de Membership, sesiones pendientes, serialización de refresh y revocaciones, recuperación de contraseña, CORS, orígenes permitidos y protección CSRF. |
| 04 | `organizaciones` | CRUD de MSPs y empresas cliente, estados, administración de `CLIENT` suspendida, inmutabilidad de `type` y `mspId`, y provisión de MSPs por `PLATFORM_ADMIN` y de empresas cliente por su MSP. |
| 05 | `usuarios-y-memberships` | Gestión de usuarios, flujo completo de invitaciones, roles, precedencia de Membership y bajas dentro de cada ámbito. |
| 06 | `inventario-it` | Activos por empresa cliente: categorías, estados y asignación. |
| 07 | `tickets-de-soporte` | Ciclo de vida del ticket, estados, prioridad y asignación. |
| 08 | `mantenimiento` | Tareas preventivas programadas por empresa cliente. |
| 09 | `dashboard-operativo` | KPIs básicos de tickets abiertos, activos e intervenciones de mantenimiento en el ámbito activo, sin reportes avanzados; los agregados MSP solo se permiten desde contexto MSP con rol `MSP_*`. |
| 10 | `auditoria` | Consulta de `AuditLog`, filtros y política de retención. |

El Frontend (React 19, Vite, Tailwind CSS v4 y `shadcn/ui`) no forma parte de la Spec 02. Tendrá su propia spec dedicada en el futuro, que cubrirá su scaffolding, tooling, alias de `shadcn/ui`, cliente Axios (`withCredentials: true`), TanStack Query y la integración de la interfaz base generada con Lovable.

## Apéndice A — Mapeo a TypeORM

Este apéndice fija las reglas de mapeo del modelo lógico a TypeORM. No implementa código; obliga a toda implementación futura. La configuración de TypeORM usa `synchronize: false` y las migraciones SQL versionadas son el único mecanismo de creación y evolución del esquema.

1. **Nomenclatura.** Las entidades usan `PascalCase` y las propiedades `camelCase`. Toda columna física se declara en `snake_case` mediante `name` explícito en el decorador: por ejemplo, `@Column({ name: 'msp_id', type: 'uuid' })`. Prohibido delegar la convención a una estrategia global de nombres: cada columna compuesta declara su `name`. Los nombres de tabla también se fijan explícitamente (`users`, `organizations`, `memberships`, `invitations`, `refresh_tokens`, `audit_logs`).

2. **Tipos base.** Las cadenas de texto se mapean a `text`. Los timestamps `created_at`, `updated_at` y `deleted_at` se mapean a `timestamptz(3)` (`timestamp with time zone` con precisión de milisegundos). No se usan tipos implícitos ni `varchar` sin longitud explícita cuando la spec exige `text`.

3. **Identificadores.** Claves primarias de tipo `uuid` (UUID v4). La generación se delega a la base de datos mediante `default: () => 'gen_random_uuid()'`. Las claves no primarias que también son UUID, como `family_id`, usan `@Column({ name: 'family_id', type: 'uuid', default: () => 'gen_random_uuid()' })` cuando corresponda. El backend no genera UUIDs en memoria.

4. **Enums.** Se usan enums nativos de PostgreSQL (`OrganizationType`, `OrganizationStatus`, `Role`). Cada columna de enum declara `type: 'enum'`, el `enum` correspondiente y un `enumName` explícito que coincide con el tipo creado por la migración SQL: `@Column({ name: 'role', type: 'enum', enum: Role, enumName: 'role' })`. Los valores del enum no se renombran ni se usan alias.

5. **Soft Delete.** `User` y `Organization` usan `@DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', precision: 3 })`. Las consultas deben omitir los registros eliminados por defecto (`withDeleted: false`); `withDeleted: true` solo se permite en flujos administrativos o de auditoría explícitamente justificados. Se exigen pruebas estrictas que demuestren que los repositorios y `QueryBuilder` omiten `deleted_at IS NOT NULL` por defecto y que ningún endpoint operativo devuelve registros con baja lógica.

6. **Seguridad de datos.** `password_hash` y `token_hash` se declaran con `select: false` en la entidad para que no se incluyan en consultas por defecto. Su lectura requiere `addSelect` explícito en el módulo de auth (repositorio o `QueryBuilder`), nunca en controladores. Se prohíbe serializar estos campos en respuestas HTTP y registrarlos en logs o auditoría.

7. **CHECKs e índices.** Los decoradores `@Check` y `@Index` de la entidad son solo documentales. La única fuente de verdad y la que aplica las restricciones es la migración SQL pura, versionada e inmutable. Ningún `@Check`/`@Index` sustituye al SQL versionado ni se usa `schema:sync` para crear o evolucionar el esquema. Las pruebas de infraestructura verifican las restricciones contra `pg_constraint`.

8. **Acceso a datos.** Los controladores nunca inyectan `DataSource`, `EntityManager` ni repositorios. Los servicios reciben repositorios TypeORM inyectados con `@InjectRepository(Entity)`. Las transacciones se gestionan en la capa de servicio mediante `DataSource`/`QueryRunner` encapsulados, nunca expuestos al controlador.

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
