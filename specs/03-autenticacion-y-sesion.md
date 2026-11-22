# SPEC 03 — Autenticación, sesión y aislamiento multi-tenant del backend

> **Estado:** Aprobado
> **Depende de:** SPEC 01, SPEC 02
> **Fecha:** 2026-11-21
> **Objetivo:** Implementar en el backend NestJS el login, refresh rotatorio en cookie, logout, selección de organización activa, los guards de sesión, RBAC y aislamiento multi-tenant, y los controles de CORS, CSRF, rate limiting y concurrencia diferidos por la Spec 01.

## Historial de cambios

- **v1 (2026-11-21):** Versión inicial.

## Por qué existe esta spec

La Spec 01 fijó el modelo de tenancy, los claims del access token, el ciclo de vida de las familias de refresh y las reglas de autorización, pero no implementó nada. La Spec 02 dejó el backend operativo con las seis entidades, la migración inicial y el endpoint de salud, sin autenticación.

Esta spec convierte esas decisiones en el contrato ejecutable de `/api/auth/*` y en los guards que el resto de módulos usará. Sin ella, ninguna spec funcional posterior puede autorizar una request ni derivar el ámbito de tenant.

También cierra los puntos que la Spec 01 delegó explícitamente: mecanismo de serialización, orden de bloqueos, política ante deadlocks, nivel de aislamiento, revalidación antes de crear familias, CORS, CSRF, rate limiting, política de contraseñas y prevención de enumeración.

## Alcance

**Incluido:**

- `POST /api/auth/login`, `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/me`, `GET /api/auth/organizations` y `POST /api/auth/organizations/select`.
- Access token JWT HS256 de 15 minutos y refresh token opaco de 7 días en cookie `nexo_rt`.
- Rotación por familia, detección de reúso, revocación de familia y validación de `sessionVersion` en el claim `ver`.
- Sesiones pendientes de selección, sesiones activas de tenant y sesiones de `PLATFORM_ADMIN`.
- Derivación canónica de `(orgId, mspId, role)` y precedencia de Membership en la lista de organizaciones, en la emisión del token y en los guards.
- Guards globales de JWT, contexto de tenant y RBAC; guards de sesión por cookie y de CSRF.
- CORS con allowlist, CSRF por Origin más cabecera, rate limiting con `@nestjs/throttler`, política de contraseñas, bcrypt coste 12 y anti-enumeración.
- Serialización con `pg_advisory_xact_lock`, `READ COMMITTED` y reintento acotado ante deadlocks.
- Auditoría de escritura de los eventos de auth.
- Dependencias exactas, variables de entorno y base de datos desechable `nexoit_test` para E2E.
- Documentación Swagger del contrato con esquemas `bearerAuth` y `cookieAuth`.

**Fuera del alcance (specs futuras):**

- Recuperación de contraseña (`forgot-password` / `reset-password`). Requiere una entidad de tokens de reset, que obligaría a modificar la Spec 01, y una infraestructura de email que no existe.
- Cambio de contraseña por el propio usuario. Pertenece a `usuarios-y-memberships`.
- Invitaciones, alta de usuarios, roles y bajas. Pertenecen a `usuarios-y-memberships`.
- Endpoints operativos de organizaciones, inventario, tickets, mantenimiento, dashboard y auditoría.
- Consulta, filtros y retención de `AuditLog`. Pertenecen a la Spec 10; aquí solo se escribe.
- Suspensión y reactivación de organizaciones. Pertenecen a la Spec 04; aquí solo se revalidan sus efectos.
- Cualquier estado o lógica de autenticación en `frontend/`.
- MFA, SSO, sesiones server-side con Redis, ventana de gracia para refresh concurrente, `helmet` y despliegue.

## Decisiones heredadas que no se reabren

- bcrypt con coste 12; tokens de refresh de 256 bits almacenados como SHA-256.
- Access token de 15 minutos con los claims `sub`, `orgId`, `mspId`, `role`, `platformRole`, `ver`, `jti`, `typ`, `iat`, `exp`.
- Cookie `nexo_rt` de 7 días, `httpOnly`, `Secure` en producción, `SameSite=Lax`, `Path=/api/auth`.
- Un login con organizaciones pendientes de selección crea familia con `organizationId = NULL` y no emite access token operativo (un usuario normal sin organizaciones seleccionables no crea familia, no establece sesión y responde `401` genérico).
- La reutilización de un refresh revocado revoca toda la familia y audita `auth.refresh_reused`.
- `logout` revoca todos los tokens activos de la familia.
- El rol del token es informativo; la autorización usa el rol efectivo vigente en base de datos.
- Recurso fuera de ámbito responde `404`, no `403`.
- `PLATFORM_ADMIN` no accede a datos de tenants.
- Prohibido `any`, `synchronize: true`, `throw new Error()` para errores HTTP y acceso a persistencia desde controladores.

## Modelo de datos

Esta spec **no introduce entidades, columnas, enums, índices ni migraciones**. Reutiliza `User`, `Organization`, `Membership`, `RefreshToken` y `AuditLog` exactamente como los materializó la Spec 02.

Estructuras nuevas en memoria y en el contrato HTTP:

```ts
type AuthContext = {
  userId: string;
  sessionId: string | null;      // RefreshToken.id de la sesión por cookie
  familyId: string | null;
  orgId: string | null;
  mspId: string | null;
  role: Role | null;             // rol efectivo, nunca el del claim sin validar
  platformRole: Role | null;
  sessionVersion: number;
};

type OrganizationOption = {
  id: string;
  name: string;
  slug: string;
  type: OrganizationType;
  mspId: string | null;
  role: Role;                    // rol efectivo para esa organización
};

type SessionResponse = {
  accessToken: string | null;
  expiresIn: number | null;      // 900
  tokenType: 'Bearer' | null;
  requiresOrganizationSelection: boolean;
  user: { id: string; email: string; fullName: string; platformRole: Role | null };
  activeOrganization: OrganizationOption | null;
  organizations: OrganizationOption[];
};
```

Convenciones:

- `accessToken` es `null` en sesiones pendientes y en cualquier respuesta que no emita token operativo.
- `expiresIn` y `tokenType` son `null` cuando `accessToken` es `null`.
- `user` nunca incluye `passwordHash`, `sessionVersion`, `isActive` ni `deletedAt`.
- `organizations` va siempre ordenado por `name` ascendente y luego por `id`.
- El refresh token en claro solo existe en la cookie y en la respuesta `Set-Cookie`; nunca en el body, en logs ni en auditoría.

## Tokens, cookie y estados de sesión

### Access token

JWT firmado con HS256, `JWT_ACCESS_SECRET` y TTL `JWT_ACCESS_TTL` (por defecto 900 s).

| Claim | Tipo | Valor |
| --- | --- | --- |
| `sub` | UUID | `User.id` |
| `orgId` | UUID o `null` | `Organization.id` activa; `null` para `PLATFORM_ADMIN` |
| `mspId` | UUID o `null` | Derivación canónica de la organización activa; `null` para `PLATFORM_ADMIN` |
| `role` | `Role` o `null` | Rol efectivo de la organización activa; `null` para `PLATFORM_ADMIN` |
| `platformRole` | `'PLATFORM_ADMIN'` o `null` | `User.platformRole` |
| `ver` | entero | `User.sessionVersion` en el momento de emitir |
| `jti` | UUID v4 | Generado en memoria por token, no persistido |
| `typ` | `'access'` | Literal fijo |
| `iat`, `exp` | enteros | Emisión y expiración |

Reglas:

- La verificación fija `algorithms: ['HS256']` y rechaza cualquier otro algoritmo, incluido `none`.
- La verificación exige `typ === 'access'`; un JWT con otro `typ` se rechaza.
- `JWT_ACCESS_SECRET` debe tener al menos 32 bytes UTF-8. Si falta o es más corto, el arranque falla con un mensaje claro y sin imprimir el valor.
- No se emiten `iss` ni `aud`: no forman parte de los claims fijados por la Spec 01.
- `PLATFORM_ADMIN` se identifica por `User.platformRole`; una cuenta con `platformRole` no obtiene sesión de tenant en el MVP.

### Refresh token

- 32 bytes aleatorios criptográficamente seguros, codificados en base64url (43 caracteres).
- Se persiste `sha256(raw)` en hexadecimal en `refresh_tokens.token_hash`.
- `familyId` se genera con la primera emisión de la familia y se reutiliza en cada rotación.
- `expiresAt = now + 7 días` en cada emisión; la caducidad es deslizante.
- Cada rotación revoca el token presentado (`revokedAt = now`) y emite uno nuevo con el mismo `familyId` y el mismo `userId`.
- `organizationId` del token nuevo es `NULL` en sesiones pendientes y de plataforma, y el de la organización activa en sesiones de tenant.
- Sin ventana de gracia: dos presentaciones del mismo token tienen un único ganador y la segunda se trata como reúso.

