# SPEC 04 — Organizaciones, jerarquía multi-tenant, estados y baja lógica

> **Estado:** Approved
> **Depende de:** SPEC 01, SPEC 02, SPEC 03
> **Fecha:** 2026-11-23
> **Objetivo:** Implementar en el backend la creación, consulta, edición, suspensión, reactivación y baja lógica de organizaciones MSP y CLIENT, con aislamiento por ámbito, jerarquía MSP/CLIENT y revocación transaccional de sesiones.

## Historial de cambios

- **v1 (2026-11-23):** Versión inicial.
- **v2 (2026-11-23):** Precisión de validaciones, revalidación del actor, revocación de CLIENT eliminadas y reintentos por `LockSetChangedError`.
- **v3 (2026-11-23):** Ajustes de auditoría de contratos existentes: normalización de search (?search= no produce 400), rechazo seguro de null en UpdateOrganizationDto, atomicidad explícita en POST MSP, locks de CLIENT hijas en DELETE MSP, y regla estricta de comparación de claves requeridas vs adquiridas en conjuntos dinámicos de locks.

## Por qué existe esta spec

La Spec 01 fijó la jerarquía `Organization` MSP/CLIENT, la inmutabilidad de `type` y `mspId`, la matriz de roles, el bloqueo operativo en cascada y las reglas de baja lógica. La Spec 02 materializó las entidades y la migración inicial. La Spec 03 implementó login, refresh, selección de organización y los guards que revalidan el estado de la organización en cada request, y delegó explícitamente a esta spec la suspensión y reactivación de organizaciones.

Sin esta spec existe el modelo pero no hay forma de crear una MSP, crear una empresa cliente, suspenderla, reactivarla o darla de baja. Tampoco existe el procedimiento transaccional que revoca las familias de refresh cuando una organización deja de ser operable. El módulo `auth` ya revalida los efectos, pero nadie los produce.

Esta spec convierte esas decisiones en el contrato ejecutable de `/api/organizations` y en el procedimiento de revocación por organización que reutilizará la Spec 05 para bajas de usuarios y memberships.

## Alcance

**Incluido:**

- Módulo `organizations` en `backend/src/modules/organizations/`.
- Siete endpoints bajo `/api/organizations`: crear, listar, ver detalle, editar datos básicos, eliminar lógicamente, suspender y reactivar.
- Creación de MSP por `PLATFORM_ADMIN` y de CLIENT por `MSP_ADMIN` desde su MSP activa, con `type` y `mspId` derivados del actor.
- Edición de `name` y `slug`; `type`, `mspId`, `status` y `deletedAt` no se aceptan en DTOs.
- Suspensión y reactivación idempotentes, con la matriz de roles y el bloqueo operativo en cascada de la Spec 01, sin cascada de `status`.
- Baja lógica con precondiciones, sin restauración y sin borrado físico.
- Revocación transaccional de familias de refresh al suspender y eliminar, incluida la revocación condicional de familias pendientes.
- Aislamiento por ámbito: `PLATFORM_ADMIN` solo ve MSPs; `MSP_ADMIN` ve su MSP y sus CLIENT; el resto de roles no accede al módulo.
- Auditoría de creación, edición, suspensión, reactivación, eliminación y accesos cross-tenant.
- Reutilización de `common/utils/advisory-lock.util.ts` y `common/utils/transaction-retry.util.ts`.
- Serialización de suspensiones con login, refresh, select y logout mediante locks de organización y usuario.
- Documentación Swagger, pruebas unitarias, E2E y E2E de concurrencia contra `nexoit_test`.
- Actualización de `README.md`.

**Fuera del alcance (specs futuras):**

- Frontend y cualquier estado de organizaciones en `frontend/`.
- Invitaciones, alta de usuarios, memberships, cambios de rol y bajas de usuario. Pertenecen a `usuarios-y-memberships`.
- Revocación o bloqueo por invitaciones pendientes. La Spec 05 deberá rechazar su aceptación sobre organizaciones suspendidas o eliminadas.
- Cambio de `type`, cambio de `mspId`, traslado de una CLIENT a otra MSP o múltiples MSP por CLIENT.
- Restauración de organizaciones con baja lógica.
- Borrado físico o purga de datos.
- Operaciones masivas, exportación y edición por lote.
- Datos operativos de inventario, tickets y mantenimiento. Las Specs 06–09 deberán extender las precondiciones de baja o definir sus propias restricciones.
- Consulta, filtros y retención de `AuditLog`. Pertenecen a la Spec 10.
- Búsqueda insensible a acentos, índices de texto o extensiones de PostgreSQL.
- Cambios de rate limiting, CORS, CSRF o política de contraseñas.
- Entidades, columnas, enums, índices o migraciones nuevas.

## Decisiones heredadas que no se reabren

- `Organization.type` y `Organization.mspId` son inmutables en el MVP.
- Las MSPs las crea `PLATFORM_ADMIN`; las CLIENT las crea su MSP.
- `MSP_ADMIN` administra su MSP y sus empresas cliente; `MSP_TECHNICIAN` no gestiona organizaciones.
- Una MSP `SUSPENDED` bloquea el acceso operativo a ella y a todas sus CLIENT; las CLIENT conservan su `status` individual.
- Una CLIENT `SUSPENDED` no es seleccionable, pero `MSP_ADMIN` puede consultarla, editarla y reactivarla desde el contexto de su MSP.
- La reactivación no reactiva CLIENT en cascada ni revive familias de refresh revocadas.
- `User` y `Organization` usan baja lógica; no se eliminan físicamente.
- Recurso fuera de ámbito responde `404`, no `403`.
- `PLATFORM_ADMIN` no accede a datos operativos de tenants.
- Prohibido `any`, `synchronize: true` y acceso a persistencia desde controladores.
- Las migraciones SQL versionadas son la única fuente de verdad del esquema.

## Modelo de datos

Esta spec **no introduce entidades, columnas, enums, índices ni migraciones**. Reutiliza `Organization`, `Membership`, `RefreshToken`, `User` y `AuditLog` tal como los materializó la Spec 02.

Estructuras nuevas en memoria y en el contrato HTTP:

```ts
type OrganizationActor =
  | { mode: 'PLATFORM'; userId: string }
  | { mode: 'MSP'; userId: string; mspId: string };

type OrganizationResponse = {
  id: string;
  name: string;
  slug: string;
  type: OrganizationType;
  status: OrganizationStatus;
  mspId: string | null;
  createdAt: string;   // ISO 8601
  updatedAt: string;   // ISO 8601
};

type OrganizationListMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

type OrganizationListResponse = {
  items: OrganizationResponse[];
  meta: OrganizationListMeta;
};

type OrganizationRequestContext = {
  ipAddress: string | null;
  userAgent: string | null;
};
```

DTOs de entrada:

```ts
class CreateOrganizationDto {
  name: string; // requerido, 2–120 tras trim, sin caracteres de control
  slug: string; // requerido, 3–60 tras trim + lowercase, kebab-case ASCII
}

class UpdateOrganizationDto {
  name?: string;
  slug?: string;
} // PartialType(CreateOrganizationDto), al menos uno presente; name: null y slug: null se rechazan explícitamente en el servicio

class ListOrganizationsQueryDto {
  page?: number;                 // por defecto 1, mínimo 1
  limit?: number;                // por defecto 20, 1–100
  status?: OrganizationStatus;   // ACTIVE | SUSPENDED
  search?: string;               // 1–100 tras trim; si tras trim es "", se normaliza a undefined; ILIKE en name y slug
}
```

Convenciones:

