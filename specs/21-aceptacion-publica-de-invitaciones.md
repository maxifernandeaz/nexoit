# SPEC 21 — Aceptación pública de invitaciones (`/invitations/accept`)

> **Estado:** Implemented
> **Depende de:** SPEC 05, SPEC 11, SPEC 12, SPEC 14, SPEC 20
> **Fecha:** 2026-12-23
> **Objetivo:** Permitir que una persona invitada acepte su invitación desde el frontend y quede en condiciones de iniciar sesión.

## Historial de cambios

- **v1 (2026-12-22):** Versión inicial en `Draft`, derivada del código y de las respuestas de la Fase 2.
- **v2 (2026-12-22):** Se amplían sesión existente, seguridad del token, estados de pantalla y criterios de aceptación.
- **v3 (2026-12-22):** Una sesión con otro email avisa sin bloquear. El logout es el `useLogout` actual (best-effort). Se cubren el timeout de `accept` y StrictMode.
- **v4 (2026-12-23):** Cambios tras la revisión previa a la aprobación: `preview` como mutación, dependencia del arranque de sesión, `existingUser` desactualizado, errores `5xx`, riesgo de contraseñas en `accept`, reemplazo parcial de SPEC 14 y nuevos criterios.

## Por qué existe esta spec

El backend ya implementa `preview` y `accept` (SPEC 05), pero el frontend no los consume. SPEC 14 difirió este flujo. Hoy el administrador copia un token que el invitado no puede usar desde la aplicación.

Esta spec reemplaza el punto de SPEC 14 que pide mostrar el token «sin enlace de aceptación». El resto de SPEC 14 no cambia.

## Contratos verificados en el backend

Ambos endpoints son públicos (`@Public()`) y responden `200`.

**`POST /api/invitations/preview`**, body `{ token }`

- `token`: `^[A-Za-z0-9_-]{43}$`.
- Respuesta: `{ email, organizationId, organizationName, organizationType, role, expiresAt, existingUser }`.
- `404` genérico: invitación inexistente, revocada, aceptada o expirada; organización o MSP no activa; usuario inactivo, eliminado o de plataforma.

**`POST /api/invitations/accept`**, body `{ token, password, fullName? }`

- `password`: sin `trim`. En cuenta nueva se aplica `PasswordPolicyService`. En cuenta existente es la contraseña actual.
- `fullName`: obligatorio solo en cuenta nueva (`trim`, 2..120, sin caracteres de control).
- El backend vuelve a consultar la cuenta. Si ya existe, trata `password` como la contraseña actual.
- Respuesta: datos del usuario y la membership. No emite tokens ni cookie.
- Errores: `400`, `401` (contraseña actual incorrecta), `404`, `409`, `429`, `503`.

## Alcance

**Incluido:**

- Ruta pública `/invitations/accept`, fuera de `PublicOnlyRoute`, `ProtectedRoute` y `PendingOrganizationRoute`.
- Token por enlace (`#token=...`) o pegado manual.
- Formulario para cuenta nueva y formulario para cuenta existente.
- Aviso cuando la sesión abierta es de otro email.
- Pantalla de éxito con acceso a `/login`.
- Botón «Copiar enlace» en `features/invitations/components/invitation-token-dialog.tsx`.
- Reglas de contraseña compartidas en `lib/password-policy.ts`.
- Pantalla según `doc/ui/visual-guidelines.md` y actualización de `README.md` si corresponde.

**Fuera de alcance (specs futuras):**

- Envío de emails.
- Recuperación de contraseña.
- Registro público sin invitación.
- Auto-login.
- Creación del primer `PLATFORM_ADMIN`.
- Cambios de backend, base de datos o contrato API.
- Límite de intentos más estricto y auditoría de fallos en `accept`.
- Cambios en `useLogout` y en `SessionBootstrapGate`.

## Comportamiento

### Arranque de sesión

- La ruta se muestra cuando termina el arranque de sesión actual, con sesión o sin ella.
- Si el arranque falla por red o `429`, se muestra el «Reintentar» existente. El fragmento sigue en la URL.
- El arranque usa Web Locks, que exige HTTPS o `localhost`.

### Token

- Desde el enlace: se lee el fragmento, se conserva en memoria y se quita de la URL con `navigate(..., { replace: true })`, preservando ruta y query.
- La lectura debe funcionar bajo `StrictMode`: la doble ejecución de efectos no puede perder el token.
- Sin fragmento: campo para pegar el token.
- Un fragmento nuevo con la página abierta reemplaza el token y repite `preview`.
- Los estados de token inválido y `404` ofrecen «Ingresar otro token».
- Un formato inválido muestra un error local y no llama al backend.
- El token no se guarda en `localStorage`, `sessionStorage` ni cookies. No va en query keys, logs, toasts ni mensajes de error.
- Recargar la página pierde el token. Se pega de nuevo o se reabre el enlace.

### Llamadas al backend

