# NexoIT

NexoIT es una plataforma SaaS multi-tenant para proveedores de servicios gestionados (MSP). Permite administrar de forma centralizada y segura el inventario IT, los tickets de soporte, los usuarios y el mantenimiento de múltiples empresas clientes, manteniendo el aislamiento estricto entre organizaciones.

## Stack

- **Backend:** NestJS 12 (ESM) con TypeScript estricto.
- **Persistencia:** PostgreSQL 17 mediante TypeORM 0.3 y el driver `pg`.
- **Base de datos local:** Docker Compose con un único servicio PostgreSQL y volumen persistente.
- **Calidad y pruebas (Backend):** ESLint, Prettier y Vitest + Supertest.
- **Documentación de API:** Swagger en `/api/docs` con esquemas `bearerAuth` y `cookieAuth`.
- **Frontend:** React 19, Vite y TypeScript estricto (`strict: true`, `noUncheckedIndexedAccess: true`).
- **UI y estilos (Frontend):** Tailwind CSS v4 y `shadcn/ui`.
- **Estado y comunicación HTTP (Frontend):** Axios, TanStack Query y Zustand.
- **Pruebas (Frontend):** Vitest y Testing Library.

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

## Crear el primer administrador de plataforma (bootstrap) — SPEC 22

En una instalación nueva no existe ningún usuario con rol `PLATFORM_ADMIN`, por lo que no se pueden dar de alta las organizaciones `MSP` desde la aplicación. El comando `npm run admin:create` (`backend/`) permite crear ese primer administrador de forma interactiva en el servidor, sin exponer ninguna URL ni credenciales en variables de entorno.

Pide correo electrónico, nombre completo, contraseña y confirmación. La contraseña y su confirmación se escriben ocultas, no se reciben por argumentos ni variables de entorno y no aparecen en la salida ni en los logs. Ante un dato inválido muestra el motivo y vuelve a preguntar; la contraseña se valida con `PasswordPolicyService` y se guarda con bcrypt de costo 12.

Requisitos previos:
- PostgreSQL levantado y migraciones aplicadas (`npm run migration:run`).
- `backend/.env` con `DATABASE_URL` apuntando a la base correcta y `JWT_ACCESS_SECRET` válido (32 bytes o más, exigido por `AuthModule` aunque el comando no emita tokens). No se necesita `CORS_ORIGIN`.
- Terminal interactiva (TTY): no funciona redirigido por pipe.
- Ejecutar después de compilar el backend, ya que corre `dist/cli/create-platform-admin.js` y no levanta el servidor HTTP.

Pasos:

```bash
cd backend
npm run build
npm run admin:create
```

| Situación | Mensaje | Resultado |
| --- | --- | --- |
| Creación correcta | `Administrador de plataforma creado.` | Código `0` |
| Sin terminal interactiva | `Este comando requiere una terminal interactiva.` | Código `1` |
| Ya hay un administrador activo | `Ya existe un administrador de plataforma activo. No se creó ninguno.` | Código `1`, antes de pedir datos |
| Correo ya registrado | `El correo electrónico ya se encuentra registrado` | Código `1`, sin modificar ese usuario |
| Correo mal formado | `El correo electrónico debe ser válido` | Vuelve a preguntar |
| Nombre inválido | `El nombre completo debe tener entre 2 y 120 caracteres, sin caracteres de control.` | Vuelve a preguntar |
| Contraseña fuera de la política | Todos los motivos de `PasswordPolicyService`, uno por línea | Vuelve a preguntar |
| Confirmación distinta | `Las contraseñas no coinciden.` | Vuelve a preguntar la contraseña |
| `Ctrl+C` | Sin mensaje de éxito | No crea nada y restaura la terminal |

Notas:
- El correo se normaliza con `trim()` y minúsculas; el nombre completo se normaliza con `trim()`.
- El usuario se crea con `platformRole = PLATFORM_ADMIN`, `isActive = true`, `sessionVersion = 0` y sin `Membership`.
- Cada creación registra `platform_admin.created` en `AuditLog` (`entityType: 'User'`, `actorUserId: null`, `organizationId: null`, `metadata: { source: 'cli' }`), sin contraseña ni hash.
- Aborta solo si ya existe un `PLATFORM_ADMIN` activo: si el único administrador fue desactivado o dado de baja, permite crear otro siempre que se use un correo aún no registrado (nunca promueve una cuenta existente).
- La creación corre en una transacción con advisory locks (`platform-admin-bootstrap` y `email:<email>`), por lo que dos ejecuciones simultáneas producen un solo administrador. Tras crear o abortar, el proceso libera la conexión a la base y termina solo.
- Antes de ejecutar, revisá `DATABASE_URL` en `backend/.env` para verificar a qué base apunta.
- No se agregan dependencias ni migraciones; la gestión de más administradores, la recuperación de contraseña, el seed de desarrollo y la ejecución no interactiva quedan fuera de esta spec.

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
  - Precondiciones: para una `MSP`, cero `CLIENT` no eliminadas (`409 No se puede eliminar la organización porque tiene empresas cliente asociadas`); para `MSP` o `CLIENT`, cero memberships activas (`409 No se puede eliminar la organización porque tiene memberships activas`), cero activos de inventario no eliminados (`409 No se puede eliminar la organización porque tiene activos de inventario no eliminados`), cero tickets no eliminados (`409 No se puede eliminar la organización porque tiene tickets asociados no eliminados`) y cero tareas de mantenimiento no eliminadas (`409 No se puede eliminar la organización porque tiene tareas de mantenimiento asociadas no eliminadas`).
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
- **Edición de membership (`PATCH /api/users/:id/membership`):** `no-op` (`200` sin `save` ni auditoría) si no hay cambios; prohíbe auto-modificación y desactivar/degradar al último `MSP_ADMIN` activo (`409`). Al desactivar, revoca selectivamente los `RefreshToken` del usuario objetivo en el ámbito afectado sin incrementar `sessionVersion`; si la desactivación ocurre sobre una organización `CLIENT`, desasigna automáticamente los activos no eliminados del usuario en esa `CLIENT` (`assignedUserId = null` sin alterar `status`) y audita `asset.unassigned`; si la desactivación ocurre sobre una organización `MSP` (independiente de `actorRole`), desasigna automáticamente `assignedToId = null` en tickets no eliminados y no cerrados (`status <> CLOSED`) de esa `MSP` sin alterar `status` (auditando `ticket.unassigned` con `reason: 'membership_deactivated'`) y en tareas de mantenimiento preventivo no eliminadas y no terminales (`status IN ('SCHEDULED', 'IN_PROGRESS')`) sin alterar `status` (auditando `maintenance.unassigned` con `reason: 'membership_deactivated'`).
- **Baja lógica (`DELETE /api/users/:id`):** rechaza con `409` auto-eliminación, último `MSP_ADMIN` activo o existencia de cualquier `Membership` (activa o inactiva) fuera del ámbito del actor. Al confirmar, desactiva memberships en ámbito, desasigna automáticamente los activos no eliminados del usuario en las organizaciones del ámbito (`assignedUserId = null` sin alterar `status`, auditando `asset.unassigned`), desasigna `assignedToId = null` en tickets no eliminados y no cerrados (`status <> CLOSED`) cuando el ámbito alcanza la `MSP` del usuario (auditando `ticket.unassigned` con `reason: 'user_deleted'`, manteniendo intactos `assignedToId` en `CLOSED`, `requesterId`, `createdByUserId` y comentarios históricos) y en tareas de mantenimiento preventivo no eliminadas y no terminales (`status IN ('SCHEDULED', 'IN_PROGRESS')`, auditando `maintenance.unassigned` con `reason: 'user_deleted'` y preservando tareas `COMPLETED`/`CANCELLED` y `createdByUserId`), revoca invitaciones pendientes del email, marca `deletedAt`, incrementa `sessionVersion`, revoca todos los `RefreshToken` del usuario y audita `user.deleted`.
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

## Inventario IT de activos

El módulo `inventory` (`backend/src/modules/inventory/`) gestiona el parque de activos físicos (`Asset`, tabla `assets`) de las empresas `CLIENT` mediante los endpoints bajo `/api/assets`, manteniendo aislamiento multi-tenant, control de ciclo de vida y sincronización transaccional con usuarios y organizaciones.

### Reglas de actor y aislamiento de ámbito

Todos los endpoints bajo `/api/assets` requieren JWT válido (`JwtAuthGuard`, `TenantContextGuard`, `RolesGuard`).

