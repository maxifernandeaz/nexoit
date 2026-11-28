# NexoIT

NexoIT es una plataforma SaaS multi-tenant para proveedores de servicios gestionados (MSP). Permite administrar de forma centralizada y segura el inventario IT, los tickets de soporte, los usuarios y el mantenimiento de múltiples empresas clientes, manteniendo el aislamiento estricto entre organizaciones.

## Stack

- **Backend:** NestJS 12 (ESM) con TypeScript estricto.
- **Persistencia:** PostgreSQL 17 mediante TypeORM 0.3 y el driver `pg`.
- **Base de datos local:** Docker Compose con un único servicio PostgreSQL y volumen persistente.
- **Calidad y pruebas:** ESLint, Prettier y Vitest + Supertest.
- **Documentación de API:** Swagger en `/api/docs` con esquemas `bearerAuth` y `cookieAuth`.

## Requisitos

- Node.js 22 LTS (ver `.nvmrc`).
- npm.
- Docker con Docker Compose.

## Puesta en marcha

1. Crear los archivos de entorno a partir de los ejemplos:

   ```bash
   cp .env.example .env
   cp backend/.env.example backend/.env
   ```

2. Configurar las variables obligatorias en `backend/.env` (especialmente `JWT_ACCESS_SECRET` con un mínimo de 32 bytes UTF-8).

3. Levantar PostgreSQL:

   ```bash
   docker compose up -d
   ```

4. Instalar dependencias del backend:

   ```bash
   cd backend
   npm install
   ```

5. Aplicar las migraciones sobre la base de datos principal:

   ```bash
   npm run migration:run
   ```

6. (Opcional) Preparar la base de datos de pruebas para ejecutar tests E2E:

   ```bash
   npm run db:test:setup
   ```

7. Arrancar el backend en modo desarrollo:

   ```bash
   npm run start:dev
   ```

El backend queda disponible en `http://localhost:3000`, la comprobación de salud en `http://localhost:3000/api/health` y la documentación interactiva Swagger en `http://localhost:3000/api/docs`.

---

## Variables de entorno

El backend se configura mediante variables de entorno cargadas desde `backend/.env`.

| Variable | Tipo / Estado | Valor por defecto | Propósito y condiciones de uso |
| --- | --- | --- | --- |
| `NODE_ENV` | Opcional | `development` | Entorno de ejecución (`development`, `test`, `production`). En `production`, la cookie `nexo_rt` exige el atributo `Secure` y `CORS_ORIGIN` es obligatoria. |
| `PORT` | Opcional | `3000` | Puerto TCP en el que escucha el servidor HTTP. |
| `DATABASE_URL` | **Obligatoria** | — | URL de conexión a PostgreSQL para la base de datos principal de la aplicación (formato: `postgresql://user:password@host:port/dbname`). No debe incluir `?schema=public`. |
| `DB_LOGGING` | Opcional | `false` | Habilita el logging de consultas SQL de TypeORM únicamente cuando su valor exacto es `true`. |
| `JWT_ACCESS_SECRET` | **Obligatoria** | — | Clave secreta para la firma y verificación HS256 de los access tokens JWT. **Condición estricta:** debe contener al menos 32 bytes UTF-8. Si falta o tiene menor longitud, la aplicación aborta el arranque sin exponer su valor. |
| `JWT_ACCESS_TTL` | Opcional | `900` | Tiempo de vida del access token en segundos (por defecto 900 s = 15 minutos). Debe ser un entero positivo. |
| `INVITATION_TTL_HOURS` | Opcional | `168` | Tiempo de vida de las invitaciones en horas (por defecto 168 h = 7 días). Debe ser un entero positivo. |
| `CORS_ORIGIN` | **Obligatoria en prod** / Opcional en dev | `http://localhost:5173` *(solo dev)* | Allowlist de orígenes permitidos para CORS y validación de cabeceras `Origin`/`Referer` en protección CSRF. Lista separada por comas de orígenes exactos (ej. `http://localhost:5173,http://localhost:4173`). **Condición:** no admite comodines (`*`). En producción no puede estar vacía. |
| `TRUST_PROXY` | Opcional | `false` (o `0`) | Configuración `trust proxy` de Express para resolver `req.ip` detrás de reverse proxies (usado en rate limiting y auditoría). Acepta boolean (`true`/`false`) o un entero no negativo indicando el número exacto de saltos de proxy confiables (`0`, `1`, etc.). |
| `THROTTLING_ENABLED` | Opcional | `true` | Habilita o desactiva globalmente el guard de rate limiting (`AuthThrottlerGuard`). Si se establece exactamente en `false`, se desactiva el throttling. En `NODE_ENV=test` se omite por defecto en peticiones ordinarias. |
| `TEST_DATABASE_URL` | **Obligatoria para test:e2e** | — | URL de conexión PostgreSQL para la base de datos descartable de pruebas E2E. **Condiciones estrictas de seguridad (fail-fast):** debe usar protocolo `postgres:` o `postgresql:`, debe apuntar obligatoriamente a una base de datos nombrada `nexoit_test` y debe ser distinta de `DATABASE_URL`. |