### Cookie `nexo_rt`

| Atributo | Valor |
| --- | --- |
| Nombre | `nexo_rt` |
| `httpOnly` | `true` |
| `secure` | `NODE_ENV === 'production'` |
| `sameSite` | `'lax'` |
| `path` | `/api/auth` |
| `maxAge` | 7 días en milisegundos |
| `domain` | No se define |

- El borrado usa `clearCookie('nexo_rt', { path: '/api/auth' })` con el mismo `path`; un `path` distinto deja la cookie viva.
- El backend no acepta el refresh token en body, query ni cabecera.

### Estados de sesión

| Estado | Condición | Access token | Operaciones permitidas |
| --- | --- | --- | --- |
| Pendiente | `organizationId = NULL` y `platformRole = NULL` | No | `me`, `organizations`, `select`, `refresh`, `logout` |
| Activa | `organizationId` no nulo | Sí | Las anteriores más los módulos operativos |
| Plataforma | `platformRole = PLATFORM_ADMIN` | Sí, con claims de plataforma | `me`, `organizations` (vacío), `refresh`, `logout` |

- `organizationId = NULL` no identifica por sí solo una sesión pendiente: se distingue de la sesión de plataforma por `User.platformRole`.
- Una sesión pendiente no puede invocar endpoints operativos: no tiene access token.
- `select` sobre una sesión de plataforma responde `404`.

### Derivación canónica del ámbito

- Organización activa `MSP`: `orgId = Organization.id`, `mspId = Organization.id`. Nunca se copia `Organization.mspId`, que es `NULL` por invariante.
- Organización activa `CLIENT`: `orgId = Organization.id`, `mspId = Organization.mspId`, que no puede ser `NULL`.
- `PLATFORM_ADMIN`: `orgId = NULL`, `mspId = NULL`.
- `role` es el rol efectivo de la organización activa, calculado con la precedencia de Membership de la Spec 01.
- En `CLIENT`, si existe `Membership` activa en la MSP dueña y también en la `CLIENT`, prevalece la de la MSP.
- `orgId` y `mspId` se obtienen exclusivamente del contexto de sesión validado. Nunca de body, query ni cabecera.

## Contrato de `/api/auth/*`

Todos los endpoints salvo `login` se autentican **exclusivamente con la cookie `nexo_rt`**. El bearer JWT se reserva a los módulos operativos, que no forman parte de esta spec.

La validación de DTOs aplica el `ValidationPipe` global con `whitelist: true` y `forbidNonWhitelisted: true`: cualquier propiedad no declarada produce `400`.

### `POST /api/auth/login`

Público. Sin cookie previa.

Request:

```json
{ "email": "user@example.com", "password": "..." }
```

Validaciones del DTO: `email` con `@IsEmail()` y normalización `trim().toLowerCase()`; `password` con `@IsString()`, `@IsNotEmpty()` y `@MaxLength(512)`.

Reglas sobre la contraseña en login:
- Se aclara explícitamente que `POST /api/auth/login` **NO** ejecuta `PasswordPolicyService`; el DTO de login solo valida `@IsString()`, `@IsNotEmpty()` y `@MaxLength(512)`. `PasswordPolicyService` se aplica únicamente en futuras altas y cambios de contraseña.
- No se debe aplicar `trim()` ni ninguna normalización sobre la contraseña recibida; se evalúa exactamente la secuencia de caracteres/bytes provista por el cliente.
- Límite técnico de bcrypt: aunque el DTO admite hasta 512 caracteres, el servicio de autenticación debe rechazar contraseñas que superen los 72 bytes UTF-8 antes de ejecutar bcrypt (o su comparación ficticia), respondiendo el mismo `401` genérico (`{ "statusCode": 401, "message": "Credenciales inválidas" }`) y registrando `auth.login_failed` con `reason: 'invalid_credentials'`. Esta validación es exclusivamente técnica (debido al límite de truncado de bcrypt a 72 bytes) y no debe aplicar reglas de complejidad.

Comportamiento:

1. Aplica el rate limiting de login.
2. Si la contraseña supera los 72 bytes UTF-8 (`Buffer.byteLength(password, 'utf8') > 72`), rechaza de inmediato antes de cualquier cómputo de bcrypt, registra `auth.login_failed` con `reason: 'invalid_credentials'` y responde `401`.
3. Busca el usuario por email normalizado, con `passwordHash` mediante `addSelect` explícito y `withDeleted: false`.
4. Si el usuario no existe, ejecuta una comparación bcrypt ficticia contra un hash constante para igualar el tiempo de respuesta.
5. Si el usuario existe pero está inactivo, eliminado lógicamente o la contraseña no coincide, responde el mismo `401`.
6. Registra `auth.login_failed` con `reason: 'invalid_credentials'` en los casos anteriores.
7. Si la contraseña es correcta y `platformRole = PLATFORM_ADMIN`, crea una familia con `organizationId = NULL`, emite access token de plataforma y responde `200` (excepción de plataforma: su flujo de autenticación es independiente del tenant y no requiere organizaciones).
8. Si no, calcula las organizaciones seleccionables con la precedencia de Membership.
9. Si no hay ninguna organización seleccionable:
   - Regla de dominio: un usuario normal necesita al menos una organización seleccionable para poder establecer una sesión; tener credenciales válidas no es suficiente si no dispone de una organización habilitada.
   - En este escenario no se debe crear familia de refresh tokens, no se persiste sesión y no se emite `Set-Cookie`.
   - Se registra auditoría interna `auth.login_failed` con `entityId: userId` y `metadata: { reason: 'no_selectable_organizations', emailHash }`.
   - Responde `401` con exactamente el mismo cuerpo genérico utilizado para credenciales inválidas: `{ "statusCode": 401, "message": "Credenciales inválidas" }`. La respuesta externa es indistinguible de credenciales incorrectas (sin revelar si la cuenta existe o si tiene organizaciones asociadas).
10. Si hay al menos una, crea la familia pendiente, registra `auth.login_succeeded`, emite la cookie y responde `200` con `requiresOrganizationSelection: true` y `accessToken: null`.

Respuesta `200`:

```json
{
  "accessToken": null,
  "expiresIn": null,
  "tokenType": null,
  "requiresOrganizationSelection": true,
  "user": { "id": "…", "email": "user@example.com", "fullName": "…", "platformRole": null },
  "activeOrganization": null,
  "organizations": [
    { "id": "…", "name": "…", "slug": "…", "type": "CLIENT", "mspId": "…", "role": "MSP_TECHNICIAN" }
  ]
}
```

Errores: `400` validación, `401` `{ "statusCode": 401, "message": "Credenciales inválidas" }`, `429` `{ "statusCode": 429, "message": "Demasiadas solicitudes" }`, `503` si se agotan los reintentos de transacción.

### `POST /api/auth/refresh`

Requiere cookie. Requiere CSRF. Sin body.

Comportamiento:

1. Valida Origin y cabecera `X-CSRF-Protection: 1`.
2. Resuelve el token por `sha256(raw)`.
3. Si no existe, responde `401` y limpia la cookie.
4. Abre transacción, adquiere los locks y relee el token dentro de ella.
5. Si `revokedAt != null`, revoca todos los tokens activos de la familia, audita `auth.refresh_reused`, limpia la cookie y responde `401`.
6. Si `expiresAt <= now`, revoca la familia, limpia la cookie y responde `401`.
7. Revalida `User` activo y no eliminado. Si falla, revoca la familia, limpia la cookie y responde `401`.
8. Si `organizationId` es `NULL` y `platformRole = PLATFORM_ADMIN`, rota y emite un access token de plataforma.
9. Si `organizationId` es `NULL` y no es `PLATFORM_ADMIN`, revalida que exista al menos una organización seleccionable. Si no queda ninguna, revoca la familia y responde `401`. Si queda alguna, rota sin emitir access token y responde `200` con `accessToken: null` y la lista actualizada.
10. Si `organizationId` no es `NULL`, revalida usuario, membership, organización y, para `CLIENT`, la MSP activa; recalcula `(orgId, mspId, role)` y reemite el access token.
11. Rota la cookie en todas las respuestas `200`.