| Actor y contexto | `GET /api/assets` y `GET /api/assets/:id` | `POST /api/assets` y `PATCH /api/assets/:id` | `DELETE /api/assets/:id` |
| --- | --- | --- | --- |
| `PLATFORM_ADMIN` | Prohibido (`403`). | Prohibido (`403`). | Prohibido (`403`). |
| `MSP_ADMIN` *(sesión `MSP`)* | Agregado de todas las `CLIENT` de su MSP (filtrable por `organizationId`), incluidas `CLIENT` `SUSPENDED`. | Permitido sobre `CLIENT` `ACTIVE` de su MSP (`organizationId` obligatorio en `POST`; `409` en `CLIENT` `SUSPENDED`). | Permitido sobre `CLIENT` `ACTIVE` de su MSP (`409` en `CLIENT` `SUSPENDED`). |
| `MSP_TECHNICIAN` *(sesión `MSP`)* | Igual que `MSP_ADMIN` en sesión `MSP`. | Igual que `MSP_ADMIN` en sesión `MSP`. | Prohibido (`403`). |
| `MSP_ADMIN` *(sesión `CLIENT`)* | Acotado a `auth.orgId`. | Acotado a `auth.orgId` (`organizationId` en `POST` opcional e igual a `auth.orgId`). | Permitido en `auth.orgId`. |
| `MSP_TECHNICIAN` *(sesión `CLIENT`)* | Acotado a `auth.orgId`. | Acotado a `auth.orgId`. | Prohibido (`403`). |
| `CLIENT_ADMIN` *(sesión `CLIENT`)* | Acotado a `auth.orgId`. | Acotado a `auth.orgId`. | Permitido en `auth.orgId`. |
| `CLIENT_USER` *(sesión `CLIENT`)* | Lectura de todos los activos de su `CLIENT`. | Prohibido (`403`). | Prohibido (`403`). |

- **Aislamiento cross-tenant:** intentar consultar o mutar una organización o activo perteneciente a otro tenant (o enviar `organizationId !== auth.orgId` en sesión `CLIENT`) responde `404` y registra `auth.cross_tenant_denied` fuera de transacción. Los activos inexistentes o con `deletedAt !== null` responden `404` sin auditoría cross-tenant.
- **Inmutabilidad de `organizationId`:** `PATCH /api/assets/:id` no admite `organizationId` en el body (`400` por `forbidNonWhitelisted`).

### Enums de dominio

- **`AssetCategory` (`asset_category`):** `WORKSTATION`, `LAPTOP`, `SERVER`, `NETWORK`, `PRINTER`, `PERIPHERAL`, `MOBILE`, `OTHER`.
- **`AssetStatus` (`asset_status`):** `ACTIVE` (por defecto al crear), `IN_STOCK`, `IN_MAINTENANCE`, `RETIRED`.

### Reglas de ciclo de vida, validaciones e integración

- **Consistencia `status` ↔ `assignedUserId`:** respaldada en SQL por el `CHECK` `assets_status_assigned_user_check` (`ACTIVE` e `IN_MAINTENANCE` admiten `assignedUserId` nulo o no nulo; `IN_STOCK` y `RETIRED` exigen `assignedUserId IS NULL`).
  - `RETIRED` es terminal: cualquier intento de transición desde `RETIRED` hacia otro estado en `PATCH` responde `409 Un activo en estado RETIRED no puede reactivarse`.
  - Al pasar a `IN_STOCK` o `RETIRED` en `PATCH`: enviar `assignedUserId` no nulo responde `400`; omitirlo o enviar `null` desasigna automáticamente (`assignedUserId = null`) y audita `asset.unassigned` (`reason: 'status_transition'`).
- **Asignación de usuario (`assignedUserId`):** solo admite usuarios activos (`isActive = true`, `deletedAt IS NULL`) con `Membership` activa en la `CLIENT` propietaria del activo; en caso contrario responde `400 El usuario asignado no pertenece a la empresa cliente o no se encuentra activo`.
- **Normalización, `assetTag` y `specifications`:**
  - `assetTag` se normaliza con `trim().toUpperCase()` y es único por `CLIENT` únicamente entre activos no eliminados (`uq_assets_organization_id_asset_tag` con `WHERE deleted_at IS NULL AND asset_tag IS NOT NULL`; colisión `409`). Al eliminar lógicamente un activo, su `assetTag` queda disponible para reutilización.
  - `serialNumber`, `brand`, `model`, `location`, `name` y `notes` se normalizan con `trim()` (cadenas opcionales vacías tras `trim()` pasan a `null`); `serialNumber` es buscable sin restricción de unicidad.
  - `specifications` acepta `null` o un objeto plano (`string | number | boolean | null`) con un máximo de 30 claves y 8192 bytes UTF-8, rechazando arreglos, objetos anidados y claves de prototipo (`__proto__`, `constructor`, `prototype`).
- **Modo `no-op` y auditoría transaccional:** si `PATCH /api/assets/:id` no produce cambios efectivos tras normalizar, responde `200 OK` sin ejecutar `save` ni registrar eventos en `AuditLog`. Las mutaciones efectivas auditan dentro de la transacción `asset.created`, `asset.updated`, `asset.status_changed`, `asset.assigned`, `asset.unassigned` y `asset.deleted`.
- **Desasignación automática desde `UsersService`:** al ejecutar `DELETE /api/users/:id` (`reason: 'user_deleted'`) o desactivar una `Membership` en una `CLIENT` mediante `PATCH /api/users/:id/membership` (`reason: 'membership_deactivated'`), todos los activos no eliminados asignados al usuario en las organizaciones afectadas pasan a `assignedUserId = null` **sin alterar su `status`** y registran `asset.unassigned` en la misma transacción, serializados mediante `acquireAdvisoryLocks`.
- **Restricción de baja en `OrganizationsService`:** `DELETE /api/organizations/:id` verifica en la misma transacción que las organizaciones objetivo (`CLIENT` o `MSP`) no posean activos no eliminados (`deletedAt IS NULL`); de lo contrario rechaza con `409 No se puede eliminar la organización porque tiene activos de inventario no eliminados`.

### Endpoints de inventario (`/api/assets`)

| Método y ruta | Propósito | Códigos de respuesta |
| --- | --- | --- |
| `POST /api/assets` | Crea un activo físico asociado a una `CLIENT` activa (`organizationId` obligatorio en sesión `MSP`). | `201`, `400`, `401`, `403`, `404`, `409`, `429`, `503` |
| `GET /api/assets` | Lista activos paginados (orden `createdAt DESC, id ASC`) con filtros `organizationId`, `category`, `status`, `assignedUserId`, `unassigned` (`true`/`false`, mutuamente excluyente con `assignedUserId`), `search`, `page` y `limit`. | `200`, `400`, `401`, `403`, `404`, `429`, `503` |
| `GET /api/assets/:id` | Obtiene el detalle de un activo no eliminado dentro del ámbito (incluye `organization` y `assignedUser` resumidos; nunca expone `deletedAt`). | `200`, `400`, `401`, `403`, `404`, `429`, `503` |
| `PATCH /api/assets/:id` | Actualiza datos, estado o asignación (`no-op` si no hay cambios; auto-desasigna al pasar a `IN_STOCK` o `RETIRED`). | `200`, `400`, `401`, `403`, `404`, `409`, `429`, `503` |
| `DELETE /api/assets/:id` | Baja lógica (`MSP_ADMIN` y `CLIENT_ADMIN`): limpia `assignedUserId = null` sin cambiar `status`, fija `deletedAt` y audita `asset.deleted`. | `204`, `400`, `401`, `403`, `404`, `409`, `429`, `503` |

---

## Tickets de soporte

El módulo `tickets` (`backend/src/modules/tickets/`) gestiona el ciclo de vida completo de los tickets de soporte (`Ticket`, tabla `tickets`) y sus comentarios `append-only` (`TicketComment`, tabla `ticket_comments`), manteniendo aislamiento multi-tenant estricto, numeración secuencial por MSP y trazabilidad histórica ante bajas lógicas de usuarios o activos.

### Reglas de actor y aislamiento de ámbito

Todos los endpoints bajo `/api/tickets` requieren JWT válido (`JwtAuthGuard`, `TenantContextGuard`, `RolesGuard`).