---

## Autenticación, sesión y seguridad

El sistema de autenticación de NexoIT implementa un esquema híbrido de tokens y aislamiento multi-tenant estricto:

- **Access Token:** JWT firmado con algoritmo HS256, tiempo de vida corto (15 minutos por defecto) y claims de contexto: `sub`, `orgId`, `mspId`, `role`, `platformRole`, `ver` (`sessionVersion`), `jti`, `typ: 'access'`, `iat`, `exp`. Se utiliza para autorizar llamadas a endpoints operativos mediante la cabecera `Authorization: Bearer <token>`.
- **Refresh Token:** Token opaco criptográfico de 256 bits codificado en base64url, con caducidad deslizante de 7 días. Se almacena en la base de datos únicamente como hash SHA-256 (`tokenHash`) asociado a una familia (`familyId`). Se transporta exclusivamente en la cookie segura `nexo_rt`.
- **Estados de sesión:**
  - *Sesión pendiente:* Usuario de tenant autenticado pero sin organización seleccionada (`organizationId = null`, `requiresOrganizationSelection: true`, `accessToken: null`). Permite consultar `/api/auth/me`, `/api/auth/organizations`, seleccionar organización vía `organizations/select`, rotar token o cerrar sesión.
  - *Sesión activa:* Usuario con organización seleccionada (`organizationId` establecido, `requiresOrganizationSelection: false`, `accessToken` operativo emitido con el rol efectivo y el ámbito derivado).
  - *Sesión de plataforma:* Cuenta con `platformRole = PLATFORM_ADMIN`. Recibe access token operativo de plataforma sin asociarse a ningún tenant (`orgId = null`, `mspId = null`).
- **Rotación y anti-reúso:** Cada uso de `POST /api/auth/refresh` o `POST /api/auth/organizations/select` revoca inmediatamente el token presentado y emite uno nuevo en la misma familia. Si se detecta la reutilización de un token revocado, el sistema revoca inmediatamente toda la familia de sesiones, elimina la cookie y audita internamente el evento `auth.refresh_reused`.
- **Anti-enumeración:** `POST /api/auth/login` devuelve exactamente la misma respuesta genérica `401 Unauthorized` (`{ "statusCode": 401, "message": "Credenciales inválidas" }`) ante contraseñas incorrectas, usuarios inexistentes (ejecutando una comparación bcrypt ficticia con coste 12), usuarios inactivos o eliminados, contraseñas que exceden el límite técnico de bcrypt (72 bytes UTF-8) y usuarios normales que no disponen de organizaciones seleccionables habilitadas.

### Endpoints de autenticación y sesión

Todos los endpoints se encuentran bajo el prefijo global `/api`. Salvo `login`, todos los endpoints de autenticación se gestionan mediante la cookie `nexo_rt`.

#### 1. `POST /api/auth/login`
- **Propósito:** Autentica a un usuario mediante credenciales (`email` y `password`). Emite la cookie `nexo_rt` y retorna el estado de sesión inicial.
- **Autenticación:** Pública (sin token previo).
- **Cookie y CSRF:** No requiere cookie previa ni cabeceras CSRF. Si el login es exitoso para un usuario con organizaciones o `PLATFORM_ADMIN`, emite la cookie `nexo_rt`.
- **Respuestas exitosas:**
  - `200 OK`: Retorna `SessionResponse` con datos de usuario y lista de organizaciones. Para usuarios de tenant retorna `requiresOrganizationSelection: true` y `accessToken: null`. Para `PLATFORM_ADMIN` retorna `requiresOrganizationSelection: false` y el access token de plataforma.