Errores: `401` `{ "statusCode": 401, "message": "Sesión inválida o expirada" }`, `403` por CSRF, `429`, `503`.

### `POST /api/auth/logout`

Requiere CSRF. Cookie opcional. Sin body.

Comportamiento:

1. Valida Origin y cabecera CSRF.
2. Si hay cookie y el token se resuelve, revoca todos los tokens activos de su familia y audita `auth.logout`.
3. Limpia la cookie siempre.
4. Responde `204` sin body, incluso si la cookie no existe, está expirada o ya fue revocada.

El logout es idempotente y no revela si la sesión era válida.

### `GET /api/auth/me`

Requiere cookie. Sin CSRF por ser método seguro.

- Sesión pendiente: `200` con `accessToken: null`, `activeOrganization: null`, `requiresOrganizationSelection: true` y la lista de organizaciones.
- Sesión activa: `200` con `accessToken: null` (no reemite), `activeOrganization` con la organización activa y la lista completa.
- Sesión de plataforma: `200` con `activeOrganization: null`, `organizations: []` y `requiresOrganizationSelection: false`.
- Revalida en cada llamada `User`, `Membership`, `Organization` y MSP. Si el estado dejó de ser válido, `401` y limpia la cookie.
- No rota el refresh token.

### `GET /api/auth/organizations`

Requiere cookie. Sin CSRF por ser método seguro.

```json
{ "organizations": [ { "id": "…", "name": "…", "slug": "…", "type": "MSP", "mspId": "…", "role": "MSP_ADMIN" } ] }
```

- Aplica la precedencia de Membership y el filtro de organizaciones `ACTIVE` no eliminadas, con MSP activa para las `CLIENT`.
- `PLATFORM_ADMIN` recibe `{ "organizations": [] }`.
- `401` si no hay sesión válida.

### `POST /api/auth/organizations/select`

Requiere cookie. Requiere CSRF.

Request:

```json
{ "organizationId": "uuid" }
```

El DTO usa `@IsUUID('4')` y `@IsNotEmpty()`.

Comportamiento, en una única transacción:

1. Valida Origin y cabecera CSRF.
2. Resuelve la sesión por cookie y adquiere los locks.
3. Si el token presentado está revocado, aplica la revocación por reúso y responde `401`.
4. Revalida `User` activo y no eliminado, `Membership` activa y compatible con el tipo de la organización destino, `Organization` activa y no eliminada y, para `CLIENT`, la MSP activa y de tipo `MSP`.
5. Si la organización no es seleccionable o no pertenece al ámbito del usuario, audita `auth.cross_tenant_denied` y responde `404` `{ "statusCode": 404, "message": "Organización no encontrada" }`.
6. Deriva `(orgId, mspId, role)` con la precedencia de Membership.
7. Revoca el token actual y emite uno nuevo con el mismo `familyId`, el mismo `userId` y `organizationId` de destino.
8. Emite el access token con los claims recalculados.
9. Audita `auth.organization_selected`.
10. Responde `200` con `SessionResponse` completo, `requiresOrganizationSelection: false` y `Set-Cookie` nueva.

Errores: `400`, `401`, `403` CSRF, `404`, `429`, `503`.

### Códigos y cuerpos de error

| Código | Mensaje | Cuándo |
| --- | --- | --- |
| `400` | Detalle de `class-validator` | DTO inválido o propiedad no declarada |
| `401` | `Credenciales inválidas` | Login fallido: usuario inexistente, inactivo, eliminado, contraseña incorrecta o usuario normal sin organizaciones seleccionables |
| `401` | `Sesión inválida o expirada` | Cookie ausente, token desconocido, revocado, expirado o estado inválido |
| `403` | `Origen no permitido` | Origin no permitido o falta `X-CSRF-Protection` |
| `404` | `Organización no encontrada` | Organización no seleccionable o fuera de ámbito |
| `429` | `Demasiadas solicitudes` | Límite de rate limiting superado, con `Retry-After` |
| `503` | `Servicio no disponible` | Se agotaron los reintentos de transacción |

Ningún error expone mensajes de TypeORM, nombres de constraints, SQL, tokens, hashes ni datos de otras organizaciones.

## Controles de seguridad

### CORS

- `CORS_ORIGIN` admite una lista separada por comas. Cada elemento se compara de forma exacta, sin comodines ni subdominios implícitos.
- `credentials: true`, `methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS']`, `allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Protection']`, `maxAge: 600`.
- Se agrega `'Authorization'` a `allowedHeaders` para no bloquear el preflight `OPTIONS` de los endpoints operativos con Bearer JWT desde el futuro `frontend/`.
- Las peticiones sin cabecera `Origin` (curl, tests, clientes no navegador) se permiten.
- Si `CORS_ORIGIN` falta en producción, el arranque falla. En desarrollo el valor por defecto es `http://localhost:5173`.
- CORS no sustituye al control CSRF: el navegador puede bloquear la respuesta y aun así enviar la petición.

### CSRF

- Aplica a los tres `POST` que usan cookie: `refresh`, `logout` y `organizations/select`.
- Si la petición trae `Origin`, debe coincidir exactamente con la allowlist. Si trae `Referer`, su origen debe coincidir.
- Exige la cabecera `X-CSRF-Protection: 1`. Una petición de navegador cross-site no puede añadir esa cabecera sin preflight, y el preflight falla en CORS.
- Si `Origin` está presente y no está permitido, o falta la cabecera, responde `403` sin ejecutar la lógica de sesión.
- `SameSite=Lax` se mantiene como primera barrera.

### Rate limiting

`@nestjs/throttler` con throttlers nombrados:

| Nombre | Límite | Ventana | Clave |
| --- | --- | --- | --- |
| `default` | 100 | 60 s | `ip` |
| `loginEmail` | 5 | 60 s | `email` normalizado (o `ip` si no hay email) |
| `loginIp` | 20 | 60 s | `ip` |
| `refresh` | 30 | 60 s | `ip` |

- `AuthThrottlerGuard` extiende `ThrottlerGuard` y sobrescribe `getTracker(req)`: dado que `AuthThrottlerGuard` se ejecuta como `APP_GUARD` global antes de que `ValidationPipe` procese la petición, `getTracker(req)` debe validar defensivamente `typeof req.body?.email === 'string'` antes de aplicar `.trim().toLowerCase()`. Si la petición es `POST /api/auth/login` y `email` es un string válido, devuelve `ip|${email.trim().toLowerCase()}`; si el campo falta o no es string, cae defensivamente a solo `ip` (`req.ip`), evitando excepciones no controladas o errores `500` ante payloads malformados. En el resto de rutas devuelve siempre `ip`.
- La función `generateKey` del módulo recibe el tracker y el nombre del throttler:
  - Para `loginIp`: descarta la parte del email y usa únicamente la IP de origen (`req.ip`), limitando a un máximo de 20 peticiones por minuto por IP (evitando que rotar o alternar emails permita evadir los límites de la IP).
  - Para `loginEmail`: descarta la IP y usa únicamente el email normalizado (si existe en el tracker devuelto por `getTracker`; si no hay email válido, usa la IP), limitando a un máximo de 5 peticiones por minuto por cuenta (impidiendo que rotar IPs permita evadir los límites acumulados por cuenta).
  - Para `default` y `refresh`: usa únicamente la IP.
- La resolución de IP respeta `TRUST_PROXY` y los proxies de confianza definidos (`app.set('trust proxy', TRUST_PROXY)`), garantizando que `req.ip` provenga únicamente de proxies autorizados.
- `@Throttle` declara explícitamente los límites de `login` y `refresh`.
- La respuesta `429` usa `{ "statusCode": 429, "message": "Demasiadas solicitudes" }` e incluye `Retry-After`.
- `THROTTLING_ENABLED=false` desactiva el guard con `skipIf`. En `NODE_ENV=test` se desactiva por defecto; la suite de rate limiting arranca una instancia con límites explícitos.
- Al registrarse como primer `APP_GUARD` en `AppModule`, el rate limiting se aplica antes de cualquier consulta a PostgreSQL y antes de `bcrypt`. Protege efectivamente `POST /api/auth/login` y rutas `@Public()`, ejecutándose de forma determinista sin depender de un usuario previamente autenticado.

### Política de contraseñas

Se valida en el registro y en cualquier alta o cambio de contraseña futura, mediante `PasswordPolicyService`.

