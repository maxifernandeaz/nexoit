# SPEC 22 — Bootstrap del primer `PLATFORM_ADMIN`

> **Estado:** Approved
> **Depende de:** SPEC 01, SPEC 02, SPEC 03, SPEC 05
> **Fecha:** 2026-12-23
> **Objetivo:** Permitir crear el primer `PLATFORM_ADMIN` mediante un comando interactivo en el servidor.

## Historial de cambios

- **v1 (2026-12-23):** Versión inicial en estado `Draft`, derivada del código de `backend/` y de las respuestas de la Fase 2.
- **v2 (2026-12-23):** Se completa el contrato del servicio, se indican las variables necesarias y se precisan los errores de contraseña y el cierre del proceso.

## Por qué existe esta spec

Sin un `PLATFORM_ADMIN` no se pueden dar de alta las MSP desde la aplicación. Una instalación nueva no tiene ninguno.

SPEC 02 dejó el seed funcional fuera hasta que existieran hash, política de contraseña, auditoría y autorización. Hoy las cuatro existen.

SPEC 11 menciona una tarea `chore/db-seed` que no existe en el repositorio.

## Alcance

**Incluido:**

- Comando `npm run admin:create` en `backend/`, ejecutado después de `npm run build`.
- Preguntas por email, nombre completo, contraseña y confirmación.
- Contraseña y confirmación ocultas al escribir.
- Email normalizado con `trim` y minúsculas.
- Nombre completo de 2 a 120 caracteres tras `trim`, sin caracteres de control.
- Contraseña validada con `PasswordPolicyService` y guardada con bcrypt de costo 12.
- Ante un dato inválido o una confirmación distinta, mostrar el motivo y volver a preguntar.
- Abortar si ya existe un `PLATFORM_ADMIN` activo y no dado de baja.
- Abortar si el email ya está registrado, incluso por un usuario dado de baja. Nunca se promueve una cuenta.
- Registro de auditoría `platform_admin.created`.
- Instrucciones de uso en `README.md`.

**Fuera de alcance (specs futuras):**

- Crear, listar o desactivar más administradores.
- Recuperar o restablecer la contraseña de un administrador.
- Seed de datos de desarrollo.
- Ejecución no interactiva y variables de entorno para credenciales.
- Cambios de API, frontend o esquema de base de datos.

## Modelo de datos y contratos del cliente

No hay tablas, columnas ni migraciones nuevas, ni cambios en el cliente.

**Usuario creado (`users`):**

| Columna | Valor |
|---|---|
| `email` | Email normalizado |
| `full_name` | Nombre con `trim` |
| `password_hash` | bcrypt, costo 12 |
| `platform_role` | `PLATFORM_ADMIN` |
| `is_active` | `true` |
| `session_version` | `0` |

No se crea ninguna `Membership`.

**Auditoría:** `action: 'platform_admin.created'`, `entityType: 'User'`, `entityId` del usuario creado, `actorUserId: null`, `organizationId: null`, `metadata: { source: 'cli' }`.

**Archivos nuevos:**

- `backend/src/modules/platform/platform.module.ts`
- `backend/src/modules/platform/platform-bootstrap.service.ts`
- `backend/src/cli/platform-cli.module.ts`
- `backend/src/cli/create-platform-admin.ts`
- `backend/src/cli/prompt.ts`
- `backend/test/platform-bootstrap.e2e-spec.ts`

**Contrato del servicio:**

- `PlatformBootstrapService` contiene toda la lógica y no lee de la terminal. El seed futuro puede reutilizarlo.
- Expone la consulta «¿hay un administrador activo?», la consulta «¿está registrado este email?», las validaciones de email y nombre, y la creación del primero. El comando no usa repositorios.
- Las validaciones de email (`isEmail` de `class-validator`), nombre y contraseña viven en el servicio, para que el seed herede las mismas reglas.
- Una violación de unicidad del email (`23505`) se convierte en `ConflictException`.
- La creación corre en una transacción con advisory locks `platform-admin-bootstrap` y `email:<email>`.
- Dentro de la transacción vuelve a comprobar administrador activo y email, y graba usuario y auditoría juntos.
- Lanza `ConflictException` o `BadRequestException`. El comando muestra el mensaje.
- `PlatformModule` importa `AuthModule` y `AuditModule`, sin controladores.

## Comportamiento del comando

1. Comprueba que la entrada sea una terminal interactiva.
2. Comprueba que no haya un administrador activo, antes de preguntar nada.
3. Pide el email y comprueba que no esté registrado.
4. Pide el nombre completo.
5. Pide contraseña y confirmación.
6. Crea el administrador.