- `OrganizationResponse` nunca incluye `deletedAt`.
- Las fechas se serializan como `ISOString`; Swagger usa `format: date-time`.
- `meta.totalPages` es `0` cuando `total` es `0`; en otro caso `Math.ceil(total / limit)`.
- El orden del listado es `name ASC, id ASC`.
- Los DTOs se documentan con Swagger y se validan con el `ValidationPipe` global estricto.
- `name: null` y `slug: null` deben rechazarse con `400`. `@IsOptional()` de `class-validator` (añadido por `PartialType`) no es suficiente para rechazar `null`, ya que omite validaciones tanto para `undefined` como para `null`. Por ello, el servicio debe realizar una validación explícita antes de persistir comprobando si los campos contienen `null`.
- La transformación de los DTOs debe distinguir estrictamente entre `undefined`, `null` y valores `string`. `@Transform` no debe convertir `null` en `""` (lo que enmascararía el `null` o causaría errores de longitud engañosos). La implementación debe utilizar comprobaciones de tipos seguras (por ejemplo, `typeof value === 'string'`, `value === null`), sin `any` ni conversiones de tipos injustificadas. Los campos omitidos (`undefined`) en la petición deben seguir siendo válidos en un `PATCH`.
- `type`, `mspId`, `status` y `deletedAt` no existen en ningún DTO de entrada.
- `name` se normaliza con `trim()`; `slug` con `trim().toLowerCase()`. No se colapsan espacios internos ni se autogeneran guiones.
- `name` rechaza caracteres de control Unicode (`\p{Cc}`), incluidos tabuladores y saltos de línea, después del `trim()`.
- `slug` debe cumplir `^[a-z0-9]+(?:-[a-z0-9]+)*$`: solo ASCII minúsculo y dígitos, sin guiones consecutivos ni en los extremos.
- `search` se normaliza mediante `trim()`. Si el resultado de la normalización es una cadena vacía `""` (o el valor original estaba compuesto únicamente por espacios), se convierte en `undefined`. `@IsOptional()` omite la validación de longitud en ese caso, por lo que `?search=` y `?search=    ` no producen HTTP 400 y equivalen a un filtro ausente. Si el valor tras `trim()` no es vacío, debe cumplir los límites de longitud establecidos (`@MinLength(1)` y `@MaxLength(100)`).
- Las reglas de longitud, formato y control se evalúan sobre el valor ya normalizado, no sobre el valor crudo. El DTO normaliza con `@Transform` antes de los validadores y el servicio repite la normalización y la validación de `name`/`slug` antes de persistir.

## Contrato de `/api/organizations`

### Reglas comunes

- Todos los endpoints exigen bearer JWT válido. No usan cookie ni CSRF.
- El controlador se protege con `OrganizationAccessGuard` a nivel de clase.
- Los guards globales de la Spec 03 se ejecutan antes: `AuthThrottlerGuard` → `JwtAuthGuard` → `TenantContextGuard` → `RolesGuard`.
- `OrganizationAccessGuard` autoriza únicamente dos modos:
  - **Plataforma:** `platformRole = PLATFORM_ADMIN`, `orgId = NULL`, `mspId = NULL` y `role = NULL`.
  - **MSP:** `platformRole = NULL`, `orgId !== NULL`, `orgId === mspId` y `role = MSP_ADMIN`.
- Cualquier otro contexto autenticado recibe `403 { "statusCode": 403, "message": "Acceso denegado" }`.
- El actor se deriva exclusivamente de `AuthContext`; nunca de body, query ni cabecera.
- El parámetro `:id` se valida con `ParseUUIDPipe` versión 4. Un formato inválido responde `400`.
- Las mutaciones abren transacción, adquieren locks y revalidan el objetivo dentro de ella con `withDeleted: true`.
- La revalidación del actor en modo MSP usa `SessionService.resolveEffectiveContext(userId, mspId, manager)` contra la MSP del contexto, no contra el objetivo, y exige `orgId = mspId` y rol efectivo `MSP_ADMIN`.
- La revalidación del actor en modo plataforma usa `SessionService.findUserForSessionValidation(userId)` antes de abrir la transacción y exige `platformRole = PLATFORM_ADMIN`, `isActive = true`, `deletedAt = null` y `sessionVersion = AuthContext.sessionVersion`.
- Si la revalidación del actor falla, responde `401 { "statusCode": 401, "message": "Sesión inválida o expirada" }`.
- Las lecturas no abren transacción ni adquieren locks; usan el estado validado por los guards globales.
- Un `409` nunca expone SQL, nombres de constraints ni datos de otra organización.
- El rate limiting aplica el throttler global `default` de 100 peticiones por minuto por IP; no se crea un throttler nuevo.

### `POST /api/organizations`

Request:

```json
{ "name": "Acme Soporte", "slug": "acme-soporte" }
```

Comportamiento:

1. Aplica el modo del actor.
2. En modo plataforma (`PLATFORM_ADMIN`):
   - Revalida el actor antes de abrir la transacción con `SessionService.findUserForSessionValidation(userId)` y exige `platformRole = PLATFORM_ADMIN`, `isActive = true`, `deletedAt = null` y `sessionVersion = AuthContext.sessionVersion`. Si falla, responde `401`.
   - Abre una transacción con `runWithTransactionRetry` (aislamiento `READ COMMITTED`). No se requieren locks de organización para crear una MSP.
   - Verifica la unicidad de `slug` contra `organizations` incluyendo eliminadas lógicamente.
   - Persiste la organización MSP con `type = MSP`, `mspId = NULL` y `status = ACTIVE`.
   - Registra el evento de auditoría `organization.created` utilizando el mismo `EntityManager` de la transacción.
   - La persistencia y la auditoría se confirman o revierten conjuntamente (garantía de atomicidad idéntica a la creación de CLIENT).
3. En modo MSP (`MSP_ADMIN`):
   - Abre transacción con `runWithTransactionRetry`, adquiere `org:<mspId>` y revalida el actor con `SessionService.resolveEffectiveContext(userId, mspId, manager)`; exige `orgId = mspId` y rol efectivo `MSP_ADMIN`. Si falla, responde `401`.
   - Verifica la unicidad de `slug` contra `organizations` incluyendo eliminadas lógicamente.
   - Persiste la organización CLIENT con `type = CLIENT`, `mspId = AuthContext.orgId` y `status = ACTIVE`.
   - Registra el evento de auditoría `organization.created` utilizando el mismo `EntityManager` de la transacción.
   - La persistencia y la auditoría se confirman o revierten conjuntamente.
4. Responde `201` con `OrganizationResponse`.

La creación de una MSP no crea memberships ni un administrador inicial. Esa responsabilidad pertenece a la Spec 05.

Errores: `400`, `401`, `403`, `409` por slug duplicado, `429`, `503`.

### `GET /api/organizations`

Query:

```text
?page=1&limit=20&status=ACTIVE&search=acme
```

- `page` y `limit` se convierten desde string con `@Type(() => Number)`, porque `enableImplicitConversion` está desactivado.
- `search` se normaliza mediante `trim()`. Si el resultado tras `trim()` es `""` (o compuesto únicamente por espacios), se normaliza a `undefined`, por lo que `?search=` y `?search=    ` equivalen a un filtro ausente y no producen HTTP 400.
- Si `search` contiene un valor no vacío tras `trim()`, debe tener entre 1 y 100 caracteres; escapa primero `\` y luego `%` y `_` antes de construir el patrón y usa `ILIKE` con `ESCAPE '\'`.
- La búsqueda es case-insensitive y sensible a acentos. No se usa `unaccent`.
- Ámbito plataforma: organizaciones `type = MSP`, no eliminadas.
- Ámbito MSP: la organización activa (`id = orgId`) más sus CLIENT (`type = CLIENT AND mspId = orgId`), incluidas las suspendidas y excluidas las eliminadas.
- El filtro `status` se combina con el ámbito y con `search`.
- Responde `200` con `OrganizationListResponse`.

Si `page`, `limit` o `status` son inválidos, responde `400`.

### `GET /api/organizations/:id`

- Resuelve el objetivo dentro del ámbito del actor.
- Devuelve organizaciones suspendidas, siempre que estén en ámbito y no eliminadas.
- Responde `200` con `OrganizationResponse`.
- Responde `404` si no existe, está eliminada o queda fuera de ámbito.