- Se aclara explícitamente que `POST /api/auth/login` **NO** ejecuta `PasswordPolicyService`; el DTO de login solo valida `@IsString()`, `@IsNotEmpty()` y `@MaxLength(512)`. `PasswordPolicyService` se aplica únicamente en futuras altas y cambios de contraseña.
- Longitud mínima de 12 caracteres contados por puntos de código.
- Longitud máxima de 72 bytes UTF-8, límite efectivo de bcrypt.
- Al menos 3 de 4 clases: mayúscula, minúscula, dígito y símbolo (cualquier carácter no alfanumérico).
- Rechaza la contraseña si contiene el email completo normalizado o cualquier token de `fullName` separado por espacios con longitud mayor o igual a 4, comparando en minúsculas.
- No se recorta ni se normaliza la contraseña: se usa exactamente el valor recibido.
- El mensaje de error enumera la regla incumplida sin repetir la contraseña.

### Anti-enumeración

- Login responde `401` genérico (`{ "statusCode": 401, "message": "Credenciales inválidas" }`) para email inexistente, contraseña incorrecta, usuario inactivo, usuario eliminado y usuario normal sin organizaciones seleccionables. La respuesta externa es idéntica e indistinguible en todos los casos, protegiendo contra enumeración de cuentas o verificación de organizaciones asociadas.
- La comparación bcrypt ficticia se ejecuta cuando el email no existe.
- Auditoría interna: `auth.login_failed` registra en su metadata interna `reason: 'invalid_credentials'` para credenciales erróneas/inexistentes/inactivas, y `reason: 'no_selectable_organizations'` (junto con el `userId`) para el usuario normal sin organizaciones seleccionables, manteniendo siempre el `401` genérico hacia el cliente.
- `select` responde `404` para organizaciones fuera de ámbito.
- No se implementa `forgot-password`, por lo que no hay oráculo de existencia por email.

### Hashing

- bcrypt con coste 12.
- Validación técnica previa: cualquier contraseña que supere los 72 bytes UTF-8 se rechaza en el servicio antes de llamar a bcrypt, evitando el truncado silencioso del algoritmo.
- El hash se calcula y se compara fuera de la transacción de base de datos, nunca dentro de un lock.
- `password_hash` solo se lee con `addSelect` explícito en el servicio de auth.

### Swagger

- `DocumentBuilder.addBearerAuth()` y `DocumentBuilder.addCookieAuth('nexo_rt', 'Refresh token de sesión', 'cookie')`.
- Cada endpoint documenta DTOs de entrada, `SessionResponse` y códigos de error.
- `GET /api/health` y `POST /api/auth/login` se marcan públicos.

## Concurrencia y transacciones

### Locks

- Cada operación que crea, rota o revoca tokens abre una transacción y adquiere `pg_advisory_xact_lock(bigint)`.
- La clave se deriva con los primeros 64 bits de `sha256` del material, interpretados como entero con signo de 64 bits:

```text
family:<familyId>   → lock de familia
user:<userId>       → lock de usuario
org:<organizationId> → lock de organización
```

- Toda operación calcula su conjunto de claves, las ordena de forma ascendente por valor numérico y las adquiere en ese orden. El orden fijo es la única prevención de deadlocks.
- Conjuntos por operación:
  - `login`: `user` y, si el usuario es `PLATFORM_ADMIN`, ninguna más.
  - `refresh`: `family`, `user` y, si `organizationId` no es `NULL`, `org` de esa organización y `org` de su MSP cuando sea `CLIENT`.
  - `select`: `family`, `user`, `org` destino y `org` de la MSP cuando el destino sea `CLIENT`.
  - `logout`: `family` y `user`.
- Las specs 04 y 05 deben reutilizar `common/utils/advisory-lock.util.ts` y el mismo orden para las revocaciones por organización y por usuario. Este archivo es el contrato de bloqueo compartido.
- Los locks son transaccionales y se liberan al hacer `commit` o `rollback`.

### Aislamiento y revalidación

- Nivel `READ COMMITTED`. Las invariantes se protegen con los advisory locks, no con el nivel de aislamiento.
- Dentro de la transacción y con los locks ya adquiridos se releen todas las filas relevantes: `RefreshToken`, `User`, `Membership`, `Organization` y la MSP.
- No se reutiliza ninguna entidad leída antes de adquirir los locks.
- `login` revalida el usuario dentro de la transacción antes de crear la familia.
- `refresh` y `select` releen el token dentro de la transacción; una lectura previa solo sirve para localizar la familia y derivar los locks.

### Reintento ante deadlocks

- Se reintenta la transacción completa solo ante `40P01` (deadlock) y `40001` (fallo de serialización).
- Máximo 3 intentos, con backoff de 50 a 200 ms y jitter.
- Agotados los intentos, `Logger.error` sin datos sensibles y `503` genérico.
- Cualquier otro error de TypeORM no se reintenta y se mapea a una excepción HTTP sin detalles internos.

### Casos obligatorios de concurrencia

- Dos `refresh` simultáneos con el mismo token: uno responde `200`, el otro `401`, la familia queda revocada y se registra exactamente un `auth.refresh_reused`.
- `refresh` simultáneo con `logout`: al terminar, no queda ningún token activo en la familia.
- `login` simultáneo con una revocación por usuario: no sobrevive ninguna familia válida después del `commit` de la revocación.
- `select` simultáneo con la suspensión de la organización destino: no se emite access token para una organización suspendida.
- Dos `select` simultáneos a organizaciones distintas: gana uno, la familia queda con un único token activo y un único `organizationId`.
- `refresh` simultáneo con un cambio de contraseña que incrementa `sessionVersion`: no sobrevive ningún token de la familia.

Las specs 04 y 05 aún no existen; las pruebas simulan esas revocaciones con SQL directo dentro de una transacción que usa el mismo util de locks.

## Guards, RBAC y aislamiento

### Guards globales

| Guard | Registro | Función |
| --- | --- | --- |
| `AuthThrottlerGuard` | `APP_GUARD` | Rate limiting con tracker IP y cuenta. Se ejecuta antes de cualquier consulta a base de datos o hash computacional. |
| `JwtAuthGuard` | `APP_GUARD` | Valida el bearer, el `typ`, el algoritmo y la firma. Omite rutas `@Public()`. |
| `TenantContextGuard` | `APP_GUARD` | Recalcula `(orgId, mspId, role, ver)` contra base de datos y rechaza discrepancias o estados inválidos. |
| `RolesGuard` | `APP_GUARD` | Autoriza por `@Roles(...)` y `@PlatformRoles(...)` usando el contexto validado. |

Orden de ejecución: `AuthThrottlerGuard` -> `JwtAuthGuard` -> `TenantContextGuard` -> `RolesGuard`. Los guards de método se ejecutan después.

Reglas de registro y orden determinista en NestJS:
- Se exige expresamente que los cuatro `APP_GUARD` se registren en ese orden exacto dentro del mismo array de `providers` de `AppModule` (`AuthThrottlerGuard`, `JwtAuthGuard`, `TenantContextGuard`, `RolesGuard`) para garantizar un orden determinista de ejecución en NestJS.
- Este orden garantiza que el rate limiting se ejecute antes de cualquier consulta a PostgreSQL realizada por `TenantContextGuard` y antes de la comparación de contraseñas con `bcrypt` en el login.
- Comportamiento efectivo de ejecución de los guards globales en NestJS: `AuthThrottlerGuard` se ejecuta también en endpoints marcados con `@Public()` (como `POST /api/auth/login` y `GET /api/health`), no depende de un usuario previamente autenticado y protege efectivamente `POST /api/auth/login` frente a ataques de fuerza bruta o abuso de recursos.

### Guards de método

| Guard | Uso | Función |
| --- | --- | --- |
| `SessionCookieGuard` | `refresh`, `me`, `organizations`, `select` | Resuelve `nexo_rt` y construye `AuthContext` desde la sesión. |
| `CsrfGuard` | `refresh`, `logout`, `select` | Valida Origin, Referer y `X-CSRF-Protection`. |

- `logout` no usa `SessionCookieGuard`: resuelve la cookie en el servicio y siempre responde `204`.
- `refresh`, `me`, `organizations` y `select` se marcan `@Public()` para el `JwtAuthGuard` y se protegen con `SessionCookieGuard`.
- `CsrfGuard` se declara antes de `SessionCookieGuard` para no tocar base de datos ante un origen inválido.

### Decoradores

- `@Public()` marca una ruta como exenta de JWT y de contexto de tenant.
- `@Roles(...roles)` exige que el rol efectivo de la organización activa esté en la lista.
- `@PlatformRoles(...roles)` exige que `platformRole` esté en la lista.
- `@CurrentAuth()` inyecta `AuthContext` en el handler.
- Sin metadata de roles, la ruta solo exige autenticación válida.