- **Códigos de error:**
  - `400 Bad Request`: Payload inválido o campos no declarados (validación estricta de DTO).
  - `401 Unauthorized`: `{ "statusCode": 401, "message": "Credenciales inválidas" }`. Se produce de forma indistinguible ante credenciales inválidas, usuario inexistente, usuario inactivo o usuario normal sin organizaciones activas disponibles.
  - `429 Too Many Requests`: `{ "statusCode": 429, "message": "Demasiadas solicitudes" }` con cabecera `Retry-After`. Límites: máximo 5 intentos por minuto por cuenta (`loginEmail`) y 20 intentos por minuto por IP (`loginIp`).
  - `503 Service Unavailable`: `{ "statusCode": 503, "message": "Servicio no disponible" }`. Se produce si se agotan los reintentos de transacción ante deadlocks de concurrencia (`runWithTransactionRetry`).

#### 2. `POST /api/auth/refresh`
- **Propósito:** Rota el refresh token recibido en la cookie `nexo_rt`, emite una nueva cookie y retorna la sesión renovada (reemitiendo el access token si la sesión está activa o es de plataforma).
- **Autenticación:** Requiere sesión mediante cookie `nexo_rt`.
- **Cookie y CSRF:** Requiere cookie `nexo_rt`. Requiere cabecera obligatoria `X-CSRF-Protection: 1`. Si la petición incluye `Origin` o `Referer`, su origen debe coincidir de forma estricta con la allowlist de `CORS_ORIGIN`.
- **Respuestas exitosas:**
  - `200 OK`: Retorna `SessionResponse` con la sesión actualizada y nueva cookie `Set-Cookie: nexo_rt`.
- **Códigos de error:**
  - `401 Unauthorized`: `{ "statusCode": 401, "message": "Sesión inválida o expirada" }`. Ocurre si la cookie no está presente, el token expiró, no existe, fue revocado (reúso) o el usuario/organización ya no están activos. Limpia la cookie del cliente.
  - `403 Forbidden`: `{ "statusCode": 403, "message": "Origen no permitido" }`. Falta la cabecera `X-CSRF-Protection: 1` o el `Origin`/`Referer` no pertenece a la allowlist.
  - `429 Too Many Requests`: `{ "statusCode": 429, "message": "Demasiadas solicitudes" }` con cabecera `Retry-After`. Límite: máximo 30 peticiones por minuto por IP (`refresh`).
  - `503 Service Unavailable`: `{ "statusCode": 503, "message": "Servicio no disponible" }`. Se produce si se agotan los reintentos de transacción ante deadlocks de concurrencia.

#### 3. `GET /api/auth/me`
- **Propósito:** Retorna la información de la sesión actual del usuario (datos personales, rol, estado de selección, organización activa si aplica y organizaciones disponibles). No rota ni emite nuevos tokens.
- **Autenticación:** Requiere sesión mediante cookie `nexo_rt`.
- **Cookie y CSRF:** Requiere cookie `nexo_rt`. No requiere cabeceras CSRF por ser un método HTTP seguro (`GET`).
- **Respuestas exitosas:**
  - `200 OK`: Retorna `SessionResponse` reflejando el estado actual. En sesión activa incluye `activeOrganization`; en sesión pendiente incluye `activeOrganization: null` y `requiresOrganizationSelection: true`.
- **Códigos de error:**
  - `401 Unauthorized`: `{ "statusCode": 401, "message": "Sesión inválida o expirada" }`. Cookie ausente o sesión inválida en base de datos. Limpia la cookie del cliente.
  - `429 Too Many Requests`: `{ "statusCode": 429, "message": "Demasiadas solicitudes" }` (límite general: 100 req/min por IP).

#### 4. `GET /api/auth/organizations`
- **Propósito:** Lista las organizaciones a las que el usuario autenticado tiene acceso, calculadas según la precedencia de membresías (MSP y clientes asociadas).
- **Autenticación:** Requiere sesión mediante cookie `nexo_rt`.
- **Cookie y CSRF:** Requiere cookie `nexo_rt`. No requiere cabeceras CSRF por ser un método seguro (`GET`).
- **Respuestas exitosas:**
  - `200 OK`: `{ "organizations": [ ... ] }`. Retorna un arreglo con las opciones de organización habilitadas ordenadas alfabéticamente (vacío para `PLATFORM_ADMIN`).
- **Códigos de error:**
  - `401 Unauthorized`: `{ "statusCode": 401, "message": "Sesión inválida o expirada" }`. Cookie ausente o sesión no válida. Limpia la cookie.
  - `429 Too Many Requests`: `{ "statusCode": 429, "message": "Demasiadas solicitudes" }` (límite general: 100 req/min por IP).