- `preview` y `accept` usan `useMutation` con `gcTime: 0`. No se usa `useQuery` para `preview`.
- Motivo: sin sesión, el `401` del refresh inicial limpia la caché y puede dejar una query en `pending` para siempre.
- `preview` se envía una vez por token ingresado, también bajo `StrictMode`.
- `accept` nunca se reintenta de forma automática.

### Sesión

- La pantalla funciona sin sesión, autenticado y con selección de organización pendiente.
- Si el email de la sesión difiere del de la invitación, se muestra: «Tenés la sesión de {emailSesión} y esta invitación es para {emailInvitación}». No bloquea `accept`.
- El aviso es ayuda de UX. La seguridad la garantiza el backend.
- Con sesión abierta, el botón de éxito es «Cerrar sesión e iniciar sesión nuevamente» y usa `useLogout`.
- Sin sesión, el botón de éxito navega a `/login`.
- Al aceptar no se actualizan permisos ni memberships locales.
- `useLogout` es best-effort: si el servidor falla, la sesión puede reaparecer al recargar. Es el comportamiento actual de toda la aplicación.

### Formularios

| Caso | Campos visibles | Payload |
|---|---|---|
| Cuenta nueva | Nombre completo, contraseña, confirmación | `{ token, password, fullName }` |
| Cuenta existente | Contraseña actual | `{ token, password }` |

- La contraseña no lleva `trim`.
- La cuenta existente no aplica reglas de complejidad.
- `confirmPassword` no se envía.
- Las contraseñas se limpian tras una aceptación exitosa y al cerrarse una sesión que estaba abierta (autenticada o pendiente). El arranque sin sesión no las limpia.
- En cuenta nueva, ante `401` o `409` se repite `preview`. Si ahora `existingUser` es `true`, se cambia al formulario de cuenta existente y se muestra «Ya existe una cuenta con este email. Ingresá tu contraseña actual.».
- Si `existingUser` sigue en `false`, se muestra el mensaje del backend. Si `preview` devuelve `404`, se muestra el estado de invitación inválida.

### Estados de la pantalla

| Estado | Qué se muestra |
|---|---|
| Sin token | Campo para pegarlo |
| Token inválido | Error local e «Ingresar otro token» |
| Validando | Indicador de carga |
| Válida | Organización, rol, email, vencimiento y formulario |
| `404` en `preview` | «La invitación no es válida o expiró. Pedí una nueva a tu administrador.» e «Ingresar otro token» |
| `404` en `accept` | El mismo mensaje y, además, «Si ya la habías enviado, probá iniciar sesión.» con acceso a `/login` |
| `400` | Mensajes de validación del backend |
| `401` en cuenta existente | Error en el campo contraseña |
| `409` en cuenta existente | Mensaje del backend y acceso a `/login` |
| `401` o `409` en cuenta nueva | Ver «Formularios» |
| `429` con `Retry-After` | Tiempo de espera indicado |
| `429` sin `Retry-After` | «Demasiados intentos. Esperá un momento antes de volver a intentar.» |
| Red, timeout o `5xx` en `preview` | Error con «Reintentar» |
| Red, timeout o `5xx` en `accept` | «No pudimos confirmar el resultado.» con reintento manual |
| Aceptada | Confirmación y botón de éxito |

Los errores recuperables conservan los datos del formulario.

## Cambios en código existente

1. **`api/client.ts`:** un `401` de `accept` dispara hoy `refreshSession()` y, sin sesión, redirige a `/login`. Excluir del refresh solo `POST /invitations/preview` y `POST /invitations/accept`.
2. **`app/router/route-access.ts`:** `getResourceForPath('/invitations/accept')` devuelve `invitations` por prefijo. Debe devolver `null` para esta ruta, con o sin barra final (`matchPath`).
3. **`app/providers/session-bridge.tsx`:** `LOGOUT`, `SESSION_INVALIDATED`, `pending_organization` y `registerSessionInvalidatedHandler` actualizan la sesión sin sacar al usuario de esta ruta. La ruta se reconoce con `matchPath`.

## Modelo de datos y contratos del cliente

No hay estructuras persistidas nuevas.

- Re-exportar en `api/generated/index.ts` los tipos de `preview` y `accept` desde `openapi.ts`.
- `features/invitation-accept/api/invitation-accept-api.ts`: `preview(token)` y `accept(payload)`.
- `features/invitation-accept/schemas/`: un schema por tipo de cuenta.
- `lib/password-policy.ts`: solo las reglas puras de `profile-schema.ts` (longitud, bytes, clases, email y nombre). Los mensajes, la confirmación y la comparación con la contraseña actual quedan en cada schema.
- El enlace copiado es `${window.location.origin}/invitations/accept#token=${token}`.

## Plan de implementación

Cada paso deja el sistema funcionando y se puede commitear solo.