### Reglas de aislamiento

- `orgId` y `mspId` se leen solo de `AuthContext`; jamás de body, query o cabecera.
- El claim `role` no autoriza. `TenantContextGuard` recalcula el rol efectivo y rechaza si el claim no coincide, exigiendo refresh.
- Si `ver` no coincide con `User.sessionVersion`, `401` inmediato.
- Si el usuario, la organización o la MSP están inactivos o eliminados lógicamente, `401`.
- Todo recurso fuera de ámbito responde `404`.
- `TenantContextGuard` y `RolesGuard` se entregan en esta spec y se consumen desde la Spec 04; aquí se prueban por unidad con `ExecutionContext` simulado.

## Auditoría

`AuditModule` mínimo, solo de escritura, con `AuditService.record(event)`. La consulta y la retención pertenecen a la Spec 10.

| Acción | `entityType` | `entityId` | `organizationId` | `metadata` |
| --- | --- | --- | --- | --- |
| `auth.login_failed` | `User` | `userId` o `null` | `null` | `{ reason: 'invalid_credentials' \| 'no_selectable_organizations', emailHash }` |
| `auth.login_succeeded` | `User` | `userId` | `null` | `{ platform: boolean }` |
| `auth.logout` | `RefreshToken` | `sessionId` | `organizationId` del token | `{ familyId }` |
| `auth.organization_selected` | `Organization` | `organizationId` destino | `organizationId` destino | `{ fromOrganizationId }` |
| `auth.refresh_reused` | `RefreshToken` | `sessionId` presentado | `organizationId` de la familia | `{ familyId }` |
| `auth.cross_tenant_denied` | `Organization` | `organizationId` intentado | `null` | `{ attemptedOrganizationId }` |

Reglas:

- `emailHash` es `sha256(email normalizado)` en hexadecimal; nunca el email en claro cuando el usuario no existe.
- `auth.login_failed` audita `reason: 'invalid_credentials'` ante credenciales incorrectas, usuario inexistente (`userId: null`), inactivo o eliminado; y `reason: 'no_selectable_organizations'` con su `userId` cuando un usuario normal tiene credenciales válidas pero carece de organizaciones activas seleccionables.
- `ipAddress` y `userAgent` se rellenan desde la request; `userAgent` se trunca de forma segura a un máximo de 512 caracteres por puntos de código Unicode (sin partir pares sustitutos / surrogate pairs), garantizando compatibilidad con la longitud de la columna existente en PostgreSQL sin introducir cambios de esquema ni migraciones.
- `metadata` nunca contiene contraseñas, hashes de credenciales, tokens ni secretos.
- La auditoría de `auth.refresh_reused`, `auth.cross_tenant_denied` y `auth.organization_selected` se escribe en la misma transacción que su efecto.
- Un fallo al escribir auditoría dentro de la transacción revierte la operación; no se permite un efecto sin su registro.

## Dependencias y configuración

### Dependencias exactas

Versiones verificadas contra el registry el 2026-11-21 con `npm view <paquete> version` y `npm view <paquete> peerDependencies`. Se instalan con `--save-exact`.

| Paquete | Versión | Tipo | Propósito |
| --- | --- | --- | --- |
| `@nestjs/passport` | 12.0.2 | dependency | Integración Passport con Nest 12 |
| `@nestjs/jwt` | 12.0.5 | dependency | Firma y verificación HS256 |
| `passport` | 0.7.0 | dependency | Motor de estrategias |
| `passport-jwt` | 4.0.1 | dependency | Estrategia bearer |
| `bcrypt` | 6.0.0 | dependency | Hash de contraseñas |
| `@nestjs/throttler` | 6.8.0 | dependency | Rate limiting |
| `cookie-parser` | 1.4.7 | dependency | Lectura de `nexo_rt` |
| `@types/passport` | 1.0.17 | devDependency | Tipos |
| `@types/passport-jwt` | 4.0.1 | devDependency | Tipos |
| `@types/bcrypt` | 6.0.0 | devDependency | Tipos |
| `@types/cookie-parser` | 1.4.10 | devDependency | Tipos |

- `jsonwebtoken` 9.0.3 llega como dependencia transitiva de `@nestjs/jwt`; no se instala directamente.
- No se instala `passport-local`: el login es un endpoint con DTO y servicio propios.
- Cualquier otra dependencia requiere aprobación explícita del propietario.

### Variables de entorno

| Archivo | Variable | Ejemplo | Uso |
| --- | --- | --- | --- |
| `backend/.env` | `JWT_ACCESS_SECRET` | 32+ bytes aleatorios | Firma HS256; obligatoria |
| `backend/.env` | `JWT_ACCESS_TTL` | `900` | TTL del access token en segundos |
| `backend/.env` | `CORS_ORIGIN` | `http://localhost:5173,http://localhost:4173` | Allowlist exacta separada por comas |
| `backend/.env` | `TRUST_PROXY` | `0` | Valor de `app.set('trust proxy', …)` |
| `backend/.env` | `THROTTLING_ENABLED` | `true` | Activa o desactiva el rate limiting |
| `backend/.env` | `TEST_DATABASE_URL` | `postgresql://nexoit:nexoit_dev@localhost:5432/nexoit_test` | Base desechable para E2E |

- Los `.env.example` se actualizan; los `.env` reales no se versionan.
- `JWT_ACCESS_SECRET` se valida al arrancar: mínimo 32 bytes. El error no imprime el valor.
- `TRUST_PROXY` se parsea como entero; un valor inválido detiene el arranque.
- `THROTTLING_ENABLED` vale `true` por defecto y solo se desactiva con el literal `false`.

### Scripts

- `db:test:setup`: `node scripts/setup-test-db.mjs`.
- Se conservan `typecheck`, `lint`, `test` y `test:e2e`.

## Estructura de archivos

```text
backend/
├─ scripts/
│  └─ setup-test-db.mjs
├─ src/
│  ├─ app.setup.ts                      # prefijo, pipes, cookie-parser, CORS, trust proxy, Swagger
│  ├─ main.ts                           # create + configureApp + listen
│  ├─ common/
│  │  ├─ decorators/
│  │  │  ├─ current-auth.decorator.ts
│  │  │  ├─ public.decorator.ts
│  │  │  ├─ roles.decorator.ts
│  │  │  └─ platform-roles.decorator.ts
│  │  ├─ guards/
│  │  │  ├─ auth-throttler.guard.ts
│  │  │  ├─ csrf.guard.ts
│  │  │  ├─ jwt-auth.guard.ts
│  │  │  ├─ roles.guard.ts
│  │  │  ├─ session-cookie.guard.ts
│  │  │  └─ tenant-context.guard.ts
│  │  ├─ types/auth-context.ts
│  │  └─ utils/
│  │     ├─ advisory-lock.util.ts
│  │     └─ transaction-retry.util.ts
│  └─ modules/
│     ├─ audit/
│     │  ├─ audit.module.ts
│     │  └─ audit.service.ts
│     └─ auth/
│        ├─ auth.constants.ts
│        ├─ auth.controller.ts
│        ├─ auth.module.ts
│        ├─ auth.service.ts
│        ├─ password-policy.service.ts
│        ├─ session.service.ts
│        ├─ token.service.ts
│        ├─ dto/
│        │  ├─ auth-user.dto.ts
│        │  ├─ login.dto.ts
│        │  ├─ organization-option.dto.ts
│        │  ├─ select-organization.dto.ts
│        │  └─ session-response.dto.ts
│        └─ strategies/
│           └─ jwt.strategy.ts
└─ test/
   ├─ auth-concurrency.e2e-spec.ts
   ├─ auth-login.e2e-spec.ts
   ├─ auth-refresh.e2e-spec.ts
   ├─ auth-security.e2e-spec.ts
   ├─ auth-session.e2e-spec.ts
   └─ helpers/
      ├─ create-test-app.ts
      ├─ seed.ts
      ├─ setup-env.ts
      └─ test-db.ts
```

No se crean entidades, migraciones, carpetas de frontend ni módulos de dominio distintos de `auth` y `audit`.

## Base de datos de prueba