#### 5. `POST /api/auth/organizations/select`
- **Propósito:** Selecciona la organización activa para el contexto de la sesión. Rota el refresh token vinculando la familia a la organización elegida y emite un access token operativo con los claims `(orgId, mspId, role)`.
- **Autenticación:** Requiere sesión mediante cookie `nexo_rt`.
- **Cookie y CSRF:** Requiere cookie `nexo_rt`. Requiere cabecera obligatoria `X-CSRF-Protection: 1`. Valida `Origin`/`Referer` contra la allowlist `CORS_ORIGIN`.
- **Respuestas exitosas:**
  - `200 OK`: Retorna `SessionResponse` completo con `accessToken` JWT, `expiresIn` según `JWT_ACCESS_TTL` (900 por defecto), `tokenType: 'Bearer'`, `requiresOrganizationSelection: false`, `activeOrganization` seleccionada y nueva cookie `Set-Cookie: nexo_rt`.
- **Códigos de error:**
  - `400 Bad Request`: Payload inválido (ej. `organizationId` no es UUID v4 o campos no reconocidos).
  - `401 Unauthorized`: `{ "statusCode": 401, "message": "Sesión inválida o expirada" }`. Cookie ausente o token inválido/expirado/revocado. Limpia la cookie.
  - `403 Forbidden`: `{ "statusCode": 403, "message": "Origen no permitido" }`. Falta la cabecera `X-CSRF-Protection: 1` o el origen no está permitido.
  - `404 Not Found`: `{ "statusCode": 404, "message": "Organización no encontrada" }`. La organización no existe, está suspendida o eliminada, no es seleccionable para el usuario, o la petición proviene de un usuario `PLATFORM_ADMIN`. Audita internamente el intento cross-tenant denegado.
  - `429 Too Many Requests`: `{ "statusCode": 429, "message": "Demasiadas solicitudes" }` (límite general: 100 req/min por IP).
  - `503 Service Unavailable`: `{ "statusCode": 503, "message": "Servicio no disponible" }`. Fallo por concurrencia tras agotar reintentos de transacción.

#### 6. `POST /api/auth/logout`
- **Propósito:** Cierra la sesión revocando todos los refresh tokens activos de la familia asociada y eliminando la cookie `nexo_rt`. Es idempotente y no revela si la sesión era válida o ya había expirado.
- **Autenticación:** Pública / Cookie opcional.
- **Cookie y CSRF:** Cookie `nexo_rt` opcional. Requiere cabecera obligatoria `X-CSRF-Protection: 1`. Valida `Origin`/`Referer` contra la allowlist `CORS_ORIGIN`.
- **Respuestas exitosas:**
  - `204 No Content`: Sin cuerpo. Limpia siempre la cookie `nexo_rt` en el cliente.
- **Códigos de error:**
  - `403 Forbidden`: `{ "statusCode": 403, "message": "Origen no permitido" }`. Falta la cabecera `X-CSRF-Protection: 1` o el origen no coincide con `CORS_ORIGIN`.
  - `429 Too Many Requests`: `{ "statusCode": 429, "message": "Demasiadas solicitudes" }` (límite general: 100 req/min por IP).
  - `503 Service Unavailable`: `{ "statusCode": 503, "message": "Servicio no disponible" }`. Agotamiento de reintentos transaccionales.

---

### Cookie de sesión (`nexo_rt`) y protección CSRF

La cookie `nexo_rt` transporta el refresh token opaco bajo estrictos controles de seguridad configurados en `res.cookie`:

- `HttpOnly: true`: impide el acceso y la manipulación de la cookie desde scripts del lado del cliente (mitigación XSS).
- `SameSite: 'lax'`: provee aislamiento inicial contra Cross-Site Request Forgery (CSRF) en navegaciones entre sitios.
- `Path: '/api/auth'`: la cookie solo es enviada por el navegador en solicitudes dirigidas a los endpoints de autenticación, protegiendo los endpoints operativos de exposiciones innecesarias.
- `Secure`: se activa dinámicamente (`NODE_ENV === 'production'`). En producción requiere HTTPS estricto; en desarrollo permite pruebas locales sobre HTTP.
- `Max-Age: 604800000` (7 días en milisegundos): caducidad deslizante renovada en cada rotación.
- **Cliente HTTP:** al ser una cookie `HttpOnly` enviada en el dominio del backend, el frontend debe realizar sus peticiones con `credentials: 'include'` (fetch) o `withCredentials: true` (Axios) para que el navegador adjunte y reciba la cookie `nexo_rt`.