| Actor y contexto | `GET /api/tickets`, `GET /api/tickets/:id` y `GET /api/tickets/:id/comments` | `POST /api/tickets` y `POST /api/tickets/:id/comments` | `PATCH /api/tickets/:id` | `DELETE /api/tickets/:id` |
| --- | --- | --- | --- | --- |
| `PLATFORM_ADMIN` | Prohibido (`403`). | Prohibido (`403`). | Prohibido (`403`). | Prohibido (`403`). |
| `MSP_ADMIN` *(sesión `MSP`)* | Agregado de todas las `CLIENT` de su MSP (filtrable por `organizationId`), incluidas `CLIENT` `SUSPENDED`. Incluye notas internas (`isInternal = true`). | Sobre `CLIENT` `ACTIVE` de su MSP (`organizationId` obligatorio en `POST /api/tickets`; `409` si la `CLIENT` está `SUSPENDED`). Puede crear notas internas. | Sobre `CLIENT` `ACTIVE` de su MSP (`409` en `SUSPENDED` o `CLOSED`). Puede editar campos generales, asignar técnico/activo y transicionar estado. | Permitido sobre `CLIENT` `ACTIVE` de su MSP en cualquier estado (incluido `CLOSED`). |
| `MSP_TECHNICIAN` *(sesión `MSP`)* | Igual que `MSP_ADMIN` en sesión `MSP`. | Igual que `MSP_ADMIN` en sesión `MSP`. | Igual que `MSP_ADMIN` en sesión `MSP`. | Prohibido (`403`). |
| `MSP_ADMIN` *(sesión `CLIENT`)* | Acotado a `auth.orgId`. Incluye notas internas. | Acotado a `auth.orgId` (`organizationId` opcional en `POST /api/tickets`). Puede crear notas internas. | Acotado a `auth.orgId`. | Permitido en `auth.orgId`. |
| `MSP_TECHNICIAN` *(sesión `CLIENT`)* | Acotado a `auth.orgId`. Incluye notas internas. | Acotado a `auth.orgId`. Puede crear notas internas. | Acotado a `auth.orgId`. | Prohibido (`403`). |
| `CLIENT_ADMIN` *(sesión `CLIENT`)* | Todos los tickets de su `CLIENT`. Excluye notas internas (`isInternal = false`). | Sobre su `CLIENT` (`requesterId` se fija en `auth.userId`; enviar `requesterId`/`assignedToId` en `POST` o `isInternal: true` en comentarios responde `403`). | Solo `{ status: 'CLOSED' \| 'OPEN' }` desde `RESOLVED` (`403` si envía otros campos/estados; `409` si no está en `RESOLVED`). | Prohibido (`403`). |
| `CLIENT_USER` *(sesión `CLIENT`)* | Únicamente tickets de su `CLIENT` donde `requesterId === auth.userId` (`403` sobre tickets ajenos o sin solicitante de su `CLIENT`). Excluye notas internas. | Crea tickets en su `CLIENT` (fija `requesterId = auth.userId`; enviar `requesterId`/`assignedToId` responde `403`). Comenta solo en tickets propios (`requesterId === auth.userId`, `403` en ajenos; `isInternal: true` responde `403`). | Solo `{ status: 'CLOSED' \| 'OPEN' }` desde `RESOLVED` sobre tickets propios (`403` en ajenos u otros campos/estados; `409` si no está en `RESOLVED`). | Prohibido (`403`). |

- **Aislamiento cross-tenant vs denegación intra-tenant:** intentar consultar o mutar una `Organization` o `Ticket` de otro tenant (o enviar `organizationId !== auth.orgId` en sesión `CLIENT`) responde `404` y audita `auth.cross_tenant_denied` fuera de transacción. Los tickets inexistentes o con `deletedAt !== null` responden `404` sin auditoría cross-tenant. Las denegaciones por rol o propiedad dentro del mismo tenant (ej. `CLIENT_USER` consultando otro ticket de su `CLIENT` o `CLIENT_*` creando una nota interna) responden `403 Forbidden`.

### Enums de dominio

- **`TicketStatus` (`ticket_status`):** `OPEN` (por defecto al crear), `IN_PROGRESS`, `WAITING_CLIENT`, `RESOLVED`, `CLOSED`.
- **`TicketPriority` (`ticket_priority`):** `LOW`, `MEDIUM` (por defecto al crear), `HIGH`, `URGENT`.
- **`TicketCategory` (`ticket_category`):** `HARDWARE`, `SOFTWARE`, `NETWORK`, `ACCESS`, `OTHER`.

### Numeración, ciclo de vida, comentarios e integración

- **Numeración secuencial por MSP:** bajo advisory lock `org:${mspId}`, cada ticket recibe `ticketNumber` incremental desde `1` y `code` con formato `TKT-XXXX` (ej. `TKT-0001`), respaldados por los índices únicos `uq_tickets_msp_id_ticket_number` y `uq_tickets_msp_id_code`. La numeración es independiente por MSP y nunca se reutiliza tras una baja lógica (`DELETE /api/tickets/:id`).
- **Orden y visibilidad de relaciones históricas:** `GET /api/tickets` ordena de forma determinística por `createdAt DESC, id DESC`. `TicketResponse` omite `mspId` y `deletedAt`, y `TicketUserSummary` expone exclusivamente `{ id, fullName }` (sin `email`) en `createdBy`, `requester`, `assignedTo` y `TicketComment.author`. Todas las relaciones históricas (`createdBy`, `requester`, `assignedTo`, `asset`, `organization`, `author`) se cargan con `withDeleted: true` manteniendo `ticket.deletedAt IS NULL`, preservando la trazabilidad si un usuario o activo es eliminado posteriormente.
- **Solicitante (`requesterId`), técnico (`assignedToId`) y activo (`assetId`):**
  - `createdByUserId` se fija siempre a `auth.userId`. `requesterId` solo puede definirse en `POST /api/tickets` (es inmutable en `PATCH`, donde su envío se rechaza con `400`): en sesión `CLIENT_*` se fija a `auth.userId` (`403` si se envía en el body); en sesión `MSP_*` es opcional/anulable y valida `Membership` activa con rol `CLIENT_ADMIN` o `CLIENT_USER` en la `CLIENT` destino (`400` en caso contrario).
  - `assignedToId` solo puede ser establecido por `MSP_*` (`403` si lo envía `CLIENT_*`) y valida usuario activo con `Membership` activa `MSP_ADMIN` o `MSP_TECHNICIAN` en la `MSP` dueña (`400` en caso contrario).
  - `assetId` es opcional (0 o 1 activo por ticket) y valida que el `Asset` exista, tenga `deletedAt IS NULL` y pertenezca a la misma `CLIENT` (`400` en caso contrario). `DELETE /api/assets/:id` sigue permitido conservando el vínculo histórico en el ticket.
- **Ciclo de vida y estado terminal `CLOSED`:** respaldado en SQL por `tickets_closed_at_status_check` y `tickets_msp_org_distinct_check`. Al pasar a `RESOLVED` fija `resolvedAt = now` y `closedAt = null`; al volver desde `RESOLVED` a `OPEN`/`IN_PROGRESS`/`WAITING_CLIENT` limpia ambos timestamps; al pasar a `CLOSED` fija `closedAt = now`. `CLOSED` es estrictamente terminal para todos los roles (incluido `MSP_ADMIN`): cualquier `PATCH /api/tickets/:id` o `POST /api/tickets/:id/comments` responde `409 Conflict`. Si `PATCH` no produce cambios tras normalizar, responde `200 OK` en modo `no-op` sin auditar.
- **Comentarios `append-only` (`TicketComment`):** ordenados cronológicamente por `createdAt ASC, id ASC`. Comentar nunca modifica el estado del ticket. Las notas internas (`isInternal: true`) solo pueden ser creadas y leídas por `MSP_ADMIN` y `MSP_TECHNICIAN`.
- **Auditoría e integración transaccional:**
  - Las mutaciones registran en la misma transacción `ticket.created`, `ticket.updated`, `ticket.status_changed`, `ticket.assigned`, `ticket.unassigned`, `ticket.comment_added` y `ticket.deleted`.
  - **Desasignación automática desde `UsersService`:** en `DELETE /api/users/:id` (`reason: 'user_deleted'`, cuando el ámbito incluye la `MSP`) y en `PATCH /api/users/:id/membership` al desactivar una `Membership` en una `MSP` (`reason: 'membership_deactivated'`), se limpia `assignedToId = null` en tickets con `deletedAt IS NULL` y `status <> CLOSED` sin modificar su estado, conservando intactos `assignedToId` en `CLOSED`, `requesterId`, `createdByUserId` y `TicketComment.authorUserId`.
  - **Restricción de baja en `OrganizationsService`:** `DELETE /api/organizations/:id` verifica en la misma transacción que las organizaciones objetivo no posean tickets con `deletedAt IS NULL` (`409 No se puede eliminar la organización porque tiene tickets asociados no eliminados`).

### Endpoints de tickets (`/api/tickets`)