- `TEST_DATABASE_URL` apunta a `nexoit_test`, una base desechable en el mismo contenedor PostgreSQL.
- Seguro fail-fast obligatorio:
  - `scripts/setup-test-db.mjs` y `test/helpers/setup-env.ts` (antes de copiar `TEST_DATABASE_URL` sobre `DATABASE_URL`) deben validar de forma fail-fast que el nombre de la base de datos objetivo en `TEST_DATABASE_URL` sea exactamente `nexoit_test` y que difiera de la base configurada en el `DATABASE_URL` original (desarrollo), abortando inmediatamente con error descriptivo antes de conectar, crear la base o ejecutar migraciones.
  - `test/helpers/test-db.ts` (`truncateAll()`), que se ejecuta en tiempo de pruebas después de que `setup-env.ts` ya sobreescribió `DATABASE_URL`, **no** debe exigir que `TEST_DATABASE_URL` difiera de `DATABASE_URL`; debe validar de forma fail-fast que `NODE_ENV === 'test'`, que la base objetivo en `DATABASE_URL` y `TEST_DATABASE_URL` sea exactamente `nexoit_test` y verificar en la conexión activa mediante consulta SQL que `current_database()` sea estrictamente `'nexoit_test'` antes de ejecutar `TRUNCATE`.
- `scripts/setup-test-db.mjs`:
  1. Valida el seguro fail-fast sobre `TEST_DATABASE_URL` frente al `DATABASE_URL` original.
  2. Deriva la URL de administración conectando a la base `postgres` del mismo servidor.
  3. Crea `nexoit_test` si no existe.
  4. Ejecuta `npm run migration:run` en un proceso hijo con `DATABASE_URL=TEST_DATABASE_URL`.
- `test/helpers/setup-env.ts` se registra en `setupFiles` de `vitest.config.e2e.ts`, valida de forma fail-fast que `TEST_DATABASE_URL` apunte a `nexoit_test` y difiera del `DATABASE_URL` original, fija `NODE_ENV=test` y copia `TEST_DATABASE_URL` a `DATABASE_URL` antes de importar `AppModule`.
- `test/helpers/test-db.ts` expone `truncateAll()`, que valida `NODE_ENV === 'test'`, el nombre en las URLs y que `current_database() === 'nexoit_test'` en la conexión activa antes de ejecutar `TRUNCATE TABLE audit_logs, refresh_tokens, invitations, memberships, organizations, users RESTART IDENTITY CASCADE`.
- Las suites de login, refresh, sesión y seguridad ejecutan `truncateAll()` en `beforeEach`.
- La suite de concurrencia no trunca entre operaciones de un mismo caso; cada caso prepara su propio estado.
- Los tests no usan la base de desarrollo ni datos reales.
- `create-test-app.ts` construye la app con `Test.createTestingModule({ imports: [AppModule] })`, aplica `configureApp(app)` y `app.init()`, de modo que prefijo, pipes, cookie-parser y CORS coincidan con producción.
- `npm run test:e2e` exige PostgreSQL levantado y `nexoit_test` migrada.

## Plan de implementación

1. Instalar las dependencias exactas con `--save-exact` y actualizar `backend/.env.example` con las seis variables nuevas. Verificación: `npm view` resuelve cada versión, `npm run typecheck` y `npm run lint` pasan.
2. Crear `app.setup.ts` con prefijo `/api`, `ValidationPipe`, `cookieParser()`, CORS desde allowlist, `trust proxy` y Swagger con `bearerAuth` y `cookieAuth`; `main.ts` pasa a usarlo. Verificación: `/api/health` y `/api/docs` responden igual que antes.
3. Crear `AuthContext`, `@Public`, `@Roles`, `@PlatformRoles`, `@CurrentAuth`, `TokenService`, `JwtStrategy` y `JwtAuthGuard` global. Verificación: `health` sigue público y los tests unitarios de firma, `typ`, algoritmo y `ver` pasan.
4. Implementar `PasswordPolicyService` con tests unitarios de longitud, clases, límite de 72 bytes y coincidencia con email y nombre (aplicable solo a futuras altas y cambios de contraseña, no a login).
5. Implementar `AuditModule` y `AuditService.record()` con test unitario de mapeo de columnas y rechazo de metadatos prohibidos.
6. Implementar en `SessionService` el cálculo de organizaciones seleccionables y la precedencia de Membership, con tests unitarios de los cuatro ejemplos de la Spec 01.
7. Implementar `POST /api/auth/login` completo: pendiente, plataforma independiente, validación técnica de 72 bytes UTF-8 antes de bcrypt sin normalización de contraseña, rechazo con `401` genérico sin sesión para usuario normal sin organizaciones seleccionables (auditando internamente `reason: 'no_selectable_organizations'`) y anti-enumeración. Verificación: E2E de login.
8. Implementar `advisory-lock.util.ts`, `transaction-retry.util.ts` y `POST /api/auth/refresh` con rotación, reúso, expiración y revocación de familia. Verificación: E2E de refresh.
9. Implementar `GET /api/auth/me` y `GET /api/auth/organizations`, incluidos los tres estados de sesión. Verificación: E2E de sesión.
10. Implementar `POST /api/auth/organizations/select` con rotación y `404` fuera de ámbito. Verificación: E2E de selección.
11. Implementar `POST /api/auth/logout` idempotente. Verificación: E2E de logout, incluido el caso sin cookie.
12. Implementar `SessionCookieGuard` y `CsrfGuard`, y cablearlos en los endpoints de cookie. Verificación: E2E de `403` por origen y cabecera, y de `401` por cookie ausente.
13. Configurar `ThrottlerModule` con los cuatro throttlers y registrar `AuthThrottlerGuard` como primer `APP_GUARD` en los providers de `AppModule` (orden determinista), con `getTracker` validando defensivamente `typeof req.body?.email === 'string'` y `generateKey` dividiendo `loginIp` (solo IP) y `loginEmail` (solo email normalizado) respetando `TRUST_PROXY`. Verificación: E2E de `429` y `Retry-After` en login y refresh.
14. Implementar `TenantContextGuard` y `RolesGuard` con tests unitarios de `ver` desactualizado, rol del claim distinto al efectivo y ausencia de metadata.
15. Crear `scripts/setup-test-db.mjs` y `test/helpers/setup-env.ts` con seguro fail-fast de `TEST_DATABASE_URL` frente a desarrollo; implementar `test/helpers/test-db.ts` (con validación de `NODE_ENV=test`, URLs a `nexoit_test` y verificación en conexión activa de `current_database() === 'nexoit_test'` antes de `TRUNCATE`); implementar la suite `auth-concurrency.e2e-spec.ts` con los seis casos obligatorios. Verificación: `npm run db:test:setup` desde cero y `npm run test:e2e`.
16. Actualizar `README.md` con variables, endpoints, códigos de error, comandos de test y advertencias de cookie. Verificación: `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run test:e2e` y `npm run migration:show` sin pendientes.

## Criterios de aceptación