### `PATCH /api/organizations/:id`

Request:

```json
{ "name": "Acme Soporte Sur", "slug": "acme-soporte-sur" }
```

- `name` y `slug` son opcionales, pero el body debe contener al menos uno con un valor válido. `{}` responde `400 { "statusCode": 400, "message": "Debe indicar al menos un campo editable" }`. Enviar `name: null` o `slug: null` debe ser rechazado explícitamente con `400`. Los campos omitidos (`undefined`) siguen siendo válidos en un `PATCH`.
- `name` conserva su validación de creación. `slug` conserva normalización, formato y unicidad global.
- Solo se actualizan los campos enviados. Un valor idéntico al actual no genera cambio ni auditoría.
- `PLATFORM_ADMIN` edita MSPs. `MSP_ADMIN` edita su propia MSP activa y sus CLIENT, incluidas las suspendidas.
- Abre transacción con `runWithTransactionRetry`, adquiere `org:<targetId>` y, para una CLIENT, también `org:<mspId>`, y revalida actor y objetivo.
- Verifica el slug contra todas las organizaciones, incluidas las eliminadas, excluyendo al propio objetivo.
- Un `23505` de `organizations.slug` se mapea a `409 El slug ya está en uso`.
- Audita `organization.updated` en la misma transacción si cambió al menos un campo.
- Responde `200` con `OrganizationResponse`.

Errores: `400`, `401`, `403`, `404`, `409`, `429`, `503`.

### `DELETE /api/organizations/:id`

- `PLATFORM_ADMIN` puede eliminar MSPs. `MSP_ADMIN` puede eliminar CLIENT de su MSP.
- `MSP_ADMIN` no puede eliminar su propia MSP: responde `403`.
- Funciona desde `ACTIVE` o `SUSPENDED`; no exige suspensión previa.
- Abre transacción con `runWithTransactionRetry`:
  - Para una CLIENT: adquiere `org:<mspId>` y `org:<clientId>`, y revalida actor y objetivo bajo locks.
  - Para una MSP: adquiere los locks de organización necesarios para la MSP (`org:<mspId>`) y todas sus CLIENT hijas (`org:<clientId>`), incluidas las eliminadas lógicamente, mediante el mecanismo canónico (`acquireAdvisoryLocks`) y en orden numérico ascendente, para coordinar con los flujos de autenticación que operan sobre esas organizaciones y proteger la revocación de sus sesiones. Dentro de la transacción se debe volver a leer el conjunto de organizaciones bajo locks; si aparecen nuevas claves de lock requeridas que no fueron adquiridas, se lanza `LockSetChangedError` para que `runWithTransactionRetry` reintente la transacción completa, sin introducir una segunda política de reintentos. Revalida actor y objetivo bajo locks.
- Precondiciones:
  - MSP: cero CLIENT no eliminadas, incluidas las suspendidas, y cero memberships activas en la MSP o en cualquiera de sus CLIENT, incluidas las eliminadas lógicamente.
  - CLIENT: cero memberships activas en la CLIENT.
  - Las memberships con `isActive = false` no bloquean.
- Si falla una precondición, responde `409` con:
  - `No se puede eliminar la organización porque tiene empresas cliente asociadas`.
  - `No se puede eliminar la organización porque tiene memberships activas`.
- Si una MSP incumple ambas precondiciones, prevalece el mensaje de empresas cliente asociadas.
- Aplica baja lógica (`deletedAt = now`); nunca borra físicamente.
- Revoca las sesiones descritas en “Revocación de sesiones”.
- Audita `organization.deleted` en la misma transacción.
- Responde `204` sin body.

El `slug` de una organización eliminada sigue reservado por la restricción única global. No se reutiliza y no existe restauración.

Errores: `401`, `403`, `404`, `409`, `429`, `503`.

### `POST /api/organizations/:id/suspend`

- `PLATFORM_ADMIN` suspende MSPs. `MSP_ADMIN` suspende CLIENT de su MSP.
- `MSP_ADMIN` no puede suspender su propia MSP: responde `403`.
- Abre transacción, adquiere los locks de “Concurrencia y transacciones”, revalida actor y objetivo.
- Si el objetivo ya está `SUSPENDED`, responde `200` con el estado actual, sin revocar de nuevo ni auditar.
- Cambia `status` a `SUSPENDED`.
- Aplica la revocación de sesiones descrita en “Revocación de sesiones”.
- Audita `organization.suspended` en la misma transacción.
- Responde `200` con `OrganizationResponse`.

Suspender una MSP **no** cambia el `status` de sus CLIENT. Las CLIENT siguen `ACTIVE` en base de datos, pero dejan de ser operables y seleccionables mientras la MSP esté suspendida.

Errores: `401`, `403`, `404`, `429`, `503`.

### `POST /api/organizations/:id/reactivate`

- `PLATFORM_ADMIN` reactiva MSPs. `MSP_ADMIN` reactiva CLIENT de su MSP.
- `MSP_ADMIN` no puede reactivar su propia MSP: responde `403`.
- Abre transacción, adquiere `org:<targetId>` y, para una CLIENT, también `org:<mspId>`, y revalida actor y objetivo.
- Para una CLIENT, revalida que su MSP propietaria sea `MSP`, esté `ACTIVE`, no esté eliminada y coincida con `AuthContext.mspId`. Si el actor dejó de tener contexto válido sobre la MSP, responde `401 { "statusCode": 401, "message": "Sesión inválida o expirada" }`.
- Si el objetivo ya está `ACTIVE`, responde `200` con el estado actual, sin auditar.
- Cambia `status` a `ACTIVE`.
- No emite tokens, no revoca sesiones y no revive familias revocadas.
- Audita `organization.reactivated` en la misma transacción.
- Responde `200` con `OrganizationResponse`.

La reactivación de una MSP no reactiva CLIENT suspendidas. Cada CLIENT conserva y recupera su estado individual.

Errores: `401`, `403`, `404`, `429`, `503`.

### Códigos y cuerpos de error

| Código | Mensaje | Cuándo |
| --- | --- | --- |
| `400` | Detalle de `class-validator` | DTO o query inválidos, `null` en campos, UUID malformado, PATCH vacío |
| `401` | `Sesión inválida o expirada` | Bearer inválido, usuario inactivo o eliminado, `sessionVersion` desactualizado, organización activa suspendida o eliminada, o MSP propietaria de la organización activa suspendida o eliminada |
| `403` | `Acceso denegado` | Rol fuera de la matriz, MSP_ADMIN en contexto CLIENT, MSP_ADMIN sobre su propia MSP en suspend/reactivate/delete |
| `404` | `Organización no encontrada` | Objetivo inexistente, eliminado o fuera de ámbito |
| `409` | `El slug ya está en uso` | Slug duplicado, incluso contra una organización eliminada |
| `409` | `No se puede eliminar la organización porque tiene empresas cliente asociadas` | Baja de MSP con CLIENT no eliminadas |
| `409` | `No se puede eliminar la organización porque tiene memberships activas` | Baja con memberships activas |
| `429` | `Demasiadas solicitudes` | Límite global superado, con `Retry-After` |
| `503` | `Servicio no disponible` | Reintentos de transacción agotados |

Ningún error expone mensajes de TypeORM, nombres de constraints, SQL ni datos de otras organizaciones.

## Autorización, aislamiento y estados

### Resolución del actor

| Contexto validado | Modo | Puede |
| --- | --- | --- |
| `platformRole = PLATFORM_ADMIN`, `orgId = NULL`, `mspId = NULL`, `role = NULL` | Plataforma | Listar, crear, ver, editar, suspender, reactivar y eliminar MSPs |
| `platformRole = NULL`, `orgId !== NULL`, `orgId === mspId`, `role = MSP_ADMIN` | MSP | Listar su MSP y sus CLIENT; crear, ver, editar, suspender, reactivar y eliminar CLIENT; ver y editar su propia MSP activa; no suspender, reactivar ni eliminar su propia MSP |
| Cualquier otro | — | `403` |