| Método y ruta | Propósito | Códigos de respuesta |
| --- | --- | --- |
| `POST /api/tickets` | Crea un ticket en estado `OPEN` con numeración secuencial `TKT-XXXX` por MSP (`organizationId` obligatorio en sesión `MSP`). | `201`, `400`, `401`, `403`, `404`, `409`, `429`, `503` |
| `GET /api/tickets` | Lista tickets paginados (orden `createdAt DESC, id DESC`) con filtros `organizationId`, `status`, `priority`, `category`, `assignedToId`, `unassigned` (mutuamente excluyente con `assignedToId`), `requesterId`, `assetId`, `search`, `page` y `limit`. | `200`, `400`, `401`, `403`, `404`, `429`, `503` |
| `GET /api/tickets/:id` | Obtiene el detalle de un ticket no eliminado dentro del ámbito (conserva resúmenes históricos y omite `mspId` y `deletedAt`). | `200`, `400`, `401`, `403`, `404`, `429`, `503` |
| `PATCH /api/tickets/:id` | Actualiza datos, asignación, activo o estado (`no-op` si no hay cambios; `CLOSED` terminal `409`; clientes acotados a `RESOLVED -> CLOSED \| OPEN`). | `200`, `400`, `401`, `403`, `404`, `409`, `429`, `503` |
| `DELETE /api/tickets/:id` | Baja lógica (exclusivamente `MSP_ADMIN`) permitida en cualquier estado, preservando comentarios y numeración. | `204`, `400`, `401`, `403`, `404`, `409`, `429`, `503` |
| `GET /api/tickets/:id/comments` | Lista comentarios cronológicos (`createdAt ASC, id ASC`); filtra `isInternal = false` para roles `CLIENT_*`. | `200`, `400`, `401`, `403`, `404`, `429`, `503` |
| `POST /api/tickets/:id/comments` | Agrega un comentario `append-only` (`409` en ticket `CLOSED` o `CLIENT` `SUSPENDED`; `isInternal: true` exclusivo de `MSP_*`). | `201`, `400`, `401`, `403`, `404`, `409`, `429`, `503` |

---

## Mantenimiento preventivo

El módulo `maintenance` (`backend/src/modules/maintenance/`) gestiona las tareas de mantenimiento preventivo por empresa cliente (`MaintenanceTask`, tabla `maintenance_tasks`) bajo `/api/maintenance`, con numeración secuencial independiente por MSP, recurrencia automática en UTC, detección de vencimiento sin cron jobs y aislamiento multi-tenant estricto.

### Reglas de actor y aislamiento de ámbito

Todos los endpoints bajo `/api/maintenance` requieren JWT válido (`JwtAuthGuard`, `TenantContextGuard`, `RolesGuard`).

| Actor y contexto | `GET /api/maintenance` y `GET /api/maintenance/:id` | `POST /api/maintenance` y `PATCH /api/maintenance/:id` | `DELETE /api/maintenance/:id` |
| --- | --- | --- | --- |
| `PLATFORM_ADMIN` | Prohibido (`403`). | Prohibido (`403`). | Prohibido (`403`). |
| `MSP_ADMIN` *(sesión `MSP`)* | Agregado de todas las `CLIENT` de su MSP (filtrable por `organizationId`), incluidas `CLIENT` `SUSPENDED`. | Sobre `CLIENT` `ACTIVE` de su MSP (`organizationId` obligatorio en `POST`; `409` en `CLIENT` `SUSPENDED`). | Permitido sobre `CLIENT` `ACTIVE` de su MSP en cualquier estado (incluidos `COMPLETED` y `CANCELLED`). |
| `MSP_TECHNICIAN` *(sesión `MSP`)* | Igual que `MSP_ADMIN` en sesión `MSP`. | Igual que `MSP_ADMIN` en sesión `MSP`. | Prohibido (`403`). |
| `MSP_ADMIN` *(sesión `CLIENT`)* | Acotado a `auth.orgId`. | Acotado a `auth.orgId` (`organizationId` opcional en `POST`; usa `auth.orgId` por defecto). | Permitido en `auth.orgId` en cualquier estado. |
| `MSP_TECHNICIAN` *(sesión `CLIENT`)* | Acotado a `auth.orgId`. | Acotado a `auth.orgId` (`organizationId` opcional en `POST`; usa `auth.orgId` por defecto). | Prohibido (`403`). |
| `CLIENT_ADMIN` *(sesión `CLIENT`)* | Solo lectura de las tareas de su `CLIENT`. | Prohibido (`403`). | Prohibido (`403`). |
| `CLIENT_USER` *(sesión `CLIENT`)* | Solo lectura de las tareas de su `CLIENT`. | Prohibido (`403`). | Prohibido (`403`). |

- **Aislamiento cross-tenant vs denegación intra-tenant:** intentar consultar o mutar una `Organization` o `MaintenanceTask` de otro tenant (o enviar `organizationId !== auth.orgId` en sesión `CLIENT`) responde `404` y registra `auth.cross_tenant_denied` fuera de transacción. Las tareas inexistentes o con `deletedAt !== null` responden `404` sin auditoría cross-tenant. Las denegaciones por rol dentro del mismo tenant (como `CLIENT_*` intentando mutar o `MSP_TECHNICIAN` intentando `DELETE`) responden `403 Forbidden`.

### Enums de dominio

- **`MaintenanceStatus` (`maintenance_status`):** `SCHEDULED` (por defecto al crear), `IN_PROGRESS`, `COMPLETED`, `CANCELLED`.
- **`MaintenancePriority` (`maintenance_priority`):** `LOW`, `MEDIUM` (por defecto al crear), `HIGH`, `URGENT`.
- **`MaintenanceFrequency` (`maintenance_frequency`):** `NONE` (por defecto al crear), `WEEKLY`, `MONTHLY`, `QUARTERLY`, `YEARLY`.

### Numeración, ciclo de vida, recurrencia en UTC, vencimiento e integración

- **Numeración secuencial `MNT-XXXX` por MSP:** bajo advisory lock `org:${mspId}`, cada tarea recibe `taskNumber` incremental desde `1` y `code` con formato `MNT-XXXX` (ej. `MNT-0001`), respaldados por los índices únicos `uq_maintenance_tasks_msp_id_task_number` y `uq_maintenance_tasks_msp_id_code`. La numeración es independiente por MSP y nunca se reutiliza tras una baja lógica (`DELETE /api/maintenance/:id`).
- **Orden y visibilidad de relaciones históricas:** `GET /api/maintenance` ordena de forma determinística por `scheduledAt ASC, id ASC`. `MaintenanceTaskResponse` omite `mspId` y `deletedAt`, y `MaintenanceUserSummary` expone exclusivamente `{ id, fullName }` (sin `email`) en `createdBy` y `assignedTo`. Todas las relaciones históricas (`createdBy`, `assignedTo`, `asset`, `organization`) se cargan con `withDeleted: true` manteniendo `task.deletedAt IS NULL`.
- **Validación de técnico (`assignedToId`), activo (`assetId`) y DTOs:**
  - `assignedToId` es opcional/anulable y valida un `User` activo (`deletedAt IS NULL`, `isActive = true`) con `Membership` activa `MSP_ADMIN` o `MSP_TECHNICIAN` en la `MSP` dueña (`400` en caso contrario).
  - `assetId` es opcional/anulable y valida un `Asset` con `deletedAt IS NULL` perteneciente a la misma `CLIENT` (`400` en caso contrario). `DELETE /api/assets/:id` sigue permitido conservando el vínculo histórico en la tarea.
  - En `POST` y `PATCH`, enviar `null` explícito en campos no anulables responde `400`; `PATCH` exige al menos un campo editable y rechaza campos inmutables (`organizationId`, `mspId`, `taskNumber`, `code`, `previousTaskId`) con `400`.
- **Ciclo de vida, edición de `scheduledAt` y notas separadas:**
  - `COMPLETED` y `CANCELLED` son estrictamente terminales: cualquier `PATCH /api/maintenance/:id` posterior responde `409 Conflict`.
  - Transiciones permitidas desde estados no terminales: `SCHEDULED` y `IN_PROGRESS` pueden transicionar entre sí (al volver `IN_PROGRESS -> SCHEDULED` se limpia `startedAt = null`) o pasar a `COMPLETED` (fija `completedAt = now`) / `CANCELLED` (fija `cancelledAt = now`).
  - `scheduledAt` acepta fechas ISO 8601 válidas pasadas o futuras con zona horaria/offset (normalizadas a UTC) y en `PATCH` solo puede modificarse cuando el estado resultante es `SCHEDULED` (`409` en `IN_PROGRESS`, `COMPLETED` o `CANCELLED`).
  - `completionNotes` solo se acepta no nulo cuando el estado resultante es `COMPLETED`, y `cancellationReason` solo cuando es `CANCELLED` (`400` en cualquier otro estado), respaldados por `CHECK` constraints en SQL. Si `PATCH` no produce cambios efectivos tras normalizar y comparar instantes UTC, responde `200 OK` en modo `no-op` sin `save`, sin recurrencia ni auditoría.