- [ ] Existe `backend/src/modules/auth/` con controlador, servicios, DTOs y estrategia, y `backend/src/modules/audit/` con `AuditService` de escritura.
- [ ] `POST /api/auth/login` responde `200` con `accessToken: null` y `requiresOrganizationSelection: true` para un usuario con organizaciones.
- [ ] `POST /api/auth/login` de un `PLATFORM_ADMIN` responde `200` con access token, `organizations: []` y `requiresOrganizationSelection: false`.
- [ ] `POST /api/auth/login` de un usuario normal sin organizaciones seleccionables responde `401` con `{ "statusCode": 401, "message": "Credenciales inválidas" }`, no crea familia ni persiste sesión, no emite `Set-Cookie` y audita internamente `auth.login_failed` con `reason: 'no_selectable_organizations'`.
- [ ] `POST /api/auth/login` con email inexistente y con contraseña incorrecta devuelve el mismo `401` y el mismo cuerpo.
- [ ] `POST /api/auth/login` rechaza contraseñas mayores a 72 bytes UTF-8 antes de ejecutar bcrypt con `401` genérico y registra `auth.login_failed` con `reason: 'invalid_credentials'`.
- [ ] El login ejecuta una comparación bcrypt ficticia cuando el email no existe.
- [ ] La cookie `nexo_rt` se emite con `httpOnly`, `SameSite=Lax`, `Path=/api/auth` y `Max-Age` de 7 días.
- [ ] La cookie se marca `Secure` solo cuando `NODE_ENV=production`.
- [ ] El access token usa HS256, incluye los nueve claims definidos, `typ: 'access'` y TTL de `JWT_ACCESS_TTL`.
- [ ] La verificación rechaza un JWT con `alg: none`, con otro algoritmo o con `typ` distinto de `access`.
- [ ] El refresh token tiene 32 bytes, se persiste como SHA-256 y nunca aparece en el body ni en logs.
- [ ] `POST /api/auth/refresh` rota el token, revoca el anterior y emite cookie nueva.
- [ ] `POST /api/auth/refresh` con un token revocado revoca toda la familia, audita `auth.refresh_reused` y responde `401`.
- [ ] `POST /api/auth/refresh` con un token expirado revoca la familia y responde `401`.
- [ ] `POST /api/auth/refresh` de una familia pendiente responde `200` con `accessToken: null` y la lista actualizada.
- [ ] `POST /api/auth/refresh` de un `PLATFORM_ADMIN` reemite un access token de plataforma.
- [ ] `POST /api/auth/refresh` sin cookie responde `401` y limpia la cookie.
- [ ] `POST /api/auth/logout` responde `204` con y sin cookie válida y limpia la cookie con `Path=/api/auth`.
- [ ] `POST /api/auth/logout` revoca todos los tokens activos de la familia y audita `auth.logout`.
- [ ] `GET /api/auth/me` funciona en sesión pendiente y devuelve `activeOrganization: null` y la lista de organizaciones.
- [ ] `GET /api/auth/me` no emite ni rota tokens.
- [ ] `GET /api/auth/organizations` devuelve `[]` para `PLATFORM_ADMIN`.
- [ ] `GET /api/auth/organizations` aplica la precedencia de Membership y excluye organizaciones suspendidas o eliminadas.
- [ ] `POST /api/auth/organizations/select` revoca el token actual y emite uno nuevo con el mismo `familyId` y el `organizationId` de destino.
- [ ] `POST /api/auth/organizations/select` sobre una organización fuera de ámbito responde `404` y audita `auth.cross_tenant_denied`.
- [ ] `POST /api/auth/organizations/select` sobre una organización suspendida responde `404`.
- [ ] Un `CLIENT` con `Membership` en su MSP y en la `CLIENT` recibe el rol de la MSP en `select` y en `organizations`.
- [ ] Los endpoints con cookie exigen `Origin` permitido y `X-CSRF-Protection: 1`; sin ellos responden `403`.
- [ ] Las peticiones sin `Origin` se permiten en los endpoints con cookie.
- [ ] `GET /api/auth/me` y `GET /api/auth/organizations` no exigen cabecera CSRF.
- [ ] CORS usa la allowlist exacta de `CORS_ORIGIN`, `credentials: true` y sin comodines.
- [ ] El login se limita a 5 peticiones por minuto por cuenta (email normalizado) y 20 por minuto por IP.
- [ ] El refresh se limita a 30 peticiones por minuto por IP y el resto a 100 por minuto por IP.
- [ ] Una petición limitada responde `429` con `Retry-After` y el cuerpo `Demasiadas solicitudes`.
- [ ] `THROTTLING_ENABLED=false` desactiva el rate limiting.
- [ ] La política de contraseñas exige 12 caracteres, 72 bytes máximo, 3 de 4 clases y rechaza el email y los tokens del nombre (aplicable en altas y cambios, no en login).
- [ ] Las contraseñas se almacenan y comparan con bcrypt coste 12.
- [ ] `JWT_ACCESS_SECRET` con menos de 32 bytes impide el arranque sin imprimir el valor.
- [ ] `app.set('trust proxy', TRUST_PROXY)` se aplica y `req.ip` alimenta el rate limiting y la auditoría.
- [ ] `AuditService` registra los seis eventos con `ipAddress` y `userAgent` (truncado de forma segura a un máximo de 512 caracteres por puntos de código Unicode sin partir pares sustitutos) y sin contraseñas, hashes de credenciales ni tokens.
- [ ] `auth.refresh_reused`, `auth.cross_tenant_denied` y `auth.organization_selected` se escriben en la misma transacción que su efecto.
- [ ] `TenantContextGuard` rechaza un `ver` distinto de `User.sessionVersion` con `401`.
- [ ] `TenantContextGuard` rechaza usuario inactivo, organización suspendida y MSP suspendida.
- [ ] `RolesGuard` autoriza con el rol efectivo de base de datos y no con el claim del token.
- [ ] `orgId` y `mspId` no se aceptan en body, query ni cabecera en ningún endpoint.
- [ ] Las transacciones usan `READ COMMITTED` y `pg_advisory_xact_lock` con claves ordenadas ascendentemente.
- [ ] El reintento solo cubre `40P01` y `40001`, con máximo 3 intentos, y agota con `503`.
- [ ] Dos `refresh` concurrentes con el mismo token dejan un solo ganador, la familia revocada y un único `auth.refresh_reused`.
- [ ] `refresh` concurrente con `logout` no deja tokens activos.
- [ ] `login` concurrente con una revocación por usuario no deja familias válidas.
- [ ] `select` concurrente con la suspensión de la organización destino no emite access token para ella.
- [ ] Dos `select` concurrentes dejan un único token activo con un único `organizationId`.
- [ ] `scripts/setup-test-db.mjs` y `test/helpers/setup-env.ts` validan de forma fail-fast que `TEST_DATABASE_URL` apunte a `nexoit_test` y difiera de la base de desarrollo original antes de conectar o migrar.
- [ ] `test/helpers/test-db.ts` valida de forma fail-fast `NODE_ENV === 'test'`, URLs a `nexoit_test` y verifica en la conexión activa que `current_database()` sea estrictamente `'nexoit_test'` antes de truncar.
- [ ] `scripts/setup-test-db.mjs` crea `nexoit_test` desde cero y aplica las migraciones.
- [ ] `test/helpers/test-db.ts` trunca las seis tablas entre tests tras validar el seguro fail-fast.
- [ ] `npm test` y `npm run test:e2e` pasan contra `nexoit_test`.
- [ ] `npx tsc --noEmit` pasa sin errores y sin `any` explícito.
- [ ] `npm run lint` pasa sin errores.
- [ ] `npm run migration:show` no reporta pendientes y no se añadió ninguna migración.
- [ ] `GET /api/health` sigue siendo público y no requiere cookie ni bearer.
- [ ] Swagger documenta `bearerAuth`, `cookieAuth`, los seis endpoints y sus códigos de error.
- [ ] `README.md` documenta variables, endpoints, errores, base de test y comandos de verificación.

## Decisiones tomadas y descartadas