**Ciclo de vida de la cookie:**
- **Emisión:** emitida en `POST /api/auth/login` (para usuarios con organizaciones o `PLATFORM_ADMIN`).
- **Rotación:** renovada con un nuevo secreto en `POST /api/auth/refresh` y `POST /api/auth/organizations/select`.
- **Eliminación:** eliminada explícitamente mediante `res.clearCookie('nexo_rt', { path: '/api/auth', httpOnly: true, sameSite: 'lax', secure: ... })` en `POST /api/auth/logout` o ante cualquier error `401 Unauthorized` detectado en endpoints protegidos.

**Protección CSRF en profundidad:**
1. **Cabecera obligatoria `X-CSRF-Protection: 1`:** Los métodos mutantes (`POST`) que utilizan cookie (`refresh`, `organizations/select` y `logout`) exigen esta cabecera personalizada (`CsrfGuard`). Ningún sitio web de terceros puede forzar al navegador a enviar cabeceras personalizadas en peticiones cross-origin sin disparar una verificación previa (preflight `OPTIONS`).
2. **Validación estricta de `Origin` y `Referer`:** Si la solicitud incluye `Origin` o `Referer`, se verifica que el origen provenga exactamente de la allowlist configurada en `CORS_ORIGIN`. Peticiones no correspondientes son rechazadas con `403 Forbidden`. Las solicitudes sin `Origin` (ej. llamadas programáticas, curl o tests de integración) se permiten para facilitar la interoperabilidad.
3. **Uso de `TRUST_PROXY`:** En entornos de producción donde el backend se ubica detrás de un reverse proxy o balanceador de carga (Nginx, AWS ALB, Cloudflare), Express debe configurarse con la variable `TRUST_PROXY` (ej. `TRUST_PROXY=1`). Esto garantiza que `req.ip` refleje la dirección IP real del cliente y no la del balanceador interno, protegiendo las políticas de limitación de tasa (`AuthThrottlerGuard`) y la fidelidad de los registros de auditoría (`AuditLog`). **Importante:** no utilizar configuraciones más permisivas de las estrictamente necesarias (ej. no usar `true` indiscriminado) para evitar la falsificación de direcciones IP mediante cabeceras `X-Forwarded-For`.

---

## Gestión de organizaciones (Multi-Tenancy)

El módulo `organizations` (`backend/src/modules/organizations/`) gestiona la creación, consulta, edición, suspensión, reactivación y baja lógica de organizaciones `MSP` y `CLIENT`, garantizando el aislamiento por ámbito y la revocación transaccional de sesiones.

### Reglas de actor y aislamiento de ámbito

Todos los endpoints bajo `/api/organizations` requieren un access token JWT válido (`Authorization: Bearer <token>`) y se protegen con `OrganizationAccessGuard` además de los guards globales (`AuthThrottlerGuard`, `JwtAuthGuard`, `TenantContextGuard`, `RolesGuard`).

| Contexto autenticado | Modo | Permisos sobre `/api/organizations` |
| --- | --- | --- |
| `platformRole = PLATFORM_ADMIN`, `orgId = null`, `mspId = null`, `role = null` | Plataforma | Listar, crear, consultar, editar, suspender, reactivar y eliminar lógicamente organizaciones `MSP`. Cualquier intento sobre una `CLIENT` responde `404` y audita `auth.cross_tenant_denied`. |
| `platformRole = null`, `orgId !== null`, `orgId === mspId`, `role = MSP_ADMIN` | MSP | Listar su propia `MSP` y sus `CLIENT`; crear, consultar, editar, suspender, reactivar y eliminar lógicamente sus `CLIENT`; consultar y editar su propia `MSP` activa. `suspend`, `reactivate` y `DELETE` sobre su propia `MSP` responden `403`. |
| Cualquier otro contexto (`MSP_ADMIN` en contexto `CLIENT`, `MSP_TECHNICIAN`, `CLIENT_ADMIN`, `CLIENT_USER`) | — | Responde `403 Acceso denegado`. |

- **Derivación estricta del actor:** `type` (`MSP` o `CLIENT`) y `mspId` nunca se aceptan desde el cliente; se derivan del contexto autenticado y son inmutables.
- **Aislamiento cross-tenant:** intentar acceder a otra `MSP` o a una `CLIENT` fuera del ámbito responde `404 Organización no encontrada` y registra `auth.cross_tenant_denied` fuera de la transacción. Los UUID inexistentes o de organizaciones eliminadas responden `404` sin auditoría cross-tenant.