| Situación | Mensaje | Resultado |
|---|---|---|
| Creación correcta | «Administrador de plataforma creado.» | Código `0` |
| Sin terminal interactiva | «Este comando requiere una terminal interactiva.» | Código `1` |
| Ya hay un administrador activo | «Ya existe un administrador de plataforma activo. No se creó ninguno.» | Código `1` |
| Email registrado | «El correo electrónico ya se encuentra registrado» | Código `1` |
| Email mal formado | «El correo electrónico debe ser válido» | Vuelve a preguntar |
| Nombre inválido | «El nombre completo debe tener entre 2 y 120 caracteres, sin caracteres de control.» | Vuelve a preguntar |
| Contraseña fuera de la política | Todos los mensajes de `PasswordPolicyService`, uno por línea | Vuelve a preguntar |
| Confirmación distinta | «Las contraseñas no coinciden.» | Vuelve a preguntar |
| `Ctrl+C` | Sin mensaje de éxito | No crea nada |

La contraseña no se recibe por argumentos ni por variables de entorno, y no aparece en la salida ni en los logs.

El comando usa la configuración de la API (`backend/.env`) y no levanta el servidor HTTP. Necesita `DATABASE_URL` y `JWT_ACCESS_SECRET` (32 bytes o más), que exige `AuthModule` aunque no se emitan tokens. No necesita `CORS_ORIGIN`.

## Plan de implementación

Cada paso deja el sistema funcionando y se puede commitear solo.

1. Crear `PlatformModule` y `PlatformBootstrapService`. Verificación: tests unitarios del servicio.
2. Agregar el e2e del servicio. Verificación: creación, email registrado, administrador existente y dos llamadas simultáneas.
3. Crear `cli/prompt.ts` con entrada visible y oculta usando `node:readline`. Verificación: tests unitarios.
4. Crear `platform-cli.module.ts` y `create-platform-admin.ts`. Verificación: `npm run build` y ejecución contra una base vacía temporal, con las migraciones aplicadas.
5. Agregar el script `admin:create` (`node dist/cli/create-platform-admin.js`) y documentarlo en `README.md`. Verificación: seguir el `README.md` desde una base vacía.

## Criterios de aceptación

- [x] AC-01: En una base vacía migrada, el comando crea el administrador y termina con código `0`.
- [x] AC-02: El administrador creado inicia sesión en el frontend y llega a `/organizations`.
- [x] AC-03: Una segunda ejecución aborta antes de pedir datos.
- [x] AC-04: Con el único administrador desactivado o dado de baja, permite crear otro con un email distinto.
- [x] AC-05: Un email registrado aborta y no modifica ese usuario.
- [x] AC-06: Un email con mayúsculas o espacios se guarda normalizado.
- [x] AC-07: Una contraseña fuera de la política muestra todos los motivos y vuelve a preguntar.
- [x] AC-08: Una confirmación distinta vuelve a preguntar la contraseña.
- [x] AC-09: La contraseña no se ve al escribirla ni aparece en la salida o los logs.
- [x] AC-10: Sin terminal interactiva, termina con código `1` sin crear nada.
- [x] AC-11: Interrumpir con `Ctrl+C` no deja usuarios creados y la terminal sigue mostrando lo que se escribe.
- [x] AC-12: Dos creaciones simultáneas producen un solo administrador.
- [x] AC-13: Cada creación deja un registro `platform_admin.created` sin contraseña ni hash.
- [x] AC-14: No se agregan dependencias ni migraciones.
- [x] AC-15: `npm run typecheck`, `lint`, `test`, `test:e2e` y `build` no presentan fallos nuevos.
- [x] AC-16: Tras crear o abortar, el proceso termina solo y libera la conexión a la base.

## Decisiones tomadas y descartadas

- **Sí:** comando CLI. Exige acceso al servidor y no expone ninguna URL.
- **No:** creación al arrancar la API. Deja credenciales privilegiadas en `.env`, que SPEC 02 descartó.
- **No:** migración con datos. Ata credenciales al esquema.
- **Sí:** solo preguntas interactivas.
- **Sí:** abortar solo ante un administrador activo, para poder recuperar el acceso si quedó desactivado.
- **No:** promover un usuario existente.
- **Sí:** volver a preguntar ante datos inválidos.
- **Sí:** lógica en un servicio separado del comando, para reutilizarla en el seed.
- **Sí:** módulo `platform/`, donde SPEC 05 ubica la gestión de estas cuentas.
- **Sí:** `node:readline`, sin dependencias nuevas.

## Riesgos identificados

| Riesgo | Mitigación |
|---|---|
| Quien accede al servidor puede crear un administrador si no hay uno activo | Ya tiene acceso a la base; queda auditado |
| El comando exige `JWT_ACCESS_SECRET` aunque no emita tokens | Documentarlo en `README.md` |
| Se ejecuta contra la base equivocada por `DATABASE_URL` | Documentar cómo verificarla antes de ejecutar |

## Qué **no** entra en esta spec

- Gestión de más administradores ni recuperación de su contraseña.
- Seed de datos de desarrollo.
- Ejecución no interactiva.
- Cambios de API, frontend o base de datos.

Cada uno va en su propia spec.