- **Sí:** login siempre crea sesión pendiente y exige `select` explícito. Uniformiza el flujo y evita ramas ocultas; el frontend puede auto-seleccionar cuando la lista tiene un solo elemento.
- **No:** auto-selección cuando existe una única organización. Ahorraba un roundtrip a costa de lógica condicional y de estados distintos en login.
- **No:** `organizationId` opcional en el body del login. Añadía un campo de tenant al endpoint más expuesto.
- **Sí:** refresh con caducidad deslizante de 7 días. Un usuario activo no vuelve a autenticarse y la rotación corta el robo.
- **No:** caducidad absoluta por familia ni tope absoluto. Obligaban a re-login periódico o a persistir el inicio de familia sin valor claro en el MVP.
- **Sí:** seis endpoints de sesión. Es el mínimo que permite al frontend operar sin adivinar estado.
- **No:** incluir cambio de contraseña en `/api/auth`. Solapa con `usuarios-y-memberships` y con la revocación masiva de esa spec.
- **No:** recuperación de contraseña. Requiere una entidad nueva, que modificaría la Spec 01, y email inexistente.
- **No:** login de usuario sin organizaciones con respuesta `200` sin cookie. Creaba una inconsistencia de sesión (éxito HTTP sin capacidad de operar) y abría un vector de enumeración sobre si una cuenta tiene o no organizaciones. Se descarta.
- **Sí:** login de usuario normal sin organizaciones seleccionables responde `401` genérico (`{ "statusCode": 401, "message": "Credenciales inválidas" }`) idéntico a credenciales erróneas. No crea familia ni emite `Set-Cookie`; audita internamente `reason: 'no_selectable_organizations'` con `userId`. La regla de dominio exige al menos una organización habilitada para establecer sesión y la respuesta externa no revela la existencia ni el estado de las organizaciones.
- **Sí:** todos los endpoints de `/api/auth` salvo `login` usan solo la cookie. Un mecanismo por endpoint y `me` funciona en sesión pendiente.
- **No:** aceptar bearer o cookie indistintamente en `me` y `organizations`. Duplicaba caminos de validación y el riesgo de divergencia entre ellos.
- **Sí:** `select` rota el token y emite uno nuevo con el mismo `familyId`. Mantiene la semántica de rotación y el secreto anterior deja de servir.
- **No:** actualizar `organizationId` en la fila actual sin cambiar el secreto. Dejaba vivo un token presentado antes del cambio de ámbito.
- **Sí:** CSRF por allowlist de Origin más cabecera `X-CSRF-Protection`. Dos capas baratas y sin estado adicional.
- **No:** double-submit cookie. Añadía una cookie legible por JavaScript y más superficie de error sin mejorar el caso real.
- **No:** confiar solo en `SameSite=Lax`. Una sola capa para la única credencial automática del sistema.
- **Sí:** `@nestjs/throttler` con cuatro throttlers nombrados; `getTracker` defensivo ante tipos no string y `generateKey` dividiendo `loginIp` (solo IP) y `loginEmail` (solo email normalizado). Protege bcrypt y limita por IP y por cuenta.
- **No:** rate limiting propio en memoria. Reinventa almacenamiento, ventanas y cabeceras que la librería ya resuelve.
- **Sí:** política de 12 caracteres, 72 bytes, 3 de 4 clases y rechazo de email y nombre. Equilibrio entre seguridad y fricción, con un límite explícito por bcrypt.
- **No:** denylist de contraseñas comunes. Requiere un dataset o dependencia nueva.
- **Sí:** HS256 con secreto en `JWT_ACCESS_SECRET`. Un solo servicio y sin gestión de claves.
- **No:** RS256 ni rotación por `kid`. Complejidad operativa sin necesidad en el MVP.
- **Sí:** CORS con lista separada por comas y peticiones sin Origin permitidas. Compatible con curl y tests sin abrir el navegador.
- **No:** exigir Origin en todas las peticiones. Rompía clientes no navegador sin ganancia real de seguridad.
- **Sí:** `pg_advisory_xact_lock` con claves ordenadas ascendentemente. Cubre familia, usuario y organización con un orden fijo y sin filas ancla.
- **No:** `SELECT ... FOR UPDATE` sobre filas. Exigía una fila ancla por familia y no cubría familias ya revocadas.
- **No:** `SERIALIZABLE`. Más abortos y reintentos para un problema que los locks resuelven de forma determinista.
- **Sí:** `READ COMMITTED` con locks. Las invariantes quedan protegidas explícitamente y el coste es menor.
- **Sí:** reintento acotado a 3 ante `40P01` y `40001`. Absorbe contención puntual sin bucles infinitos.
- **No:** reintento ilimitado o reintento de errores distintos. Riesgo de bloqueo y de enmascarar fallos reales.
- **Sí:** sin ventana de gracia para refresh concurrente. Es el valor por defecto de la Spec 01 y el frontend usa single-flight.
- **Sí:** cuatro `APP_GUARD` registrados en orden determinista estricto en `AppModule` (`AuthThrottlerGuard` -> `JwtAuthGuard` -> `TenantContextGuard` -> `RolesGuard`). Garantiza que el rate limiting opere antes de cualquier consulta a PostgreSQL o hash con bcrypt, cubriendo también rutas `@Public()`.
- **No:** guards por controlador. Un olvido deja una ruta abierta.
- **No:** CSRF global a todo método no seguro. Complica endpoints públicos futuros sin aportar al contrato actual.
- **Sí:** `AuditModule` mínimo de escritura. Auth necesita auditar ya; la consulta y la retención siguen en la Spec 10.
- **Sí:** seis eventos de auditoría, sin evento por rotación. Trazabilidad útil sin una fila por refresh.
- **No:** auditar cada rotación. Volumen alto y poco valor operativo.
- **Sí:** `nexoit_test` con seguro fail-fast de dos fases. `setup-test-db.mjs` y `setup-env.ts` validan que `TEST_DATABASE_URL` sea `nexoit_test` y difiera del `DATABASE_URL` original; `test-db.ts` (`truncateAll()`), ejecutado tras pisar `DATABASE_URL`, valida `NODE_ENV=test`, nombre de base y `current_database() === 'nexoit_test'` en la conexión activa.
- **No:** reutilizar la base de desarrollo con rollback. No cubre HTTP real ni transacciones concurrentes.
- **No:** segundo servicio PostgreSQL en Compose. Más consumo sin necesidad en el MVP.
- **Sí:** unitarias de servicios críticos más E2E completas. Diagnóstico granular y contrato verificado.
- **No:** solo E2E. Un fallo de política o de derivación de rol queda difícil de localizar.
- **Sí:** `TRUST_PROXY` configurable con default 0. Permite desplegar detrás de proxy sin confiar en `X-Forwarded-For` por defecto.
- **Sí:** `THROTTLING_ENABLED` para desactivar el rate limiting en tests. Evita suites frágiles y permite probar los límites de forma explícita.
- **Sí:** `configureApp(app)` compartido entre `main.ts` y los tests. Garantiza que E2E valide la misma configuración que producción.
- **No:** `helmet`. No está en el stack aprobado y no forma parte de los controles diferidos.
- **Sí:** `jti` generado en memoria para el access token. No se persiste y no contradice la regla de UUID generados por la base de datos para claves persistidas.
- **No:** claims `iss` y `aud`. La Spec 01 fija la lista de claims y no los incluye.

## Riesgos

| Riesgo | Mitigación |
| --- | --- |
| Fuerza bruta o credential stuffing sobre `login` | Rate limiting por IP+email y por IP antes de bcrypt, `401` genérico y auditoría de cada fallo. |
| Ataque de temporización para enumerar emails | Comparación bcrypt ficticia con hash constante cuando el email no existe y cuerpo de error idéntico. |
| Coste de bcrypt 12 como vector de agotamiento de CPU | Límite de 5 intentos por minuto por cuenta y de 20 por IP; rechazo técnico previo de contraseñas mayores a 72 bytes UTF-8; bcrypt se ejecuta fuera de la transacción. |
| `bcrypt` nativo falla al compilar en Windows | Verificar la instalación y el binario precompilado en el paso 1; si falla, detenerse y consultar antes de sustituirlo. |
| Colisión de claves de advisory lock | Derivación con `sha256` a 64 bits y orden ascendente fijo; la colisión solo serializa de más, nunca de menos. |
| Deadlock por orden de locks inconsistente | Util compartido que ordena siempre las claves; prohibido adquirir locks fuera de `advisory-lock.util.ts`. |
| Revocación que no alcanza un token recién creado | Locks de familia, usuario y organización en la misma transacción y relectura de todas las filas tras adquirirlos. |
| Cookie no se borra por `Path` distinto | `clearCookie` con `Path=/api/auth` y test E2E que comprueba el `Set-Cookie` de borrado. |
| Fuga de la cookie o del refresh token en logs | Prohibido registrar cookies, tokens y `token_hash`; auditoría solo con `familyId` y `sessionId`. |
| Reúso legítimo por refresh paralelo del frontend | Single-flight documentado en el contrato y respuesta `401` clara; sin ventana de gracia por decisión explícita. |
| Tests E2E contra la base de desarrollo | Seguro fail-fast en dos fases: `scripts/setup-test-db.mjs` y `setup-env.ts` exigen que `TEST_DATABASE_URL` sea `nexoit_test` y difiera de la base original; `test-db.ts` comprueba `NODE_ENV=test` y `current_database() === 'nexoit_test'` antes de `TRUNCATE`. |
| Suite E2E frágil por rate limiting | `THROTTLING_ENABLED=false` por defecto en test y suite dedicada con límites explícitos. |
| Divergencia entre la configuración de producción y la de test | `configureApp(app)` compartido entre `main.ts` y `create-test-app.ts`. |
| `CORS_ORIGIN` mal configurado en producción | Arranque fallido si falta; comparación exacta sin comodines y `403` en CSRF cuando el origen no coincide. |
| Secretos débiles o ausentes | Validación de longitud mínima de `JWT_ACCESS_SECRET` al arrancar, sin imprimir el valor. |
| Crecimiento de `audit_logs` por `login_failed` | Rate limiting previo y política de retención en la Spec 10. |

## Lo que **no** está en esta spec

- Recuperación de contraseña y envío de emails.
- Cambio de contraseña por el usuario.
- Invitaciones, alta de usuarios, cambios de rol y bajas.
- Endpoints operativos de organizaciones, inventario, tickets, mantenimiento, dashboard y auditoría.
- Consulta, filtros y retención de `AuditLog`.
- Suspensión y reactivación de organizaciones y su revocación masiva.
- Frontend, su scaffolding y su estado de autenticación.
- MFA, SSO, roles personalizados, Redis y sesiones server-side.
- Ventana de gracia para refresh concurrente.
- `helmet`, CI/CD, Docker del backend y despliegue.
- Cualquier entidad, columna, enum, índice o migración nueva.

Cada uno de esos puntos, si se aborda, va en su propia spec.