- **Recurrencia automática en UTC (`COMPLETED`):** al transicionar por primera vez a `COMPLETED` una tarea con `frequency !== NONE`, se crea en la misma transacción una única instancia sucesora en estado `SCHEDULED` (`uq_maintenance_tasks_previous_task_id` impide duplicados), con `previousTaskId = task.id`, nuevo `taskNumber`/`code` bajo lock `org:${mspId}` y `scheduledAt` desplazado en UTC (`WEEKLY`: +7 días, `MONTHLY`: +1 mes, `QUARTERLY`: +3 meses, `YEARLY`: +1 año) aplicando clamping al último día del mes destino si el día origen no existe. Hereda `assetId` y `assignedToId` solo si el activo y el técnico siguen vigentes (de lo contrario limpia a `null`), audita `maintenance.recurred` y `PATCH` devuelve siempre la tarea completada.
- **Detección de vencimiento (`isOverdue` y `?overdue=true|false`):** sin estado persistido ni cron jobs, se captura un único `now` UTC por request y se evalúa `status IN ('SCHEDULED', 'IN_PROGRESS') AND scheduledAt < now`, garantizando coherencia exacta entre el filtro `?overdue` y el campo `isOverdue`. Tanto `overdue` como `unassigned` aplican transformación booleana estricta (`400` ante valores no booleanos) y `unassigned` es mutuamente excluyente con `assignedToId` (`400`).
- **Auditoría e integración transaccional:**
  - Las mutaciones registran en la misma transacción `maintenance.created`, `maintenance.updated`, `maintenance.status_changed`, `maintenance.completed`, `maintenance.recurred`, `maintenance.assigned`, `maintenance.unassigned` y `maintenance.deleted`.
  - **Desasignación automática desde `UsersService`:** en `DELETE /api/users/:id` (`reason: 'user_deleted'`) y en `PATCH /api/users/:id/membership` al desactivar una `Membership` en una `MSP` (`reason: 'membership_deactivated'`), independientemente de `actorRole`, se actualiza `assignedToId = null` en tareas no eliminadas con `status IN ('SCHEDULED', 'IN_PROGRESS')` sin alterar `status`, auditando `maintenance.unassigned` por cada tarea y preservando intactas las tareas `COMPLETED`/`CANCELLED` y `createdByUserId`.
  - **Restricción de baja en `OrganizationsService`:** `DELETE /api/organizations/:id` verifica en la misma transacción que las organizaciones objetivo no posean tareas de mantenimiento con `deletedAt IS NULL` (`409 No se puede eliminar la organización porque tiene tareas de mantenimiento asociadas no eliminadas`).

### Endpoints de mantenimiento preventivo (`/api/maintenance`)

| Método y ruta | Propósito | Códigos de respuesta |
| --- | --- | --- |
| `POST /api/maintenance` | Crea una tarea preventiva en estado `SCHEDULED` con numeración secuencial `MNT-XXXX` por MSP (`organizationId` obligatorio en sesión `MSP`). | `201`, `400`, `401`, `403`, `404`, `409`, `429`, `503` |
| `GET /api/maintenance` | Lista tareas paginadas (orden `scheduledAt ASC, id ASC`) con filtros `organizationId`, `status`, `priority`, `frequency`, `assignedToId`, `unassigned` (mutuamente excluyente con `assignedToId`), `assetId`, `overdue`, `search`, `page` y `limit`. | `200`, `400`, `401`, `403`, `404`, `429`, `503` |
| `GET /api/maintenance/:id` | Obtiene el detalle de una tarea no eliminada dentro del ámbito (conserva resúmenes históricos y omite `mspId` y `deletedAt`). | `200`, `400`, `401`, `403`, `404`, `429`, `503` |
| `PATCH /api/maintenance/:id` | Actualiza datos, asignación, activo, notas o estado (`no-op` si no hay cambios; `scheduledAt` solo en `SCHEDULED`; `COMPLETED`/`CANCELLED` terminales `409`; genera recurrencia al completar). | `200`, `400`, `401`, `403`, `404`, `409`, `429`, `503` |
| `DELETE /api/maintenance/:id` | Baja lógica (exclusivamente `MSP_ADMIN`) permitida en cualquier estado, preservando `previousTaskId` de sucesoras y la numeración. | `204`, `400`, `401`, `403`, `404`, `409`, `429`, `503` |

---

## Dashboard operativo

El módulo `dashboard` (`backend/src/modules/dashboard/`) expone un único endpoint de solo lectura (`GET /api/dashboard`) con agregaciones SQL consistentes sobre organizaciones cliente, activos, tickets y mantenimiento preventivo, sin nuevas tablas ni migraciones SQL y sin cargar colecciones de entidades en memoria.

### Reglas de actor, matriz de permisos y aislamiento de ámbito

`GET /api/dashboard` requiere JWT válido (`JwtAuthGuard`, `TenantContextGuard`, `RolesGuard`).

| Actor y contexto | `GET /api/dashboard` (sin `?organizationId`) | `GET /api/dashboard?organizationId=<uuid>` |
| --- | --- | --- |
| `PLATFORM_ADMIN` | Prohibido (`403`). | Prohibido (`403`). |
| `MSP_ADMIN` *(sesión `MSP`)* | `scope: 'MSP'`, `organizationId: null`. Agrega todas las `CLIENT` no eliminadas de su MSP (incluidas `SUSPENDED`) y devuelve `organizations: { total, active, suspended }`. | Si la `CLIENT` pertenece a su MSP (sea `ACTIVE` o `SUSPENDED`): `scope: 'CLIENT'`, `organizationId`, `organizations: null`. Si es otra MSP o una `MSP`: `404` + `auth.cross_tenant_denied`. Si no existe o está eliminada: `404` sin auditoría. |
| `MSP_TECHNICIAN` *(sesión `MSP`)* | Igual que `MSP_ADMIN` en sesión `MSP`. | Igual que `MSP_ADMIN` en sesión `MSP`. |
| `MSP_ADMIN` *(sesión `CLIENT`)* | `scope: 'CLIENT'`, `organizationId: auth.orgId`, `organizations: null` (el claim `mspId` nunca amplía ámbito). | Solo permite `organizationId === auth.orgId`; cualquier otro UUID (incluido `mspId`) responde `404` + `auth.cross_tenant_denied`. |
| `MSP_TECHNICIAN` *(sesión `CLIENT`)* | Igual que `MSP_ADMIN` en sesión `CLIENT`. | Igual que `MSP_ADMIN` en sesión `CLIENT`. |
| `CLIENT_ADMIN` *(sesión `CLIENT`)* | `scope: 'CLIENT'`, `organizationId: auth.orgId`, `organizations: null` con totales de `assets`, `tickets` y `maintenance` de su `CLIENT`. | Solo `organizationId === auth.orgId`; cualquier otro UUID responde `404` + `auth.cross_tenant_denied`. |
| `CLIENT_USER` *(sesión `CLIENT`)* | `scope: 'CLIENT'`, `organizationId: auth.orgId`, `organizations: null`. Ve todos los `assets` y `maintenance` de su `CLIENT`, pero sus KPIs de `tickets` filtran obligatoriamente `requesterId === auth.userId`. | Solo `organizationId === auth.orgId`; cualquier otro UUID responde `404` + `auth.cross_tenant_denied`. |

- **Consistencia de lectura sin bloqueos:** tras las validaciones síncronas iniciales, `DashboardService.getSummary` captura un único instante `now` UTC (`generatedAt`), abre una transacción `REPEATABLE READ` con `SET TRANSACTION READ ONLY` como primera sentencia y ejecuta secuencialmente con `await` la validación opcional de `Organization` (en sesión `MSP` con `?organizationId`) y las consultas agregadas (`COUNT(*)`, `COUNT(*) FILTER (WHERE ...)`), excluyendo siempre registros con `deleted_at IS NOT NULL` y aplicando filtros explícitos de `msp_id` y `organization_id`.
- **Auditoría:** las consultas exitosas no generan registros en `AuditLog`. Únicamente los intentos de consultar un `organizationId` fuera de ámbito registran `auth.cross_tenant_denied` **fuera** de la transacción `READ ONLY`.

### Parámetros, contrato de respuesta e invariantes

- **Query params (`GetDashboardQueryDto`):**
  - `organizationId` *(opcional)*: UUID v4 válido para acotar la vista al cliente indicado dentro del ámbito autorizado. Cualquier parámetro no declarado o UUID inválido responde `400 Bad Request`.