- Un `MSP_ADMIN` con organización activa CLIENT recibe `403`; debe seleccionar su MSP para gestionar organizaciones.
- `MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER` reciben `403`.
- La lectura de la organización activa para el frontend sigue disponible en `/api/auth/me` y `/api/auth/organizations`.

### Resolución del objetivo

| Modo | MSP objetivo | CLIENT objetivo |
| --- | --- | --- |
| Plataforma | Permitida si no está eliminada | `404` + auditoría cross-tenant |
| MSP | Su propia MSP activa: `GET` y `PATCH`; `suspend`, `reactivate` y `DELETE` responden `403`. Otra MSP: `404` + auditoría | Sus CLIENT no eliminadas: todas las operaciones. Otra CLIENT: `404` + auditoría |

- Una organización eliminada se trata como inexistente: `404` sin auditoría cross-tenant.
- Una organización suspendida es visible y editable por quien tiene ámbito sobre ella, salvo que sea la organización activa del actor: en ese caso `TenantContextGuard` responde `401` antes de llegar al controlador.
- `PLATFORM_ADMIN` no puede leer ni mutar CLIENT. Hacerlo responde `404` y audita `auth.cross_tenant_denied`.
- `MSP_ADMIN` no puede acceder a otra MSP ni a CLIENT de otra MSP.
- `orgId` y `mspId` nunca se aceptan desde el cliente.
- `type`, `mspId`, `status` y `deletedAt` nunca se aceptan en `POST` ni `PATCH`.
- El `404` por ámbito prevalece sobre cualquier detalle del recurso.
- El `403` se reserva a roles o contextos sin permiso, no a recursos de otro tenant.

### Estados y transiciones

| Estado inicial | Operación | Resultado |
| --- | --- | --- |
| `ACTIVE` | `suspend` | `SUSPENDED`, revocación y auditoría |
| `SUSPENDED` | `suspend` | `200` idempotente, sin cambios ni auditoría |
| `SUSPENDED` | `reactivate` | `ACTIVE`, auditoría, sin revocación |
| `ACTIVE` | `reactivate` | `200` idempotente, sin cambios ni auditoría |
| `ACTIVE` o `SUSPENDED` | `DELETE` | Baja lógica si se cumplen precondiciones |
| Eliminada | Cualquiera | `404` |

- Las transiciones de estado no se ejecutan mediante `PATCH`.
- `PATCH` nunca cambia `status`.

## Revocación de sesiones

La revocación se ejecuta dentro de la misma transacción que el cambio de estado o la baja lógica. Un fallo al escribir la auditoría revierte la operación completa.

### Suspensión

Al suspender una organización:

1. Se calcula el conjunto afectado:
   - CLIENT: `{ clientId }`.
   - MSP: `{ mspId }` más todas sus CLIENT, incluidas las eliminadas lógicamente, para cubrir tokens residuales.
2. Se revocan todos los `RefreshToken` activos cuyo `organizationId` pertenezca al conjunto afectado (`revokedAt = now`).
3. Se consideran los usuarios con al menos una `Membership` activa en alguna organización afectada, incluidas las memberships residuales de CLIENT eliminadas.
4. Para cada uno de esos usuarios, se calculan sus organizaciones seleccionables vigentes con `SessionService.getSelectableOrganizations(userId, manager)`.
5. Si el usuario no conserva ninguna organización seleccionable fuera del conjunto afectado, se revocan todos sus refresh tokens pendientes activos (`organizationId IS NULL`).
6. Si conserva al menos una organización seleccionable fuera del conjunto afectado, su familia pendiente sobrevive y podrá seleccionar esa otra organización.

El cambio de `status` del objetivo se escribe en la misma transacción antes de calcular `getSelectableOrganizations`; la relectura ya ve la organización suspendida y no la cuenta como seleccionable.

A efectos de esta spec, un refresh token "activo" es aquel con `revokedAt IS NULL`; la expiración no se usa para filtrar revocaciones ni conteos. Un token pendiente es aquel con `organizationId IS NULL AND revokedAt IS NULL`.

Los access tokens no se persisten ni se mantienen en lista negra. `TenantContextGuard` revalida el estado en cada request y responde `401` en la siguiente petición tras la suspensión.

### Eliminación lógica

- Se revocan todos los refresh tokens activos cuyo `organizationId` sea el objetivo.
- Si se elimina una MSP, se revocan además los tokens activos de sus CLIENT, incluidas las eliminadas lógicamente, para cubrir estados residuales.
- No se revoca ninguna familia pendiente por la baja: las precondiciones exigen cero memberships activas en el objetivo o, para una MSP, en sus CLIENT, por lo que la baja no altera la seleccionabilidad de ninguna organización que el usuario conserve.
- Un usuario con membership inactiva en la organización eliminada no gana ni pierde acceso por esta operación.

### Reactivación

- No revoca tokens.
- No revive familias revocadas.
- No incrementa `User.sessionVersion`.
- Los usuarios deben iniciar sesión de nuevo si su familia fue revocada durante la suspensión.

### Invitaciones

Esta spec no lee ni modifica `invitations`. La Spec 05 deberá rechazar la aceptación de una invitación cuando su organización esté suspendida, eliminada o su MSP no esté activa.

## Concurrencia y transacciones

### Nivel y reintentos

- Nivel de aislamiento `READ COMMITTED`.
- Todas las mutaciones se ejecutan con `runWithTransactionRetry`, ampliado con una opción opcional `isRetryable`.
- La opción combina `isRetryablePostgresError` con `LockSetChangedError`; el comportamiento por defecto del util no cambia.
- Se reintenta ante `40P01`, `40001` o `LockSetChangedError`, con máximo 3 intentos totales, backoff de 50 a 200 ms y jitter.
- Agotados los intentos, `Logger.error` sin datos sensibles y `503` genérico.
- Los errores `23505` de la restricción única de `slug` se mapean a `409` y no se reintentan.

### Locks

Se reutiliza `acquireAdvisoryLocks` de `common/utils/advisory-lock.util.ts` con los recursos:

```text
org:<organizationId>
user:<userId>
```

Nunca se adquiere un lock fuera del util. Todas las claves de una operación se ordenan ascendentemente por valor numérico antes de adquirirse.

| Operación | Recursos |
| --- | --- |
| Listar y ver detalle | Ninguno |
| Crear MSP | Ninguno; la unicidad de `slug` la garantiza la base de datos |
| Crear CLIENT | `org:<mspId>` |
| Editar MSP propia | `org:<mspId>` |
| Editar CLIENT | `org:<mspId>`, `org:<clientId>` |
| Suspender CLIENT | `org:<mspId>`, `org:<clientId>`, `user:<userId>` de cada usuario con membership activa en la CLIENT |
| Suspender MSP | `org:<mspId>`, `org:<clientId>` de cada CLIENT, incluidas las eliminadas lógicamente, `user:<userId>` de cada usuario con membership activa en el conjunto afectado |
| Reactivar CLIENT | `org:<mspId>`, `org:<clientId>` |
| Reactivar MSP | `org:<mspId>` |
| Eliminar CLIENT | `org:<mspId>`, `org:<clientId>` |
| Eliminar MSP | `org:<mspId>`, `org:<clientId>` de cada CLIENT hija, incluidas las eliminadas lógicamente |

### Conjunto dinámico de locks en suspensiones y bajas de MSP

El conjunto de organizaciones hijas (en bajas y suspensiones de MSP) y de usuarios (en suspensiones) que se bloquea depende del estado vigente en base de datos. Para no romper el orden ascendente de locks:

1. Dentro de la transacción, se leen el objetivo, sus CLIENT (incluidas las eliminadas lógicamente) y, en el caso de suspensiones, los usuarios con membership activa en el conjunto afectado, sin locks.
2. Se construyen todas las claves `org:` y `user:` requeridas y se adquieren en una única llamada ordenada mediante `acquireAdvisoryLocks`.
3. Con los locks adquiridos, se releen objetivo, CLIENT y (en suspensiones) memberships y usuarios.
4. **Comparación estricta de conjuntos dinámicos:** La detección de cambios se realiza comparando el conjunto de claves requeridas releídas contra el conjunto de claves efectivamente adquiridas. No se debe utilizar únicamente la cantidad de elementos para determinar si el conjunto cambió.
   - *Ejemplo:* Si el conjunto adquirido fue `{org:A, org:B}` y el conjunto releído es `{org:A, org:C}`, aunque ambos tengan exactamente dos elementos, `org:C` no está bloqueado.
   - Si aparece cualquier clave nueva requerida que no esté entre las adquiridas, se lanza el error interno `LockSetChangedError` y se hace rollback. El error llega a la función `isRetryable` de `runWithTransactionRetry`, que reintenta la transacción completa desde el inicio.
   - Si desaparecen claves que ya no son requeridas, se continúa con los locks adquiridos de más; los locks sobrantes son inofensivos y se liberan automáticamente al finalizar la transacción.
5. El reintento por `LockSetChangedError` comparte el máximo de 3 intentos totales y la misma política de backoff con jitter que los errores de PostgreSQL en `runWithTransactionRetry`. Agotados los 3 intentos, responde `503`. No se debe introducir una segunda política de reintentos.

Este procedimiento garantiza que una CLIENT creada concurrentemente, o una membership activada concurrentemente, no quede fuera de la revocación, siempre que la Spec 05 adquiera `org:<organizationId>` antes de activar una membership. Sin ese lock, una activación podría commitear después de la relectura y antes del commit de la suspensión.

### Relectura obligatoria

- Dentro de la transacción y con los locks adquiridos se revalidan el actor (modo MSP) y el objetivo.
- En modo MSP, el actor se revalida con `SessionService.resolveEffectiveContext(userId, mspId, manager)` usando la MSP del contexto y el `manager` de la transacción.
- En modo plataforma, la revalidación del actor ocurrió antes de abrir la transacción; dentro solo se relee el objetivo.
- El objetivo se relee con `withDeleted: true` para distinguir inexistente, eliminado y fuera de ámbito.
- No se reutiliza ninguna entidad leída antes de adquirir los locks.

### Casos obligatorios de concurrencia

- Dos `suspend` simultáneos del mismo objetivo: un único `organization.suspended`, estado final `SUSPENDED` y ninguna sesión activa del ámbito.
- `select` concurrente hacia una CLIENT y suspensión de esa CLIENT: al terminar, no queda ningún token activo con `organization_id` de la CLIENT y no se emite access token utilizable.
- `refresh` de una sesión de CLIENT concurrente con la suspensión de su MSP: al terminar, no queda ningún token activo de la familia.
- `login` de un usuario cuya única organización es la MSP suspendida concurrente con la suspensión: o el login responde `401`, o su familia pendiente queda revocada; nunca sobrevive una familia pendiente sin organización seleccionable.
- Creación de CLIENT concurrente con la suspensión de su MSP: o la creación responde `401`, o la CLIENT se crea antes y la suspensión la alcanza; nunca queda una CLIENT creada después del commit de la suspensión.
- Baja de MSP concurrente con creación de CLIENT: si gana la creación, la baja responde `409`; si gana la baja, la creación responde `401`.
- Dos creaciones concurrentes con el mismo `slug`: exactamente una responde `201` y la otra `409`.

## Auditoría

`AuditModule` ya existe. Esta spec solo agrega eventos y metadatos permitidos.

| Acción | `entityType` | `entityId` | `organizationId` | `metadata` |
| --- | --- | --- | --- | --- |
| `organization.created` | `Organization` | Nueva organización | Nueva organización | `{ type, mspId }` |
| `organization.updated` | `Organization` | Organización | Organización | `{ changedFields, previousName, previousSlug }` |
| `organization.suspended` | `Organization` | Organización | Organización | `{ previousStatus, affectedClients, revokedTenantSessions, revokedPendingSessions }` |
| `organization.reactivated` | `Organization` | Organización | Organización | `{ previousStatus }` |
| `organization.deleted` | `Organization` | Organización | Organización | `{ previousStatus }` |
| `auth.cross_tenant_denied` | `Organization` | Organización intentada | `NULL` | `{ attemptedOrganizationId, method, actorMode }` |

Reglas:

- `organization.created`, `organization.updated`, `organization.suspended`, `organization.reactivated` y `organization.deleted` se escriben en la misma transacción que su efecto, con el `EntityManager` de la transacción.
- `auth.cross_tenant_denied` se escribe fuera de la transacción de la operación, para que el rollback del `404` no elimine el registro. Si la escritura de auditoría falla, se registra el error con `Logger` y la respuesta sigue siendo `404`; no se modificó ningún dato.
- `auth.cross_tenant_denied` se emite solo cuando la organización objetivo existe y no está eliminada. Un UUID inexistente o eliminado responde `404` sin auditoría cross-tenant.
- `actorUserId` es el usuario autenticado en todos los eventos.
- `ipAddress` y `userAgent` provienen de la request; `userAgent` se trunca con la regla existente de 512 puntos de código.
- `metadata` nunca contiene contraseñas, hashes, tokens ni secretos.
- `changedFields` contiene solo `name`, `slug` o ambos, en ese orden.
- `affectedClients` es el número de CLIENT distintas de la MSP incluidas en el conjunto afectado, incluidas las eliminadas lógicamente. Para una CLIENT suspendida es `0`.
- `revokedTenantSessions` es el número de refresh tokens con `organizationId` en el conjunto afectado que se revocaron en la operación.
- `revokedPendingSessions` es el número de refresh tokens pendientes (`organizationId IS NULL`) que se revocaron en la operación.
- `actorMode` es `PLATFORM` o `MSP`; `method` es el método HTTP en mayúsculas.
- No se audita una edición sin cambios ni un `suspend`/`reactivate` idempotente.

## Dependencias y configuración

### Dependencias

No se instalan dependencias nuevas.

- Se reutilizan `@nestjs/common`, `@nestjs/swagger`, `class-validator`, `class-transformer`, `typeorm`, `@nestjs/typeorm`, `@nestjs/passport` y `@nestjs/jwt`.
- Se reutilizan `SessionService`, `AuditService`, `advisory-lock.util.ts` y `transaction-retry.util.ts`.

### Variables de entorno

No se agregan variables. Se conservan `DATABASE_URL`, `PORT`, `JWT_ACCESS_SECRET`, `JWT_ACCESS_TTL`, `CORS_ORIGIN`, `TRUST_PROXY`, `THROTTLING_ENABLED` y `TEST_DATABASE_URL`.

### Base de datos

- No se crean entidades, columnas, enums, índices ni migraciones.
- No se ejecuta `synchronize`.
- `npm run migration:show` debe seguir sin pendientes después de la implementación.
- Las pruebas E2E siguen usando `nexoit_test`, `backend/test/helpers/setup-env.ts`, `backend/test/helpers/test-db.ts` y el seguro fail-fast existente.

### Documentación

- Swagger documenta los siete endpoints, los DTOs, `Authorization: Bearer`, los códigos `400`, `401`, `403`, `404`, `409`, `429` y `503`.
- `README.md` documenta los endpoints, las reglas de actor, las transiciones de estado y los comandos de verificación.

## Estructura de archivos