1. Excluir `preview` y `accept` del refresh. Verificación: `client.spec.ts`.
2. Excluir la ruta en `route-access.ts` y `session-bridge.tsx`. Verificación: tests de ambos, con y sin barra final.
3. Extraer `lib/password-policy.ts`. Verificación: los tests de perfil pasan sin cambiar expectativas.
4. Agregar tipos, API y schemas. Verificación: tests unitarios.
5. Agregar la ruta con token y `preview`. Verificación: enlace, pegado, StrictMode, `404` y arranque real sin sesión.
6. Agregar los formularios, `accept`, la pantalla de éxito y el logout. Verificación: tests de cada estado y con sesión abierta.
7. Agregar el aviso de email distinto. Verificación: test con otra sesión.
8. Agregar «Copiar enlace». Verificación: el enlace copiado abre una invitación válida en una ventana privada.
9. Actualizar `README.md` si corresponde.

## Criterios de aceptación

- [x] AC-01: Un invitado sin cuenta abre el enlace, crea su cuenta e inicia sesión.
- [x] AC-02: Un usuario existente acepta con su contraseña actual y ve la nueva organización al iniciar sesión.
- [x] AC-03: En una carga sin sesión, con el arranque real de la aplicación, `preview` llega al estado Válida.
- [x] AC-04: Un `401` de `accept` muestra el error sin disparar `/auth/refresh` ni redirigir.
- [x] AC-05: Con el arranque resuelto, la ruta funciona sin sesión, autenticado y con selección de organización pendiente.
- [x] AC-06: Con una sesión de otro email se ve el aviso y se puede aceptar.
- [x] AC-07: Con sesión abierta, el botón de éxito ejecuta `useLogout` y lleva a `/login`.
- [x] AC-08: Un logout en otra pestaña no saca al usuario de la ruta, con o sin barra final.
- [x] AC-09: El token desaparece de la URL y no queda en almacenamiento del navegador.
- [x] AC-10: Bajo `StrictMode`, el token del enlace llega a `preview` y genera un solo pedido.
- [x] AC-11: Sin fragmento, se puede pegar el token y continuar.
- [x] AC-12: Tras un token inválido o un `404`, se puede ingresar otro token.
- [x] AC-13: Un token con formato inválido no genera llamadas al backend.
- [x] AC-14: El `404` no distingue la causa.
- [x] AC-15: Un `400` muestra los mensajes del backend y conserva el formulario.
- [x] AC-16: Si la cuenta se creó después de `preview`, un `401` o `409` cambia al formulario de cuenta existente.
- [x] AC-17: Un `429` muestra la espera, o el mensaje genérico si no hay `Retry-After`.
- [x] AC-18: Un `5xx` o timeout en `preview` permite reintentar.
- [x] AC-19: El formulario no permite doble envío.
- [x] AC-20: Ante un timeout o `5xx` de `accept`, no hay reintento automático.
- [x] AC-21: Un `404` al reintentar `accept` sugiere iniciar sesión.
- [x] AC-22: Los tests de perfil de SPEC 20 pasan sin cambios en sus expectativas.
- [x] AC-23: El diálogo permite copiar el token y el enlace.
- [x] AC-24: En `frontend/`, `npm run typecheck`, `lint`, `test` y `build` terminan sin errores.

## Decisiones tomadas y descartadas

- **Sí:** enlace y campo para pegar el token.
- **Sí:** token en el fragmento, porque el navegador no lo envía al servidor.
- **No:** `?token=` en query string.
- **Sí:** `useMutation` para `preview`. Evita que la limpieza de caché lo afecte sin cambiar ese comportamiento global.
- **Sí:** depender del arranque de sesión actual. **No:** abrir una excepción en `SessionBootstrapGate`.
- **Sí:** avisar ante una sesión de otro email.
- **No:** bloquearla. `accept` es público y ya exige la contraseña de la cuenta invitada o crea una nueva.
- **Sí:** `useLogout` sin cambios. Modificarlo afecta a toda la aplicación.
- **No:** auto-login; el contrato no emite sesión.
- **Sí:** compartir solo las reglas puras de contraseña.
- **Sí:** tratar el riesgo de contraseñas en `accept` en una spec de backend aparte.

## Riesgos identificados

| Riesgo | Mitigación |
|---|---|
| Quien invita recibe el token y puede invitar un email con cuenta en otra organización. Así puede probar contraseñas en `accept` a 100 intentos por minuto por IP | **Sin mitigar.** Existe hoy en el backend. Requiere una spec de backend: límite por invitación o email y auditoría de fallos, antes de producción |
| El enlace se comparte | Un solo uso, vencimiento y revocación |
| Resultado incierto de `accept` | Sin reintento automático y sugerencia de login |
| Logout fallido en el servidor | Limitación aceptada; se trata en otra spec |

## Qué **no** entra en esta spec

- Emails, recuperación de contraseña ni registro público.
- Auto-login.
- Creación del primer `PLATFORM_ADMIN`.
- Cambios de backend, en `useLogout` o en `SessionBootstrapGate`.

Cada uno va en su propia spec.