- **Contrato de respuesta (`DashboardResponseDto`):**
  - `scope`: `'MSP' | 'CLIENT'`.
  - `organizationId`: `string | null` (`null` en vista `MSP` agregada; UUID de la `CLIENT` en vista `CLIENT`).
  - `generatedAt`: timestamp ISO 8601 UTC único usado para evaluar ventanas temporales.
  - `organizations`: `{ total, active, suspended } | null` (`null` cuando `scope === 'CLIENT'`).
  - `assets`: `{ total, unassigned, byStatus, byCategory }`, donde `unassigned` contabiliza exclusivamente activos no retirados (`status <> 'RETIRED'`: `ACTIVE`, `IN_STOCK`, `IN_MAINTENANCE`) con `assignedUserId IS NULL`.
  - `tickets`: `{ total, open, unassigned, byStatus, byPriority }`, donde `open`, `unassigned` (sin `assignedToId`) y `byPriority` evalúan exclusivamente los estados operativos abiertos (`OPEN`, `IN_PROGRESS`, `WAITING_CLIENT`).
  - `maintenance`: `{ total, overdue, upcoming7d, unassigned, byStatus, byPriority }`, donde `overdue` evalúa tareas `SCHEDULED` o `IN_PROGRESS` con `scheduledAt < generatedAt`, `upcoming7d` evalúa tareas `SCHEDULED` con `generatedAt <= scheduledAt <= generatedAt + 7 días`, y `unassigned` / `byPriority` aplican sobre tareas no terminales (`SCHEDULED`, `IN_PROGRESS`).
  - Todos los contadores se validan como enteros seguros no negativos (`Number.isSafeInteger(v) && v >= 0`) y nunca se exponen `mspId`, `deletedAt` ni listados de entidades.
- **Invariantes matemáticas del payload:**
  - Si `organizations !== null`: `organizations.total === organizations.active + organizations.suspended`.
  - `assets.total === SUM(assets.byStatus)` y `assets.total === SUM(assets.byCategory)`.
  - `tickets.total === SUM(tickets.byStatus)` y `tickets.open === tickets.byStatus.OPEN + tickets.byStatus.IN_PROGRESS + tickets.byStatus.WAITING_CLIENT === SUM(tickets.byPriority)`.
  - `maintenance.total === SUM(maintenance.byStatus)` y `maintenance.byStatus.SCHEDULED + maintenance.byStatus.IN_PROGRESS === SUM(maintenance.byPriority)`.

### Endpoint del dashboard (`/api/dashboard`)

| Método y ruta | Propósito | Códigos de respuesta |
| --- | --- | --- |
| `GET /api/dashboard` | Obtiene el resumen operativo consolidado del ámbito activo (agregado MSP o acotado a una `CLIENT` mediante `?organizationId`). | `200`, `400`, `401`, `403`, `404`, `429`, `503` |

---

## Auditoría y política de retención

El módulo `audit` (`backend/src/modules/audit/`) mantiene el registro transaccional append-only en `AuditLog` (`audit_logs`) mediante `AuditService.record(...)` y expone consulta HTTP de solo lectura bajo `/api/audit-logs`, respetando aislamiento multi-tenant estricto, preservación de actores/organizaciones históricos y sanitización defensiva por rol.

### Reglas de actor, matriz de permisos y aislamiento de ámbito

Todos los endpoints bajo `/api/audit-logs` requieren JWT válido (`JwtAuthGuard`, `TenantContextGuard`, `RolesGuard`) con `@Roles(Role.MSP_ADMIN, Role.CLIENT_ADMIN)`.

| Rol | Sesión | `GET /api/audit-logs` y `GET /api/audit-logs/:id` | Visibilidad `ipAddress` / `userAgent` | `metadata.email` *(ej. `user.deleted`)* | `ticket.comment_added` (`isInternal: true`) |
| --- | --- | --- | --- | --- | --- |
| `PLATFORM_ADMIN` | Plataforma (`orgId = null`) | Prohibido (`403 Forbidden`). | N/A | N/A | N/A |
| `MSP_ADMIN` | `MSP` (`orgId === mspId`) | Listado agregado de su `MSP` y todas sus `CLIENT` (`ACTIVE`, `SUSPENDED` y con `deleted_at IS NOT NULL`), filtrable por `?organizationId`. `:id` dentro de ese ámbito responde `200 OK`. | Visible (`string \| null`). | Enmascarado (`j***@dominio.com` o `'[REDACTED]'`). | Visible. |
| `MSP_ADMIN` | `CLIENT` (`orgId !== mspId`) | Acotado estrictamente a `auth.orgId` (el claim `mspId` nunca amplía ámbito; `?organizationId` distinto responde `404` + `auth.cross_tenant_denied`). | Visible (`string \| null`). | Enmascarado (`j***@dominio.com` o `'[REDACTED]'`). | Visible. |
| `MSP_TECHNICIAN` | `MSP` o `CLIENT` | Prohibido (`403 Forbidden`). | N/A | N/A | N/A |
| `CLIENT_ADMIN` | `CLIENT` | Acotado estrictamente a `auth.orgId` (`?organizationId` distinto responde `404` + `auth.cross_tenant_denied`). | Oculto (`null` siempre). | Omitido de `metadata`. | Excluido de `items`/`COUNT(*)` y `404` sin `auth.cross_tenant_denied` en `:id`. |
| `CLIENT_USER` | `CLIENT` | Prohibido (`403 Forbidden`). | N/A | N/A | N/A |

- **Exclusión de eventos sin organización (`organization_id IS NULL`):** `GET /api/audit-logs` excluye siempre eventos globales o previos a selección de organización (`auth.login_failed`, `auth.login_succeeded`, `auth.refresh_reused` pendiente, `auth.cross_tenant_denied` global, etc.). Consultar uno existente por `GET /api/audit-logs/:id` responde `404` y registra `auth.cross_tenant_denied` fuera de la transacción.
- **Preservación histórica (`withDeleted`) y `actorUserId` pasivo:** `actor` (`{ id, fullName, isDeleted }`) y `organization` (`{ id, name, slug, type, status, isDeleted }`) se cargan mediante `LEFT JOIN` con `withDeleted: true`, conservando la trazabilidad ante bajas lógicas (`ON DELETE RESTRICT`). El filtro `actorUserId` filtra pasivamente dentro del ámbito sin validar previamente existencia en `users`/`memberships` (evitando oráculos de enumeración de usuarios).
- **Sanitización defensiva en lectura (`sanitizeAuditMetadata`):** sin mutar el objeto recibido ni alterar lo persistido en PostgreSQL, elimina recursivamente claves prohibidas (`password`, `token`, `secret`, `cookie`, `authorization`, `credential`, `apikey`, `bearer`, etc.) y trata `email` de forma case-insensitive en cualquier nivel de anidación (omitido para `CLIENT_ADMIN`, enmascarado con `maskEmail` para `MSP_ADMIN`), preservando `emailHash`, `familyId`, `attemptedOrganizationId`, `fromOrganizationId`, `reason` y `platform`.
- **Consistencia MVCC y no recursión:** `AuditQueryService` ejecuta secuencialmente con `await` dentro de una transacción `REPEATABLE READ` con `SET TRANSACTION READ ONLY` la resolución opcional de `?organizationId`, la consulta paginada (`ORDER BY createdAt DESC, id DESC`) y el `COUNT(*)` validado con `Number.isSafeInteger()`. Las lecturas exitosas (`200`) y los `404` por UUID inexistente no generan nuevos eventos en `audit_logs`; únicamente los intentos cross-tenant verificados auditan `auth.cross_tenant_denied` fuera de la transacción `READ ONLY`.

### Filtros, endpoints e índices SQL (`/api/audit-logs`)

- **Query params de `GET /api/audit-logs` (`ListAuditLogsQueryDto`):**
  - `organizationId` *(UUID v4 opcional)*, `actorUserId` *(UUID v4 opcional)*.
  - `action` *(1–100 caracteres tras `trim`, patrón `^[a-z0-9._-]+$`)*.
  - `entityType` *(1–64 caracteres tras `trim`, patrón `^[A-Za-z0-9_.-]+$`)*.
  - `entityId` *(1–128 caracteres tras `trim`, sin caracteres de control; admite IDs UUID o textuales)*.
  - `from` y `to` *(opcionales, formato ISO 8601 completo con hora y zona horaria explícita `Z` o `±HH:MM`, límites inclusivos; exige `from <= to` y ventana máxima de `90 días` cuando ambos están presentes)*.
  - `page` *(entero `>= 1`, por defecto `1`)* y `limit` *(entero entre `1` y `100`, por defecto `20`)*, validando además `Number.isSafeInteger((page - 1) * limit)`. Parámetros desconocidos o cadenas vacías/espacios responden `400 Bad Request`.

| Método y ruta | Propósito | Códigos de respuesta |
| --- | --- | --- |
| `GET /api/audit-logs` | Lista registros de auditoría del ámbito autorizado ordenados por `createdAt DESC, id DESC`, con filtros, paginación y sanitización por rol. | `200`, `400`, `401`, `403`, `404`, `429`, `503` |
| `GET /api/audit-logs/:id` | Obtiene el detalle de un registro de auditoría por UUID v4 dentro del ámbito autorizado. | `200`, `400`, `401`, `403`, `404`, `429`, `503` |