```text
backend/
├─ src/
│  ├─ app.module.ts                              # importa OrganizationsModule
│  └─ modules/
│     └─ organizations/
│        ├─ dto/
│        │  ├─ create-organization.dto.ts
│        │  ├─ list-organizations-query.dto.ts
│        │  ├─ organization-list-response.dto.ts
│        │  ├─ organization-response.dto.ts
│        │  └─ update-organization.dto.ts
│        ├─ guards/
│        │  ├─ organization-access.guard.ts
│        │  └─ organization-access.guard.spec.ts
│        ├─ organization-session-revocation.service.ts
│        ├─ organization-session-revocation.service.spec.ts
│        ├─ organizations.controller.ts
│        ├─ organizations.errors.ts
│        ├─ organizations.module.ts
│        ├─ organizations.service.ts
│        ├─ organizations.service.spec.ts
│        └─ organizations.constants.ts
└─ test/
   ├─ organizations-concurrency.e2e-spec.ts
   ├─ organizations-crud.e2e-spec.ts
   └─ organizations-isolation.e2e-spec.ts
```

Archivos existentes que se modifican:

- `backend/src/app.module.ts`: importa `OrganizationsModule`.
- `backend/src/common/utils/transaction-retry.util.ts`: añade la opción opcional `isRetryable` sin cambiar el comportamiento por defecto.
- `README.md`: documenta el módulo, sus reglas y los comandos de verificación.

No se modifican `backend/src/database/entities/`, `backend/src/database/migrations/`, los guards globales, el módulo `auth` ni el módulo `audit`.
- `AuthModule` ya exporta `SessionService`, cuyos métodos (`findUserForSessionValidation`, `getSelectableOrganizations`, `resolveEffectiveContext`) son públicos, tipados y admiten `EntityManager`. `OrganizationsModule` importa `AuthModule` sin dependencias circulares.
- `AuditModule` ya exporta `AuditService`, cuyo método `record` tipa `action: string`, admite `EntityManager` y sus comprobaciones de seguridad de metadata admiten todas las acciones y metadatos de esta spec.

## Plan de implementación

1. Crear `OrganizationsModule`, los DTOs con normalización segura de `search` (`?search=` y `?search=   ` normalizados a `undefined`) y validación explícita de `null`, `OrganizationAccessGuard`, `organizations.constants.ts`, `organizations.errors.ts` y registrar el módulo en `AppModule`; añadir la opción `isRetryable` a `runWithTransactionRetry`. Verificación: `npx tsc --noEmit` y `npm run lint` pasan; `GET /api/health` sigue público.
2. Implementar la derivación de `OrganizationActor` y la resolución de objetivo por ámbito, con tests unitarios de las combinaciones plataforma/MSP/MSP-en-contexto-CLIENT y de `404` vs `403`. Verificación: `npm test`.
3. Implementar `GET /api/organizations` con paginación, filtros, búsqueda escapada y orden estable; y `GET /api/organizations/:id`. Verificación: E2E de listado, meta, filtros, búsqueda con `%` y detalle.
4. Implementar `POST /api/organizations` para MSP (`PLATFORM_ADMIN`, revalidación previa, transacción y auditoría atómicas) y CLIENT (`MSP_ADMIN`, locks de `org:<mspId>`, transacción y auditoría atómicas) con `type`/`mspId` derivados, unicidad de slug y mapeo de `23505` a `409`. Verificación: E2E de creación, duplicado y campos prohibidos.
5. Implementar `PATCH /api/organizations/:id` con `PartialType`, rechazo de body vacío, rechazo explícito y seguro de `name: null` o `slug: null` en servicio sin `any`, inmutabilidad de `type`/`mspId`/`status`, mapeo de `23505` a `409` y auditoría `organization.updated`. Verificación: E2E de edición, duplicado y no-op.
6. Implementar `POST /:id/suspend` para CLIENT: locks, cambio de estado, revocación de tokens ligados a la CLIENT y auditoría. Verificación: E2E de suspensión e idempotencia.
7. Implementar `POST /:id/suspend` para MSP: conjunto afectado con CLIENT, locks dinámicos comparando claves requeridas contra efectivamente adquiridas, revocación condicional de familias pendientes y reintento por `LockSetChangedError` sin segunda política de reintentos. Verificación: unitarias de revocación y E2E de suspensión de MSP.
8. Implementar `POST /:id/reactivate` para MSP y CLIENT, con idempotencia, revalidación de la MSP propietaria y ausencia de revocación. Verificación: E2E de reactivación, `401` si el contexto dejó de ser válido y no cascada.
9. Implementar `DELETE /api/organizations/:id` con precondiciones, adquisición ordenada de locks (para MSP incluye todas sus CLIENT hijas, incluidas las eliminadas lógicamente, con reintento por `LockSetChangedError`), baja lógica, revocación de tokens y auditoría `organization.deleted`. Verificación: E2E de baja permitida y bloqueada por CLIENT o memberships.
10. Implementar la auditoría `auth.cross_tenant_denied` fuera de la transacción y cubrir la matriz completa de aislamiento. Verificación: E2E de plataforma→CLIENT, MSP→otra MSP, MSP→CLIENT ajena, objetivo inexistente y eliminado.
11. Añadir `organizations-concurrency.e2e-spec.ts` con los siete casos obligatorios, usando `backend/test/helpers/setup-env.ts`, `backend/test/helpers/test-db.ts` y `truncateAll()`. Verificación: `npm run test:e2e`.
12. Completar Swagger y `README.md`, y ejecutar `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run test:e2e` y `npm run migration:show`. Verificación: no hay pendientes de migración ni errores.

## Criterios de aceptación