### Transiciones de estado, revocación y baja lógica

- **Unicidad de `slug`:** global entre todas las organizaciones (incluidas las eliminadas lógicamente). Se normaliza con `trim().toLowerCase()` y debe cumplir `^[a-z0-9]+(?:-[a-z0-9]+)*$` (3–60 caracteres). Un duplicado responde `409 El slug ya está en uso`.
- **Suspensión (`POST /api/organizations/:id/suspend`):**
  - Idempotente: si la organización ya está `SUSPENDED`, responde `200` sin cambios ni auditoría adicional.
  - Revoca en la misma transacción todos los `RefreshToken` activos del ámbito afectado y las familias pendientes (`organizationId IS NULL`) de usuarios que no conserven otra organización seleccionable.
  - Suspender una `MSP` bloquea operativamente a la `MSP` y a todas sus `CLIENT` sin modificar el `status` individual de las `CLIENT`.
- **Reactivación (`POST /api/organizations/:id/reactivate`):**
  - Idempotente: si la organización ya está `ACTIVE`, responde `200` sin cambios ni auditoría adicional.
  - No reactiva `CLIENT` en cascada, no emite tokens ni revive familias de refresh revocadas.
- **Baja lógica (`DELETE /api/organizations/:id`):**
  - Funciona desde `ACTIVE` o `SUSPENDED` y aplica `deletedAt` sin borrado físico ni restauración, manteniendo el `slug` reservado.
  - Precondiciones: para una `MSP`, cero `CLIENT` no eliminadas (`409 No se puede eliminar la organización porque tiene empresas cliente asociadas`); para `MSP` o `CLIENT`, cero memberships activas (`409 No se puede eliminar la organización porque tiene memberships activas`).
  - Revoca en la misma transacción los `RefreshToken` activos ligados al ámbito afectado y audita `organization.deleted`.

### Endpoints de organizaciones

| Método y ruta | Propósito | Códigos de respuesta |
| --- | --- | --- |
| `POST /api/organizations` | Crea una `MSP` (modo plataforma) o una `CLIENT` (modo MSP) con `name` y `slug`. | `201`, `400`, `401`, `403`, `409`, `429`, `503` |
| `GET /api/organizations` | Lista organizaciones dentro del ámbito con `page`, `limit`, `status` (`ACTIVE` \| `SUSPENDED`) y `search` (orden `name ASC, id ASC`). | `200`, `400`, `401`, `403`, `429` |
| `GET /api/organizations/:id` | Obtiene el detalle de una organización dentro del ámbito (incluidas suspendidas, excluidas eliminadas). | `200`, `400`, `401`, `403`, `404`, `429` |
| `PATCH /api/organizations/:id` | Edita `name` y/o `slug` (rechaza body vacío y valores `null`; no audita si no hay cambios). | `200`, `400`, `401`, `403`, `404`, `409`, `429`, `503` |
| `POST /api/organizations/:id/suspend` | Suspende una `MSP` (plataforma) o una `CLIENT` (MSP) con revocación transaccional de sesiones. | `200`, `400`, `401`, `403`, `404`, `429`, `503` |
| `POST /api/organizations/:id/reactivate` | Reactiva una `MSP` (plataforma) o una `CLIENT` (MSP) sin revivir sesiones previas. | `200`, `400`, `401`, `403`, `404`, `429`, `503` |
| `DELETE /api/organizations/:id` | Aplica baja lógica si cumple las precondiciones y revoca tokens activos del ámbito. | `204`, `400`, `401`, `403`, `404`, `409`, `429`, `503` |

Para verificar el módulo en `backend/`: `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run test:e2e` (contra `nexoit_test`) y `npm run migration:show`.

---

## Gestión de usuarios, memberships e invitaciones

El módulo `users` (`backend/src/modules/users/`) gestiona el ciclo de vida de invitaciones (`/api/invitations`), la administración de miembros (`/api/users`) y la autogestión de perfil y contraseña (`/api/users/me`), manteniendo aislamiento estricto por ámbito y revocación inmediata de sesiones.

### Reglas de actor y aislamiento de ámbito