- **Índices SQL (`AddAuditLogsQueryIndexes`):** la migración `1796125400000-AddAuditLogsQueryIndexes.ts` añade cinco índices compuestos con ordenamiento descendente sobre `audit_logs` y elimina los dos índices iniciales redundantes sin `id DESC`:
  - `idx_audit_logs_org_created_id` (`organization_id`, `created_at DESC`, `id DESC`)
  - `idx_audit_logs_created_id` (`created_at DESC`, `id DESC`)
  - `idx_audit_logs_action_created_id` (`action`, `created_at DESC`, `id DESC`)
  - `idx_audit_logs_entity_created_id` (`entity_type`, `entity_id`, `created_at DESC`, `id DESC`)
  - `idx_audit_logs_actor_created_id` (`actor_user_id`, `created_at DESC`, `id DESC`)

### Política de retención de `AuditLog` (MVP)

- **Conservación en el MVP y retención mínima garantizada:** durante el MVP los registros de `audit_logs` se conservan **indefinidamente** (sin purga automática), fijando **365 días** como retención operativa mínima garantizada (`AUDIT_RETENTION_DAYS = 365`, constante interna y documental en `backend/src/modules/audit/audit.constants.ts`, no expuesta en Swagger/OpenAPI).
- **Inmutabilidad append-only:** la aplicación no ejecuta `UPDATE` ni `DELETE` sobre `AuditLog` (ni por endpoints HTTP ni mediante cron jobs, workers, Redis o colas). Cualquier archivado a almacenamiento frío o purga por lotes posterior a los 365 días queda diferido fuera del MVP mediante procedimiento administrativo controlado.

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
| `npm run admin:create` | Crea el primer `PLATFORM_ADMIN` de forma interactiva sobre la base configurada en `DATABASE_URL` (requiere `npm run build` y terminal interactiva; ver sección de bootstrap). |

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

---

## Frontend — Puesta en marcha

El frontend es un proyecto Node independiente ubicado en `frontend/` (sin npm workspaces).

### Requisitos

- Node.js 22 LTS (ver `.nvmrc`).
- npm.

### Pasos de inicio en desarrollo

1. Asegurar el prerrequisito obligatorio en `backend/.env` para que `CsrfGuard` permita peticiones con `Origin`/`Referer` desde Vite:

   ```env
   CORS_ORIGIN=http://localhost:5173,http://localhost:4173
   ```

2. Crear el archivo de entorno del frontend a partir del ejemplo:

   ```bash
   cp frontend/.env.example frontend/.env
   ```

3. Instalar dependencias desde `frontend/`:

   ```bash
   cd frontend
   npm install
   ```

4. Iniciar el servidor de desarrollo Vite (con el backend corriendo en `http://localhost:3000`):

   ```bash
   npm run dev
   ```

El frontend queda disponible en `http://localhost:5173`. Vite redirige automáticamente las peticiones `/api` hacia `http://localhost:3000` (`changeOrigin: false`).

### Variables de entorno del frontend

Configuradas en `frontend/.env` (valores base en `frontend/.env.example`):

| Variable | Valor por defecto (`frontend/.env.example`) | Propósito |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `/api` | Prefijo base usado por `authClient` y `apiClient` para comunicarse con el backend a través del proxy `/api`. |
| `VITE_OPENAPI_URL` | `http://localhost:3000/api/docs-json` | URL del documento OpenAPI de Swagger consumida por `npm run api:types` para regenerar `src/api/generated/openapi.ts`. |

### Comandos del frontend

Todos los comandos se ejecutan desde `frontend/`:

| Comando | Descripción |
| --- | --- |
| `npm run dev` | Inicia el servidor de desarrollo Vite en `http://localhost:5173`. |
| `npm run build` | Genera el bundle de producción en `frontend/dist/`. |
| `npm run typecheck` | Ejecuta la verificación estricta de tipos de TypeScript (`tsc --noEmit && tsc -p tsconfig.node.json --noEmit`). |
| `npm run lint` | Ejecuta ESLint sobre el proyecto (incluye `@typescript-eslint/no-explicit-any: 'error'`). |
| `npm run format` | Da formato automático al código con Prettier. |
| `npm run format:check` | Verifica el formato de Prettier sin modificar archivos. |
| `npm test` | Ejecuta la suite de pruebas unitarias y de componentes con Vitest (`vitest run`). |
| `npm run test:watch` | Ejecuta Vitest en modo interactivo (`watch`). |
| `npm run api:types` | Regenera `src/api/generated/openapi.ts` desde `VITE_OPENAPI_URL` (requiere backend accesible). |

### Estado del roadmap (Frontend)

- **SPEC 11 (Infraestructura base, capa API y AppShell):** incluye configuración de `frontend/`, Tailwind CSS v4, primitivos `shadcn/ui`, generación de tipos OpenAPI, clientes HTTP (`authClient` y `apiClient`), refresh *single-flight*, aislamiento multi-tenant en TanStack Query, motor RBAC base y `AppShell` navegable con rutas placeholder.
- **SPEC 12 (Autenticación, gestión de sesión y protección de rutas):** incluye bootstrap inicial de sesión, login split-screen con validación `react-hook-form` + `zod` y auto-selección de organización única, selección de organización (`/select-organization`), `OrgSwitcher` en `AppTopbar`, logout idempotente, coordinación multi-pestaña (`Web Locks` + `BroadcastChannel` sin secretos) y guards de rutas con RBAC (`PublicOnlyRoute`, `PendingOrganizationRoute`, `ProtectedRoute`, `RequirePermission`).
- **SPEC 13 (Gestión de organizaciones en el frontend):** incluye la ruta operativa `/organizations` (`OrganizationsPage`), listado paginado (`limit = 20`) con filtros en `URLSearchParams` y búsqueda con debounce, creación/edición (incluso en estado `SUSPENDED`) con autogeneración de `slug` y envío delta en `PATCH`, drawer lateral de detalle, suspensión, reactivación, baja lógica con confirmación por `slug`, manejo de errores (`409`, `404`, `429`), matriz RBAC ampliada con aislamiento de `MSP` propia y sincronización local de `OrgSwitcher` sin rotar `nexo_rt`.
- **SPEC 14 (Gestión de usuarios, membresías e invitaciones en el frontend):** incluye las rutas operativas `/users` (`UsersPage`) e `/invitations` (`InvitationsPage`), selector de organización objetivo reutilizable con paginación server-side (`limit = 20`) y búsqueda por nombre/slug, listado paginado con filtros en `URLSearchParams`, drawer de detalle de usuario, edición de membresía con envío delta, baja con confirmación por email exacto, creación de invitaciones con token mostrado una única vez, revocación, manejo de errores (`400`, `403`, `404`, `409`, `429`, `503`) y matriz RBAC ampliada (`UserAction`/`InvitationAction`).
- **SPEC 15 (Inventario IT en el frontend):** incluye la ruta operativa `/assets` (`AssetsPage`) sobre `/api/assets`, con selector de empresa cliente en MSP, tabla paginada (`limit = 20`), filtros en `URLSearchParams`, drawer de detalle, alta/edición delta con especificaciones técnicas, asignación de responsable y baja lógica.
- **SPEC 16 (Tickets de soporte en el frontend):** incluye la ruta operativa `/tickets` (`TicketsPage`) sobre `/api/tickets` y `/api/tickets/:id/comments`, con vista agregada o filtrada por cliente en MSP, filtros en `URLSearchParams`, drawer con hilo de comentarios y notas internas MSP, alta/edición delta, confirmación/reapertura para clientes en `RESOLVED` y baja lógica para `MSP_ADMIN`.
- **SPEC 17 (Mantenimiento preventivo en el frontend):** incluye la ruta operativa `/maintenance` (`MaintenancePage`) sobre `/api/maintenance`, con vista agregada o filtrada por cliente en MSP (sin `403` para `MSP_TECHNICIAN`), tabla paginada (`limit = 20`) ordenada por `scheduledAt`, indicador `isOverdue`, filtros en `URLSearchParams`, drawer de detalle, acciones rápidas de ciclo de vida con captura de `completionNotes`/`cancellationReason` y aviso de recurrencia automática, alta con `datetime-local` convertido a UTC, edición delta con bloqueo de `scheduledAt` fuera de `SCHEDULED`, y baja lógica exclusiva de `MSP_ADMIN`.
- **SPEC 18 (Dashboard operativo en el frontend):** incluye la ruta operativa `/dashboard` (`DashboardPage`) sobre `GET /api/dashboard`, con vista agregada o filtrada por cliente en MSP sincronizada con `?organizationId=` (sin disparar `GET /api/organizations` para `MSP_TECHNICIAN` y recuperando ante UUID inválido o `404`), 4 KPIs superiores adaptadas al ámbito (`MSP` agregado vs `CLIENT`/filtrado), desgloses con barras proporcionales y enlaces rápidos filtrados según RBAC, aviso contextual en organizaciones `SUSPENDED` y nota aclaratoria en `CLIENT_USER`.
- **SPEC 21 (Aceptación pública de invitaciones en el frontend):** incluye la ruta pública `/invitations/accept` (`InvitationAcceptPage`) sobre `POST /api/invitations/preview` y `POST /api/invitations/accept`, lectura de token por fragmento `#token=` o pegado manual sin persistencia en storage, formularios diferenciados para cuenta nueva (con política de contraseñas compartida en `lib/password-policy.ts`) y cuenta existente, aviso no bloqueante ante sesión abierta con otro email, cierre de sesión previo al login cuando corresponde (`useLogout`), y botón «Copiar enlace» en `InvitationTokenDialog`.
- **Módulos pendientes en el frontend:** aún **no** están implementados los módulos de Auditoría (`/audit-logs`) y Perfil (`/profile`).