- [ ] Existe `backend/src/modules/organizations/` con controlador, servicio, guard, servicio de revocación y DTOs, y `AppModule` importa `OrganizationsModule`.
- [ ] `PLATFORM_ADMIN` puede listar, crear, ver, editar, suspender, reactivar y eliminar MSPs.
- [ ] `MSP_ADMIN` con organización activa MSP puede listar su MSP y sus CLIENT, crear CLIENT, y ver, editar, suspender, reactivar y eliminar sus CLIENT.
- [ ] `MSP_ADMIN` puede ver y editar su propia MSP activa, pero `suspend`, `reactivate` y `DELETE` sobre ella responden `403`.
- [ ] Un `MSP_ADMIN` con organización activa CLIENT recibe `403` en todos los endpoints del módulo.
- [ ] `MSP_TECHNICIAN`, `CLIENT_ADMIN` y `CLIENT_USER` reciben `403`.
- [ ] `PLATFORM_ADMIN` recibe `404` al intentar leer o mutar una CLIENT y se audita `auth.cross_tenant_denied`.
- [ ] `MSP_ADMIN` recibe `404` al intentar acceder a otra MSP o a CLIENT de otra MSP y se audita `auth.cross_tenant_denied`.
- [ ] Un objetivo inexistente o eliminado responde `404` sin auditoría cross-tenant.
- [ ] La creación de MSP fija `type = MSP`, `mspId = NULL` y `status = ACTIVE`.
- [ ] La creación de CLIENT fija `type = CLIENT`, `mspId = AuthContext.orgId` y `status = ACTIVE`.
- [ ] `POST` y `PATCH` rechazan `type`, `mspId`, `status` y `deletedAt` con `400`.
- [ ] `name` se normaliza con `trim`, exige 2–120 caracteres y rechaza caracteres de control `\p{Cc}`.
- [ ] `slug` se normaliza con `trim().toLowerCase()`, exige 3–60, cumple `^[a-z0-9]+(?:-[a-z0-9]+)*$` y unicidad global.
- [ ] Un slug duplicado, incluida una organización eliminada, responde `409` con `El slug ya está en uso`.
- [ ] `PATCH` con body vacío responde `400` con `Debe indicar al menos un campo editable`.
- [ ] `PATCH` con `name: null` o `slug: null` responde `400` mediante validación explícita segura (sin `any`), distinguiendo `undefined` de `null` y sin transformar `null` en `""`.
- [ ] `PATCH` solo actualiza los campos enviados y no genera auditoría si los valores no cambian.
- [ ] `GET /api/organizations` usa `page`/`limit`, con defaults 1/20, máximo 100, y devuelve `items` y `meta` con `total` y `totalPages`.
- [ ] El listado ordena por `name ASC, id ASC`.
- [ ] El filtro `status` admite `ACTIVE` y `SUSPENDED`; un valor inválido responde `400`.
- [ ] `search` es case-insensitive sobre `name` y `slug`, escapa `%`, `_` y `\`, y no es insensible a acentos; un valor vacío o solo espacios tras `trim` se normaliza a `undefined` y no responde `400`.
- [ ] El listado de plataforma devuelve solo MSPs no eliminadas.
- [ ] El listado MSP devuelve su propia MSP más sus CLIENT no eliminadas, incluidas las suspendidas.
- [ ] `GET /:id` devuelve organizaciones suspendidas dentro de ámbito y excluye las eliminadas.
- [ ] Suspender una CLIENT cambia su estado a `SUSPENDED` y revoca sus sesiones.
- [ ] Suspender una MSP cambia solo su estado; sus CLIENT conservan `ACTIVE` en base de datos.
- [ ] Suspender una MSP revoca las sesiones de la MSP y de todas sus CLIENT, incluidas las eliminadas lógicamente.
- [ ] Suspender revoca las familias pendientes de usuarios que no conservan ninguna organización seleccionable fuera del ámbito suspendido.
- [ ] Suspender conserva las familias pendientes de usuarios que conservan otra organización seleccionable.
- [ ] Repetir `suspend` sobre una organización ya suspendida responde `200` sin auditoría adicional.
- [ ] Reactivar una organización cambia su estado a `ACTIVE` y audita `organization.reactivated`.
- [ ] Repetir `reactivate` sobre una organización activa responde `200` sin auditoría adicional.
- [ ] La reactivación no revoca sesiones, no revive familias y no reactiva CLIENT en cascada.
- [ ] La reactivación de una CLIENT cuya MSP dejó de ser el contexto activo responde `401` con `Sesión inválida o expirada`.
- [ ] `DELETE` funciona desde `ACTIVE` y desde `SUSPENDED`.
- [ ] `DELETE` de una MSP con CLIENT no eliminadas responde `409` con el mensaje de empresas cliente asociadas.
- [ ] `DELETE` de una CLIENT, o de una MSP sin CLIENT no eliminadas, con memberships activas responde `409` con el mensaje de memberships activas, incluidas las memberships residuales de CLIENT eliminadas.
- [ ] Las memberships con `isActive = false` no bloquean la baja.
- [ ] `DELETE` aplica baja lógica, responde `204` y no borra físicamente la fila.
- [ ] El slug de una organización eliminada sigue reservado y no puede reutilizarse.
- [ ] `DELETE` adquiere locks en orden ascendente (para MSP incluye todas sus CLIENT hijas, incluidas eliminadas) con reintento por `LockSetChangedError`, revoca tokens activos ligados a la organización y, para una MSP, también los de sus CLIENT, incluidas las eliminadas lógicamente.
- [ ] Las mutaciones usan `READ COMMITTED`, `acquireAdvisoryLocks` y `runWithTransactionRetry` con `isRetryable` para `LockSetChangedError`.
- [ ] Los locks dinámicos de suspensión y de baja de MSP se adquieren en una única llamada ordenada comparando estrictamente el conjunto de claves adquiridas contra las requeridas.
- [ ] La detección de nuevas claves requeridas no bloqueadas provoca rollback y reintento con `LockSetChangedError` a través de `isRetryable`, compartiendo la misma política de reintentos y con `503` tras 3 intentos.
- [ ] Dos `suspend` concurrentes dejan un único evento `organization.suspended`.
- [ ] `select` concurrente con la suspensión de la CLIENT no deja tokens activos de esa CLIENT.
- [ ] `refresh` concurrente con la suspensión de la MSP no deja tokens activos de la familia.
- [ ] `login` concurrente con la suspensión de la única MSP del usuario no deja una familia pendiente sin organización seleccionable.
- [ ] Crear CLIENT concurrente con la suspensión de su MSP no deja una CLIENT creada después del commit de la suspensión.
- [ ] Baja de MSP concurrente con creación de CLIENT deja un único ganador coherente.
- [ ] Dos creaciones concurrentes con el mismo slug producen un `201` y un `409`.
- [ ] Los eventos `organization.created`, `organization.updated`, `organization.suspended`, `organization.reactivated` y `organization.deleted` se escriben en la misma transacción que su efecto.
- [ ] `auth.cross_tenant_denied` se escribe fuera de la transacción del `404` y con `organizationId = NULL`.
- [ ] La auditoría no contiene contraseñas, hashes, tokens ni secretos.
- [ ] Swagger documenta los siete endpoints, los DTOs y los códigos de error.
- [ ] `README.md` documenta el módulo, sus reglas y los comandos de verificación.
- [ ] No se creó ninguna migración, entidad, columna, enum, índice, dependencia ni variable de entorno.
- [ ] `npx tsc --noEmit` pasa sin errores y sin `any` explícito.
- [ ] `npm run lint` pasa sin errores.
- [ ] `npm test`, `npm run test:e2e` y `npm run migration:show` pasan contra `nexoit_test` sin migraciones pendientes.
- [ ] `GET /api/health` y los endpoints de `/api/auth/*` siguen funcionando sin cambios.

## Decisiones tomadas y descartadas

- **Sí:** un único módulo `/api/organizations` con dos modos de actor. Evita duplicar controladores, DTOs y pruebas; los guards de la Spec 03 ya distinguen plataforma y tenant.
- **No:** rutas separadas `/api/platform/organizations` y `/api/organizations`. Duplicaban contrato para el mismo recurso.
- **No:** rutas por tipo `/api/msps` y `/api/clients`. Fijaban dos superficies desde el MVP.
- **Sí:** `type` y `mspId` derivados del actor. El cliente no decide el tenant ni el tipo.
- **No:** `type` en el body con validación de permisos. Exponía un campo que el actor ya determina.
- **Sí:** `PLATFORM_ADMIN` solo gestiona MSPs y no accede a CLIENT. Respeta la regla de no acceso a datos de tenants.
- **No:** permitir a `PLATFORM_ADMIN` leer CLIENT para soporte. Amplía el radio de impacto de una cuenta comprometida.
- **Sí:** `MSP_ADMIN` debe tener organización activa MSP. La gestión de la jerarquía no se ejerce desde un contexto CLIENT.
- **No:** usar el rol efectivo de una sesión CLIENT con membership MSP. Permitía administrar la MSP desde un tenant cliente.
- **Sí:** siete endpoints REST con acciones explícitas `suspend` y `reactivate`. Separa transición de estado y revocación de una edición de datos.
- **No:** `PATCH` con `status`. Mezclaba edición con revocación y hacía ambiguo el cuerpo.
- **No:** un único endpoint `POST /:id/status`. Era menos idiomático y añadía un DTO de acción.
- **Sí:** suspensión y reactivación idempotentes. Los reintentos del cliente son seguros y no duplican auditoría.
- **Sí:** baja lógica desde `ACTIVE` o `SUSPENDED` con precondiciones. Evita exigir un paso intermedio sin valor.
- **No:** exigir suspensión previa para eliminar. Añadía un roundtrip y no mejoraba la seguridad.
- **Sí:** no restaurar organizaciones eliminadas. La identidad y el slug quedan reservados; la restauración merece su propia spec.
- **No:** cascada de baja lógica a CLIENT. Dejaba datos huérfanos y una operación difícil de auditar.
- **Sí:** bloquear la baja de MSP con CLIENT no eliminadas o memberships activas.
- **No:** borrado físico. Contradice la Spec 01 y la auditoría.
- **Sí:** `name` no único y `slug` único global incluso entre eliminadas. Evita URLs ambiguas y reutilización de identidad.
- **Sí:** slug manual normalizado a minúsculas y kebab-case. Contrato predecible y sin generación implícita.
- **No:** slug autogenerado con sufijos. Producía valores impredecibles y más lógica de colisión.
- **Sí:** `page`/`limit` con `total` y `totalPages`. Suficiente para el MVP y simple de consumir.
- **No:** paginación por cursor. Complejidad sin necesidad actual.
- **Sí:** búsqueda `ILIKE` case-insensitive sin `unaccent`. No requiere extensión ni migración.
- **No:** índice trigram o extensión `unaccent`. Optimización prematura y cambio de esquema.
- **Sí:** listado MSP con su propia MSP y sus CLIENT. Es la vista útil para administrar la jerarquía.
- **No:** listado MSP solo con CLIENT. Obligaba a otro endpoint para ver la MSP.
- **Sí:** auditoría de `organization.updated` y `organization.deleted`. Completa la trazabilidad de la gestión.
- **No:** auditar solo los tres eventos mínimos de la Spec 01. Perdía cambios de nombre, slug y bajas.
- **Sí:** auditar los intentos cross-tenant sobre organizaciones existentes. Detecta enumeración entre tenants.
- **No:** auditar UUID inexistentes. Genera ruido sin evidencia de un recurso real.
- **Sí:** `auth.cross_tenant_denied` fuera de la transacción del `404`. El rollback no debe borrar la evidencia.
- **Sí:** locks de organizaciones y usuarios en suspensiones y bajas de MSP. Serializan login, refresh, select y logout con la revocación de sesiones.
- **Sí:** conjunto dinámico de locks con comparación estricta de claves requeridas vs adquiridas y reintento con `LockSetChangedError`. Mantiene el orden ascendente y evita deadlocks.
- **No:** locks solo de organización en suspensiones. Dejaba carreras con login y refresh de familias pendientes.
- **No:** revocar todas las familias pendientes de los usuarios afectados. Violaba la regla de conservar acceso a otras organizaciones legítimas.
- **Sí:** reutilizar `SessionService.getSelectableOrganizations` y `resolveEffectiveContext`. Una sola definición de seleccionabilidad y rol efectivo.
- **Sí:** revalidar al actor MSP contra el `mspId` del contexto, no contra el objetivo. Un CLIENT suspendido no es resoluble con `resolveEffectiveContext` y el rol se valida contra su MSP.
- **No:** revalidar al actor MSP contra el objetivo. Rompía `PATCH`, `suspend`, `reactivate` y `DELETE` sobre CLIENT suspendidas.
- **Sí:** revalidar al actor de plataforma antes de abrir la transacción con `findUserForSessionValidation`. `resolveEffectiveContext` no aplica a `PLATFORM_ADMIN`.
- **No:** usar `resolveEffectiveContext` para plataforma. Devuelve `null` para `PLATFORM_ADMIN` y no hay tenant que revalidar.
- **No:** `409 La MSP propietaria no está activa` en `reactivate`. El guard ya invalida el contexto si la MSP está suspendida; el caso solo podía producirse en una carrera y debía responder `401`.
- **Sí:** extender `TransactionRetryOptions` con `isRetryable`. Evita duplicar el bucle y mantiene un único máximo de 3 intentos.
- **No:** reintentar `LockSetChangedError` con un bucle separado. Multiplicaba reintentos y duplicaba la política de backoff.
- **No:** duplicar la lógica de precedencia de Membership en el módulo de organizaciones. Divergiría de auth.
- **Sí:** suspender una MSP no cambia el estado de sus CLIENT. Permite reactivar la MSP sin reactivaciones implícitas.
- **No:** cascada de estado al suspender o reactivar. Producía pérdida de información sobre el estado individual.
- **Sí:** la reactivación no revive sesiones. Obliga a un nuevo login cuando corresponde.
- **Sí:** no tocar invitaciones. La Spec 05 revalidará su aceptación.
- **No:** bloquear la baja por invitaciones pendientes. Acoplaba esta spec a un flujo que aún no existe.
- **Sí:** sin migración ni dependencias nuevas. El modelo de la Spec 02 ya soporta todo el contrato.
- **Sí:** rate limiting global existente. No se crean throttlers específicos sin necesidad.
- **No:** frontend en esta spec. Mantiene el alcance backend de las specs 02 y 03.

## Riesgos

| Riesgo | Mitigación |
| --- | --- |
| Conjunto de locks grande al suspender una MSP con muchas memberships | Los locks se limitan a organizaciones afectadas y usuarios con membership activa; se documenta el coste y podrá procesarse por lotes en una spec futura. |
| Detección de nuevas claves requeridas de locks durante suspensión o baja de MSP | Relectura bajo locks, detección comparando claves requeridas contra efectivamente adquiridas y reintento acotado con `LockSetChangedError`; `503` tras 3 intentos. |
| Deadlock por orden de locks inconsistente | Todas las claves pasan por `acquireAdvisoryLocks`, que deduplica y ordena ascendentemente. |
| Carrera entre login y suspensión | La suspensión bloquea los usuarios con membership activa; el login revalida antes de crear familia. |
| Sesión que sobrevive a una suspensión | Revocación de tokens ligados al ámbito en la misma transacción; `TenantContextGuard` rechaza el access token restante en la siguiente request. |
| Familia pendiente revocada por error | Se consulta la seleccionabilidad real con `SessionService` y solo se revoca si no queda ninguna organización fuera del ámbito. |
| Membership activada sin lock de organización | La Spec 05 debe adquirir `org:<organizationId>` antes de activar una membership; sin ese lock, la detección de crecimiento del conjunto no ve la activación. |
| Baja de organización con datos operativos futuros | Las Specs 06–09 deberán extender las precondiciones o añadir restricciones; esta spec no conoce esos datos. |
| Invitaciones pendientes de una organización eliminada | La Spec 05 deberá rechazar su aceptación; no se revocan aquí. |
| Slug reservado tras la baja lógica | Decisión explícita; evita suplantaciones y URLs ambiguas. |
| Cambio de slug y enlaces existentes | No hay URLs externas en el MVP; se audita `previousSlug` y se documenta el contrato. |
| Búsqueda lenta sin índice de texto | Volumen del MVP; se evaluará índice o `pg_trgm` en una spec futura si crece. |
| Búsqueda insensible a acentos ausente | Aceptado; se documenta para evitar expectativas incorrectas. |
| Fallo de auditoría en un acceso denegado | Se registra con `Logger` y se mantiene el `404`; no se modificó ningún dato. |
| Mapeo incompleto de `23505` | Se comprueba la restricción única de `organizations.slug`; cualquier otro `23505` se registra y se responde sin detalles internos. |
| Divergencia entre el rol del claim y el efectivo | `TenantContextGuard` ya exige coincidencia; el servicio revalida al actor MSP contra la MSP del contexto con el `manager` de la transacción. |
| Revalidación de plataforma fuera de la transacción | Solo cubre usuarios `PLATFORM_ADMIN`, que no dependen de organizaciones; el guard global sigue validando sesión y rol antes del controlador. |
| `PLATFORM_ADMIN` comprometido | No accede a CLIENT ni a datos operativos; todas sus acciones sobre MSPs quedan auditadas. |

## Lo que **no** está en esta spec

- Frontend, páginas, hooks y estado de organizaciones.
- Invitaciones, memberships, alta de usuarios, cambios de rol y bajas de usuario.
- Revocación o bloqueo por invitaciones pendientes.
- Cambio de `type`, cambio de `mspId`, traslado de CLIENT entre MSPs o múltiples MSP por CLIENT.
- Restauración de organizaciones eliminadas.
- Borrado físico, purga y retención de datos.
- Operaciones masivas, exportación y edición por lote.
- Inventario, tickets, mantenimiento y dashboard.
- Consulta, filtros y retención de `AuditLog`.
- Búsqueda insensible a acentos, índices de texto y extensiones de PostgreSQL.
- Cambios de rate limiting, CORS, CSRF, cookies o política de contraseñas.
- Entidades, columnas, enums, índices o migraciones nuevas.
- Dependencias, variables de entorno o cambios de despliegue.

Cada uno de esos puntos, si se aborda, va en su propia spec.