| Actor | `/api/invitations` | `/api/users` (gestión) | `/api/users/me` |
| --- | --- | --- | --- |
| `PLATFORM_ADMIN` | Crear, listar y revocar invitaciones `MSP_ADMIN` sobre organizaciones `MSP` (`organizationId` obligatorio; `404` + `auth.cross_tenant_denied` si es `CLIENT`; `403` en otros roles). | Prohibido (`403`). | Permitido (incluye cambio de contraseña). |
| `MSP_ADMIN` *(sesión en `MSP`)* | Crear, listar y revocar invitaciones sobre su `MSP` o sus `CLIENT` (lectura permitida en `CLIENT` `SUSPENDED`; mutaciones `409`). | Listar, consultar, editar membership (`role`/`isActive`) y dar de baja lógica en su `MSP` o sus `CLIENT`. | Permitido. |
| `CLIENT_ADMIN` *(sesión en `CLIENT`)* | Crear, listar y revocar únicamente invitaciones `CLIENT_USER` de su `CLIENT`. | Solo sobre `CLIENT_USER` de su `CLIENT` (`403` sobre `CLIENT_ADMIN`; `404` + `auth.cross_tenant_denied` fuera de su `CLIENT`). | Permitido. |
| `MSP_TECHNICIAN` / `CLIENT_USER` | Prohibido (`403`). | Prohibido (`403`). | Permitido. |

### Invitaciones, memberships y bajas lógicas

- **Seguridad de invitaciones:** tokens criptográficos de 256 bits en `base64url` almacenados solo como hash SHA-256 (`tokenHash`), expiración configurable vía `INVITATION_TTL_HOURS` (168 h por defecto) y cabecera `Cache-Control: no-store` en creación y previsualización. Crear una nueva invitación revoca las pendientes previas del mismo `(organizationId, email)`.
- **Previsualización y aceptación pública (`POST /api/invitations/preview`, `POST /api/invitations/accept`):** protegidas con `AuthThrottlerGuard` y respuesta genérica `404 Invitación inválida o expirada` ante token inexistente, expirado, revocado, aceptado u organización suspendida/eliminada. `accept` crea `User` + `Membership` si el usuario es nuevo o valida su contraseña actual si ya existe.
- **Edición de membership (`PATCH /api/users/:id/membership`):** `no-op` (`200` sin `save` ni auditoría) si no hay cambios; prohíbe auto-modificación y desactivar/degradar al último `MSP_ADMIN` activo (`409`). Al desactivar, revoca selectivamente los `RefreshToken` del usuario objetivo en el ámbito afectado sin incrementar `sessionVersion`.
- **Baja lógica (`DELETE /api/users/:id`):** rechaza con `409` auto-eliminación, último `MSP_ADMIN` activo o existencia de cualquier `Membership` (activa o inactiva) fuera del ámbito del actor. Al confirmar, desactiva memberships en ámbito, revoca invitaciones pendientes del email, marca `deletedAt`, incrementa `sessionVersion`, revoca todos los `RefreshToken` del usuario y audita `user.deleted`.
- **Cambio de contraseña (`PATCH /api/users/me/password`):** verifica `currentPassword` (auditando `user.password_change_failed` fuera de transacción si falla), valida política de contraseña sin `trim()`, incrementa `sessionVersion` y revoca todas las familias de refresh tokens del usuario.

### Endpoints de invitaciones y usuarios

| Método y ruta | Propósito | Códigos de respuesta |
| --- | --- | --- |
| `POST /api/invitations` | Crea invitación (`Cache-Control: no-store`) y retorna `invitationToken` una única vez. | `201`, `400`, `401`, `403`, `404`, `409`, `429`, `503` |
| `GET /api/invitations` | Lista invitaciones paginadas con filtro por `status` (`PENDING`, `ACCEPTED`, `REVOKED`, `EXPIRED`). | `200`, `400`, `401`, `403`, `404`, `429` |
| `DELETE /api/invitations/:id` | Revoca una invitación pendiente (idempotente `200` si ya estaba revocada). | `200`, `400`, `401`, `403`, `404`, `409`, `429`, `503` |
| `POST /api/invitations/preview` | Endpoint `@Public()` (`Cache-Control: no-store`) que valida token e indica `existingUser`. | `200`, `400`, `404`, `429` |
| `POST /api/invitations/accept` | Endpoint `@Public()` para aceptar invitación (usuario nuevo o existente). | `200`, `400`, `401`, `404`, `409`, `429`, `503` |
| `GET /api/users` | Lista miembros no eliminados con filtros (`role`, `isActive`, `search`) y paginación. | `200`, `400`, `401`, `403`, `404`, `429` |
| `GET /api/users/:id` | Obtiene detalle de un miembro no eliminado en la organización objetivo. | `200`, `400`, `401`, `403`, `404`, `429` |
| `PATCH /api/users/:id/membership` | Modifica `role` y/o `isActive` de una membership (`no-op` si no hay cambios). | `200`, `400`, `401`, `403`, `404`, `409`, `429`, `503` |
| `DELETE /api/users/:id` | Baja lógica global del usuario, revocación de invitaciones y sesiones. | `204`, `400`, `401`, `403`, `404`, `409`, `429`, `503` |
| `PATCH /api/users/me` | Actualiza `fullName` del usuario autenticado (`no-op` si no cambia). | `200`, `400`, `401`, `404`, `429`, `503` |
| `PATCH /api/users/me/password` | Cambia contraseña propia, incrementa `sessionVersion` y revoca todas las sesiones. | `200`, `400`, `401`, `404`, `409`, `429`, `503` |