---

## Integración Continua (CI) — SPEC 23

El repositorio cuenta con el workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml) en GitHub Actions para validar automáticamente `backend` y `frontend` sobre **Node.js 22** (`.nvmrc`) y **PostgreSQL 17**.

### Triggers, permisos y concurrencia

- **Triggers:** `pull_request` hacia `main`, `push` a `main` y ejecución manual (`workflow_dispatch`), sin filtros de `paths` para garantizar que ambos checks reporten estado siempre.
- **Permisos:** mínimos de solo lectura (`contents: read`).
- **Concurrencia:** agrupa por workflow y PR/ref, cancelando ejecuciones previas en `pull_request` (`cancel-in-progress: true`) sin cancelar las corridas de `push` en `main`.

### Jobs y validaciones bloqueantes

Los jobs `backend` (`Backend`) y `frontend` (`Frontend`) son independientes y se ejecutan en paralelo sobre `ubuntu-latest` con caché de `npm` por subproyecto (`backend/package-lock.json` y `frontend/package-lock.json`):

- **`backend` (`working-directory: backend`):**
  - Levanta el servicio `postgres:17-alpine` con healthcheck `pg_isready` (`POSTGRES_USER=nexoit`, `POSTGRES_DB=nexoit`, puerto `5432`).
  - Ejecuta en orden: `npm ci`, `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm run test`, `npm run db:test:setup` y `npm run test:e2e`.
  - Los steps `db:test:setup` y `test:e2e` reciben variables de prueba no sensibles inline (`DATABASE_URL`, `TEST_DATABASE_URL` apuntando a `nexoit_test`, `JWT_ACCESS_SECRET`, `CORS_ORIGIN` y `THROTTLING_ENABLED=false`) sin depender de `backend/.env` ni de GitHub Secrets.
- **`frontend` (`working-directory: frontend`):**
  - Ejecuta en orden: `npm ci`, `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build` y `npm run test`.

### Convención de fines de línea (`LF`)

- La raíz del repositorio define `.gitattributes` con `* text=auto eol=lf` para normalizar los finales de línea a `LF` entre entornos Windows y Linux (CI).
- Tanto `backend/` como `frontend/` utilizan Prettier con formato `LF` (`frontend/.prettierrc.json` sin `"endOfLine": "auto"`). Antes de abrir un PR conviene ejecutar `npm run format:check` (o `npm run format`) en el subproyecto modificado.

### Recomendación opcional de protección de rama

- En la configuración de GitHub (*Branch protection rules* / *Rulesets* sobre `main`), se recomienda requerir los status checks `Backend` y `Frontend` antes de permitir el merge.

---

## Seguridad automatizada — SPEC 24

El repositorio complementa el CI de código (`.github/workflows/ci.yml`) con auditorías automatizadas de dependencias, análisis estático (SAST) con CodeQL y mantenimiento semanal con Dependabot.

### Workflows y Dependabot

- **[`.github/workflows/security.yml`](.github/workflows/security.yml) (`Security`):**
  - Se ejecuta en `pull_request` hacia `main`, `push` a `main`, `schedule` semanal (lunes 03:00 UTC) y `workflow_dispatch`, sin filtros de `paths` ni `pull_request_target`, con permisos mínimos `contents: read`.
  - Ejecuta en paralelo los jobs `backend-audit` (`backend/`) y `frontend-audit` (`frontend/`) sobre Node.js 22 (`.nvmrc`) e instala con `npm ci`.
  - **Paso bloqueante:** `npm audit --omit=dev --audit-level=high` (impide el merge si existen vulnerabilidades `High` o `Critical` en dependencias de producción).
  - **Paso informativo:** `npm audit --audit-level=moderate` con `if: always()` y `continue-on-error: true` para visibilizar vulnerabilidades `Moderate` o en `devDependencies` sin bloquear PRs.
- **[`.github/workflows/codeql.yml`](.github/workflows/codeql.yml) (`CodeQL`):**
  - Se ejecuta en `pull_request` hacia `main`, `push` a `main`, `schedule` semanal (lunes 04:00 UTC) y `workflow_dispatch`, sin filtros de `paths` ni `pull_request_target`, con permisos mínimos (`contents: read`, `security-events: write`, `actions: read`).
  - Ejecuta el job `analyze` (`Analyze (javascript-typescript)`) con `build-mode: none`, la suite por defecto de CodeQL y `github/codeql-action/*@v4`.
- **[`.github/dependabot.yml`](.github/dependabot.yml):**
  - Programa actualizaciones semanales cada lunes (`open-pull-requests-limit: 5`) para `npm` en `/backend` y `/frontend`, y para `github-actions` en `/`.
  - Agrupa actualizaciones `minor` y `patch` por separado en `production-dependencies` y `development-dependencies` (y `actions-minor-patch` para Actions).
  - Ignora actualizaciones major (`version-update:semver-major`) de `typeorm` en `/backend` para evitar migraciones automáticas con breaking changes (`0.3.x` a `1.x`).

### Diferencia entre workflow en verde y ausencia de alertas

- **`security.yml` en verde:** garantiza únicamente la ausencia de vulnerabilidades `High` o `Critical` en dependencias de producción (`--omit=dev`). Pueden seguir existiendo vulnerabilidades `Moderate`/`Low` o en `devDependencies`, visibles en el log del paso informativo.
- **`codeql.yml` en verde:** garantiza que el análisis estático finalizó y subió el archivo SARIF a GitHub Code Scanning; la presencia o bloqueo por alertas abiertas se evalúa en la pestaña *Security* del repositorio y mediante la regla de Code Scanning configurada en el Ruleset.

### Actuación ante una vulnerabilidad `High` o `Critical` sin actualización compatible

Si aparece un advisory `High` o `Critical` en producción sin parche compatible disponible:

1. **Evaluar alcance real y explotabilidad:** verificar si la función o ruta vulnerable se ejecuta en producción dentro de NexoIT o si es una dependencia transitiva inalcanzable.
2. **Evaluar mitigación temporal con `overrides`:** considerar `overrides` en `package.json` únicamente si no introduce incompatibilidades ni breaking changes, validándolo con `npm ci` y la suite completa de CI.
   - **Riesgo residual de `overrides`:** forzar una dependencia transitiva fuera del rango declarado por el paquete padre puede provocar incompatibilidades de API o fallos sutiles en runtime no cubiertos por tests, además de dejar fijada una versión obsoleta en `package.json` si no se retira al actualizar el paquete raíz. Por ello debe aplicarse solo como mitigación temporal documentada y revisada hasta contar con un parche oficial compatible.
3. **Planificar migración si requiere cambio major:** si no existe parche compatible sin breaking change, documentar el análisis de riesgo y el plan de migración en una spec o issue acotado. **No** ejecutar `npm audit fix --force` ni desactivar globalmente el check de seguridad.

### Configuración manual en GitHub (*Repository Settings*)

1. **Ruleset sobre `main`:**
   - Exigir los 5 status checks requeridos antes del merge: `Backend`, `Frontend` (de `ci.yml`), `backend-audit`, `frontend-audit` (de `security.yml`) y `Analyze (javascript-typescript)` (de `codeql.yml`).
   - Habilitar la regla **Code Scanning results** exigiendo resultados de **CodeQL** y configurando el bloqueo de alertas con severidad **High o superior** (`High` y `Critical`) introducidas en el PR.
   - Las alertas preexistentes detectadas tras el primer análisis de `main` se revisan por separado: se corrigen en un cambio aparte o se descartan con motivo documentado en GitHub Code Scanning.
2. **Code Security (*Settings -> Code security*):**
   - Habilitar **Secret scanning** y **Push protection** (disponibles sin costo en repositorios públicos para bloquear pushes con tokens o credenciales conocidas).
   - Habilitar **Dependabot alerts** (y opcionalmente **Dependabot security updates**).
   - **No** habilitar **CodeQL Default setup** mientras exista `.github/workflows/codeql.yml` (ambos modos son excluyentes y generan conflicto de resultados).