---

## Comandos del backend

Todos los comandos se ejecutan desde el directorio `backend/` (o mediante `npm --prefix backend <comando>`):

| Comando | Descripción |
| --- | --- |
| `npm run start:dev` | Arranca la aplicación en modo desarrollo con recarga en caliente (`watch`). |
| `npm start` | Arranca la aplicación en modo estándar. |
| `npm run start:debug` | Arranca la aplicación en modo depuración con soporte para inspectores Node.js. |
| `npm run start:prod` | Ejecuta la versión compilada en `dist/main.js` para entornos productivos. |
| `npm run build` | Compila la aplicación NestJS en el directorio `dist/`. |
| `npm run typecheck` | Ejecuta la verificación estricta de tipos de TypeScript con `tsc --noEmit`. |
| `npm run lint` | Ejecuta ESLint sobre el código fuente y las pruebas. |
| `npm run format` | Da formato automático al código con Prettier. |
| `npm run format:check` | Verifica que el código cumpla las reglas de formato de Prettier sin modificar archivos. |
| `npm test` | Ejecuta la suite de pruebas unitarias con Vitest. |
| `npm run test:watch` | Ejecuta las pruebas unitarias en modo interactivo (`watch`). |
| `npm run test:cov` | Ejecuta las pruebas unitarias y genera un reporte de cobertura de código. |
| `npm run test:e2e` | Ejecuta la suite completa de pruebas E2E contra PostgreSQL (`vitest.config.e2e.ts`). |
| `npm run db:test:setup` | Prepara de forma segura la base de datos descartable `nexoit_test` ejecutando `scripts/setup-test-db.mjs` con comprobaciones fail-fast y aplicando todas las migraciones. |
| `npm run migration:run` | Aplica todas las migraciones pendientes en la base de datos configurada en `DATABASE_URL`. |
| `npm run migration:show` | Muestra el estado de aplicación de cada migración (aplicada `[X]` o pendiente `[ ]`). |
| `npm run migration:generate` | Genera una nueva migración de TypeORM comparando entidades y esquema. |
| `npm run migration:revert` | Revierte la última migración aplicada en la base de datos. |

---

## Base de datos de pruebas (E2E)

Las pruebas de integración y concurrencia (`test:e2e`) requieren una base de datos PostgreSQL independiente (`nexoit_test`):

1. Definir `TEST_DATABASE_URL` en `backend/.env` apuntando a `nexoit_test` (ej. `postgresql://nexoit:nexoit_dev@localhost:5432/nexoit_test`).
2. Ejecutar la preparación inicial:

   ```bash
   npm run db:test:setup
   ```

   El script incluye un mecanismo fail-fast que verifica que `TEST_DATABASE_URL` y `DATABASE_URL` sean estrictamente distintas y que la base de pruebas se llame exactamente `nexoit_test` antes de crear la base y correr las migraciones.
3. Ejecutar las pruebas E2E:

   ```bash
   npm run test:e2e
   ```

---

## Health check

El endpoint `GET /api/health` es público y comprueba la conectividad operativa con PostgreSQL:

- `200 OK`: `{ "status": "ok", "database": "connected", "timestamp": "ISOString" }`
- `503 Service Unavailable`: `{ "status": "error", "database": "disconnected", "timestamp": "ISOString" }`

---

## Notas

- `docker compose down -v` elimina el volumen persistente de PostgreSQL y reinicia los datos locales de desarrollo.
- Los archivos `.env` reales contienen credenciales y secretos; nunca deben versionarse en el repositorio Git (solo los `.env.example`).
- Las migraciones TypeORM son la única vía autorizada de creación y evolución del esquema de la base de datos; está expresamente prohibido el uso de `synchronize: true` en TypeORM.
