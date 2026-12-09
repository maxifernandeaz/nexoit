# SPEC 15 — Agente verificador de specs para el frontend

> **Estado:** Draft
> **Depende de:** Ninguna (referencia SPEC 11, SPEC 13 y SPEC 14 para convenciones y dry-run)
> **Fecha:** 2026-12-08
> **Rama sugerida:** `spec-15-verificador-de-specs-frontend`
> **Objetivo:** Crear el agente de solo lectura `.opencode/agents/spec-verifier-frontend.md`, análogo a `spec-verifier.md` del backend pero adaptado al frontend, que verifica una SPEC aprobada contra el código, las pruebas y `AGENTS.md`, ejecuta las verificaciones de `frontend/` y emite un veredicto `APROBADO PARA MERGE` o `BLOQUEADO` antes del merge a `main`.

## Historial de cambios

- **v1 (2026-12-08):** Versión inicial en estado `Draft`. Define un verificador de frontend separado del verificador de backend, con allow-list de comandos `npm --prefix frontend`, `format:check` informativo y delegación de accesibilidad/visual a los agentes existentes.

## Por qué existe esta spec

NexoIT ya cuenta con `spec-verifier.md`, un auditor de solo lectura que valida una SPEC de backend contra el código, las pruebas y `AGENTS.md`, y decide si la rama puede pasar a `main`. Ese agente ejecuta `typecheck`, `lint`, tests unitarios, E2E y `migration:show`, y aplica ejes de auditoría propios del backend (contratos HTTP, guards, multi-tenancy, transacciones, migraciones).

El frontend tiene su propio stack (`frontend/package.json`: React 19, Vite, TypeScript estricto, Vitest, Testing Library) y sus propios scripts de verificación (`typecheck`, `lint`, `format:check`, `test`, `build`). No existe un verificador equivalente que audite las specs de frontend (SPEC 11–14) con los ejes correctos (RBAC, `scopeKey`, TanStack Query, formularios con Zod, ausencia de `any`). Esta spec cierra ese hueco sin tocar el verificador de backend.

## Alcance

**Incluido:**

- Crear el archivo `.opencode/agents/spec-verifier-frontend.md` como agente `subagent` de solo lectura, con frontmatter y allow-list de comandos análogos al verificador de backend.
- Definir su rol, jerarquía de autoridad, reglas de solo lectura, criterios de severidad (`BLOQUEANTE` / `MENOR` / `NO REPORTAR`), flujo obligatorio de auditoría, comandos de verificación, regla de decisión y formato obligatorio de respuesta, todo adaptado al frontend.
- Declarar como bloqueantes los cuatro comandos `typecheck`, `lint`, `test` y `build`; declarar `format:check` como informativo (no bloqueante).
- Delegar explícitamente la accesibilidad WCAG y la comparación visual a los agentes existentes `accessibility-checker` y `ui-reference-reviewer`, sin duplicarlas.
- Validar el agente con un dry-run sobre las ramas de `spec-13` y `spec-14`.

**Fuera del alcance (specs futuras):**

- Cualquier modificación a `.opencode/agents/spec-verifier.md` (verificador de backend) o unificarlo en un agente agnóstico de stack.
- Crear un `frontend/AGENTS.md`; la verificación usa `AGENTS.md` raíz (sección frontend) y la SPEC indicada.
- Cualquier cambio en `frontend/` o `backend/`: código, tests, configuración, `package.json` o scripts npm.
- Ejecutar el servidor de desarrollo Vite, levantar el backend o correr pruebas E2E contra un backend real.
- Reimplementar auditoría de accesibilidad (WCAG 2.2 AA) o comparación contra `doc/ui/references/`.
- Instalar dependencias npm nuevas o agregar scripts a `frontend/package.json`.

## Decisiones heredadas que no se reabren

- El verificador de backend (`spec-verifier.md`) permanece intacto y sigue siendo la autoridad para specs de backend.
- El backend es la única autoridad de autorización, aislamiento multi-tenant y validación; el verificador de frontend audita que el frontend no recalcule ni confíe en esos datos por su cuenta.
- Prohibido `any` (`strict: true`, `noUncheckedIndexedAccess: true`) sigue siendo criterio bloqueante.
- Todos los identificadores de código en inglés; todos los textos visibles, etiquetas accesibles y mensajes de error en español.
- No se introducen cambios manuales en `src/api/generated/openapi.ts`.
- Los agentes `accessibility-checker` y `ui-reference-reviewer` siguen siendo la autoridad para accesibilidad y comparación visual.

## Modelo de datos y contratos del agente

El entregable es un único archivo Markdown con frontmatter YAML. Su estructura es el contrato que `/spec-impl` debe respetar.

### 1. Frontmatter (`.opencode/agents/spec-verifier-frontend.md`)

```yaml
---
description: Auditor técnico senior de solo lectura que verifica cumplimiento estricto entre una SPEC, el código frontend implementado, las pruebas y AGENTS.md antes del merge a main.
mode: subagent
tools:
  write: false
  edit: false
  patch: false
  bash: true
permission:
  bash:
    "*": deny
    "git branch --show-current": allow
    "git status*": allow
    "git diff main...HEAD --stat": allow
    "git diff --stat*": allow
    "git diff --cached --stat*": allow
    "git log*": allow
    "npm --prefix frontend run typecheck": allow
    "npm --prefix frontend run lint": allow
    "npm --prefix frontend run format:check": allow
    "npm --prefix frontend test": allow
    "npm --prefix frontend run build": allow
---
```

Notas del contrato:

- `mode: subagent` y `write/edit/patch: false` replican el modelo de solo lectura del verificador de backend.
- La allow-list de `permission.bash` es cerrada: todo comando no listado se deniega con `"*": deny`.
- `npm --prefix frontend test` corresponde al script `test` (`vitest run`), que es finito (sin modo watch).
- `npm --prefix frontend run build` se permite porque el build es una verificación bloqueante; se documenta que escribe artefactos en `frontend/dist/` sin modificar fuentes.

### 2. Secciones del cuerpo del agente (en orden)

1. **Rol y jerarquía de autoridad:** Propietario → SPEC aprobada en `specs/*.md` → `AGENTS.md` raíz (incluida la sección de frontend) → decisiones técnicas aprobadas. Aclara que no implementa, no corrige, no commitea, no hace merge.
2. **Reglas estrictas de solo lectura:** no modificar archivos; no ejecutar migraciones, commits, merges, rebases ni cambios de rama; no proponer parches extensos; señalar el incumplimiento a alto nivel.
3. **Evidencia obligatoria:** cada hallazgo identifica archivo y línea o símbolo, comportamiento actual y la cláusula exacta de la SPEC; un test verde no prueba cumplimiento por sí solo.
4. **Criterio de severidad `BLOQUEANTE` / `MENOR` / `NO REPORTAR`** (detalle en la sección 3 de este documento).
5. **Flujo obligatorio de auditoría (Paso 1 a Paso 5)** (detalle en la sección 4).
6. **Ejes de auditoría de frontend** (detalle en la sección 5).
7. **Verificaciones obligatorias y su carácter bloqueante/informativo** (detalle en la sección 6).
8. **Regla de decisión** (detalle en la sección 7).
9. **Formato obligatorio de respuesta** (detalle en la sección 8).

### 3. Criterio de severidad (contenido obligatorio del agente)

- **BLOQUEANTE:** incumplimiento de requisito obligatorio de la SPEC; `typecheck`, `lint`, `test` o `build` con error; uso de `any` (explícito o implícito); fuga de caché o datos entre organizaciones (por ejemplo, `scopeKey` mal aplicado o ausente); `tenantId`/`organizationId` inferido, recalculado o confiado desde el frontend para autorización; RBAC del frontend divergente de la SPEC (matrices `can()`, `RequirePermission`, navegación, `targetCtx`); contrato HTTP incorrecto (rutas, métodos, ubicación de `organizationId` en query/body/ausente, códigos `400`/`403`/`404`/`409`/`429`/`503` o `401` no delegado); pruebas obligatorias faltantes o fallando; cambios no autorizados en `backend/`, dependencias npm nuevas no aprobadas o edición manual de `src/api/generated/openapi.ts`; modificación unilateral de una SPEC aprobada; imposibilidad de verificar un requisito crítico.
- **MENOR:** mejoras de mantenibilidad, claridad o documentación que no alteran un contrato obligatorio.
- **NO REPORTAR:** preferencias personales de estilo, observaciones que ya cumplen `AGENTS.md` y el linter, y diferencias de fin de línea (`CRLF`) reportadas por `format:check`.

### 4. Flujo obligatorio de auditoría (contenido obligatorio del agente)

- **Paso 1 — Alcance:** identificar la SPEC exacta indicada por el usuario; si no la indicó, pedirla antes de auditar; leer íntegramente `AGENTS.md`, la SPEC indicada y las referencias obligatorias que declare; convertir cada criterio de aceptación verificable en un punto de auditoría.
- **Paso 2 — Estado real de Git (sin saturar contexto):** ejecutar `git branch --show-current`, `git status --short`, `git diff main...HEAD --stat`, `git diff --stat`, `git diff --cached --stat` y `git log main..HEAD --oneline`; mapear archivos nuevos, modificados, sin commit y fuera de alcance; leer los archivos relevantes directamente (nunca volcar el diff completo).
- **Paso 3 — Auditoría de implementación:** contrastar cada requisito de la SPEC contra `frontend/` en los ejes de la sección 5.
- **Paso 4 — Verificaciones obligatorias:** ejecutar y registrar código de salida y resultado real de las cinco verificaciones de la sección 6; no declarar una prueba aprobada si no terminó completamente.
- **Paso 5 — Evaluación de criterios de aceptación:** asignar a cada criterio `CUMPLE` (evidencia concreta en código y/o pruebas), `NO CUMPLE` (evidencia concreta de incumplimiento) o `NO VERIFICABLE` (evidencia insuficiente).

### 5. Ejes de auditoría de frontend (contenido obligatorio del agente)

- **Contratos HTTP y capa API:** uso de `apiClient` (sin llamadas directas a `axios` fuera de la capa), rutas y métodos correctos, tipos derivados de `src/api/generated/` (sin editar `openapi.ts`), ubicación real de `organizationId` por operación, manejo uniforme de `400`/`403`/`404`/`409`/`429`/`503` y red, y `401` delegado al interceptor + `SessionBridge`.
- **RBAC y multi-tenancy:** `can(ctx, resource, action)` y matrices de permisos, `RequirePermission`, navegación visible, `targetOrganization`/`targetCtx`, y rechazo de cualquier autorización basada solo en el frontend o en un `tenantId`/`organizationId` no validado por el backend.
- **Aislamiento de caché y estado remoto (TanStack Query):** `scopeKey` (por ejemplo `deriveScopeKey`) en todas las queries, `enabled: status === 'authenticated' && !isTransitioningContext`, propagación de `AbortSignal`, invalidación y `removeQueries` correctas, y ausencia de fugas de datos entre organizaciones.
- **Formularios y validación:** `react-hook-form` + `zodResolver`, esquemas Zod alineados con los DTOs, envío delta en `PATCH` cuando la SPEC lo exige, botón de guardado deshabilitado sin cambios, y ausencia de `any` y de conversiones que oculten errores.
- **Pruebas (Vitest + Testing Library):** cobertura de permisos, APIs, esquemas y páginas; casos negativos (`403`/`404`/`409`/`429`), autorización y aislamiento; verificar que los tests comprueban el comportamiento exigido por la SPEC, no solo que pasan.
- **Accesibilidad y comparación visual (delegadas):** el verificador no las re-audita; delega en `accessibility-checker` (WCAG 2.2 AA) y `ui-reference-reviewer` (comparación con `doc/ui/references/`), y solo señala si la SPEC exige un comportamiento accesible sin cobertura alguna.
- **Documentación y alcance:** `README.md` actualizado cuando la SPEC lo pida, identificadores en inglés y textos visibles en español, ausencia de cambios en `backend/`, de dependencias npm nuevas no aprobadas y de residuos.

### 6. Verificaciones obligatorias (contenido obligatorio del agente)

| Verificación | Comando | Carácter |
| --- | --- | --- |
| Typecheck | `npm --prefix frontend run typecheck` | Bloqueante |
| Lint | `npm --prefix frontend run lint` | Bloqueante |
| Format check | `npm --prefix frontend run format:check` | Informativo |
| Unit tests | `npm --prefix frontend test` | Bloqueante |
| Build | `npm --prefix frontend run build` | Bloqueante |

Reglas: registrar código de salida y resultado real; no afirmar que una verificación pasó si no se ejecutó; `format:check` se informa (incluidas diferencias `CRLF` preexistentes en Windows) pero no bloquea; un fallo en cualquiera de los cuatro comandos bloqueantes impide el veredicto `APROBADO PARA MERGE`.

### 7. Regla de decisión (contenido obligatorio del agente)

Emitir `APROBADO PARA MERGE` solo si: todos los criterios obligatorios están en `CUMPLE`; no hay hallazgos bloqueantes; `typecheck`, `lint`, `test` y `build` pasaron; y el alcance del repositorio está limpio (sin cambios fuera de alcance). `format:check` puede fallar sin bloquear. Ante cualquier hallazgo bloqueante, criterio obligatorio `NO VERIFICABLE` o fallo de un comando bloqueante, emitir `BLOQUEADO`.

### 8. Formato obligatorio de respuesta (contenido obligatorio del agente)

1. **Veredicto:** `APROBADO PARA MERGE` o `BLOQUEADO`, con explicación breve.
2. **Estado del repositorio:** rama actual, estado de Git, archivos modificados, archivos nuevos y cambios fuera de alcance (si existen).
3. **Verificaciones:** tabla con filas `Typecheck`, `Lint`, `Format check (informativo)`, `Unit tests`, `Build` y columnas Resultado / Observaciones.
4. **Hallazgos bloqueantes:** lista numerada con archivo y línea/símbolo, comportamiento actual, requisito exacto de la SPEC, evidencia y consecuencia técnica; si no hay, `Ninguno`.
5. **Hallazgos menores:** máximo 5 observaciones breves y justificadas; si no hay, `Ninguno`.
6. **Criterios de aceptación:** total identificados, cantidad `CUMPLE`, `NO CUMPLE`, `NO VERIFICABLE` y requisitos sin cobertura de pruebas.
7. **Conclusión:** resumen breve de por qué puede avanzar a `main` o qué bloquea el merge.

## Flujos funcionales

### 1. Invocación del agente

1. El usuario indica la SPEC de frontend a auditar (por ejemplo, `specs/14-fe-usuarios-membresias-e-invitaciones.md`).
2. El agente lee `AGENTS.md`, la SPEC y sus dependencias, y ejecuta los pasos 1–5 del flujo obligatorio.
3. El agente ejecuta las cinco verificaciones y produce el informe de 7 secciones con veredicto.

### 2. Casos límite

1. SPEC no indicada: el agente la pide antes de auditar; no asume una.
2. Frontend no compila o `test` en rojo: veredicto `BLOQUEADO` con el hallazgo bloqueante y la salida real.
3. Solo falla `format:check`: se informa como observación menor; no cambia el veredicto si los cuatro comandos bloqueantes pasan y no hay hallazgos bloqueantes.
4. Cambios en `backend/` o dependencias nuevas fuera de alcance: hallazgo bloqueante y veredicto `BLOQUEADO`.
5. Requisito de accesibilidad o visual en la SPEC: el agente señala que se verifica con `accessibility-checker` / `ui-reference-reviewer` y no lo re-audita.

## Estructura de archivos

```text
.opencode/
└── agents/
    └── spec-verifier-frontend.md   # NUEVO: agente verificador de specs de frontend
```

No se modifica ningún otro archivo. `spec-verifier.md` (backend), `frontend/`, `backend/` y `specs/` permanecen sin cambios.

## Plan de implementación

Cada paso deja el repositorio consistente y commiteable; no toca `frontend/` ni `backend/`.

1. Crear `.opencode/agents/spec-verifier-frontend.md` con el frontmatter YAML de la sección 1 (descripción, `mode: subagent`, `tools.write/edit/patch: false`, `bash: true` y `permission.bash` con la allow-list cerrada de comandos git y `npm --prefix frontend`). Verificación manual: el agente queda disponible como solo lectura.
2. Agregar las secciones 1–4 del cuerpo: rol y jerarquía de autoridad, reglas estrictas de solo lectura, evidencia obligatoria y criterio de severidad `BLOQUEANTE`/`MENOR`/`NO REPORTAR`.
3. Agregar el flujo obligatorio de auditoría (Pasos 1 y 2: alcance y estado de Git) según la sección 4.
4. Agregar los ejes de auditoría de frontend (Paso 3) según la sección 5.
5. Agregar las verificaciones obligatorias (Paso 4) y la evaluación de criterios (Paso 5) según la sección 6.
6. Agregar la regla de decisión y el formato obligatorio de respuesta de 7 secciones según las secciones 7 y 8.
7. Dry-run de validación: ejecutar el agente sobre la rama de `spec-13` y la de `spec-14` y confirmar que produce veredicto e informe estructurados sin modificar archivos. Si el dry-run revela instrucciones faltantes, ajustar solo el archivo del agente.

## Criterios de aceptación

- [ ] Existe `.opencode/agents/spec-verifier-frontend.md` con frontmatter válido: `mode: subagent`, `tools.write/edit/patch: false`, `bash: true` y `permission.bash` con `"*": deny` más una allow-list limitada a los comandos de esta spec.
- [ ] La allow-list de `permission.bash` incluye exactamente: `git branch --show-current`, `git status*`, `git diff main...HEAD --stat`, `git diff --stat*`, `git diff --cached --stat*`, `git log*`, `npm --prefix frontend run typecheck`, `npm --prefix frontend run lint`, `npm --prefix frontend run format:check`, `npm --prefix frontend test` y `npm --prefix frontend run build`.
- [ ] El agente declara ser de solo lectura y que nunca modifica archivos, ejecuta migraciones, hace commits, merges, rebases ni cambios de rama.
- [ ] Los comandos bloqueantes son `typecheck`, `lint`, `test` y `build`; `format:check` se declara explícitamente informativo y no bloqueante.
- [ ] El agente verifica contra `AGENTS.md` raíz (incluida la sección de frontend) y la SPEC aprobada indicada con sus dependencias; no exige `frontend/AGENTS.md`.
- [ ] El criterio de severidad define `BLOQUEANTE`, `MENOR` y `NO REPORTAR`, e incluye los casos de frontend: `any`, fuga de `scopeKey` entre organizaciones, RBAC divergente, contrato HTTP incorrecto, fallo de comandos bloqueantes y cambios no autorizados (backend, dependencias, `openapi.ts`).
- [ ] Los ejes de auditoría cubren capa API/`apiClient`, RBAC y multi-tenancy, aislamiento de caché/`scopeKey` con TanStack Query, formularios con Zod, pruebas Vitest + Testing Library y documentación/alcance.
- [ ] El agente delega accesibilidad WCAG y comparación visual a `accessibility-checker` y `ui-reference-reviewer`, sin duplicarlas.
- [ ] La regla de decisión emite `APROBADO PARA MERGE` solo si todos los criterios obligatorios están en `CUMPLE`, no hay hallazgos bloqueantes y `typecheck`/`lint`/`test`/`build` pasaron; en cualquier otro caso emite `BLOQUEADO`.
- [ ] El formato de respuesta incluye las 7 secciones: Veredicto, Estado del repositorio, Verificaciones (con `Format check (informativo)`), Hallazgos bloqueantes, Hallazgos menores, Criterios de aceptación y Conclusión.
- [ ] El dry-run sobre las ramas de `spec-13` y `spec-14` produce veredicto e informe estructurados y coherentes, sin modificar ningún archivo.
- [ ] Ningún otro archivo se crea o modifica: `spec-verifier.md` (backend), `frontend/`, `backend/` y `specs/` permanecen intactos.

## Decisiones tomadas y descartadas

- **Sí:** crear un agente separado `spec-verifier-frontend.md` que replica el modelo del verificador de backend adaptado al frontend. Mantiene aislados los permisos y evita regresiones en la verificación de backend.
- **No:** modificar `spec-verifier.md` para que sea agnóstico de stack. Aumentaría el acoplamiento y el riesgo de romper la verificación de backend ya estable.
- **Sí:** verificar solo contra `AGENTS.md` raíz (sección frontend) y la SPEC aprobada. Es el mínimo suficiente y no agrega archivos de reglas nuevos.
- **No:** crear `frontend/AGENTS.md` en esta spec. Si se necesita, va en su propia spec.
- **Sí:** delegar accesibilidad WCAG y comparación visual a `accessibility-checker` y `ui-reference-reviewer`. Evita duplicar agentes y ruido.
- **No:** reimplementar auditoría de accesibilidad o visual dentro del verificador.
- **Sí:** `typecheck`, `lint`, `test` y `build` bloquean el merge; `format:check` es informativo. Evita falsos bloqueos por diferencias `CRLF` preexistentes en Windows (nota de SPEC 13) sin perder rigor.
- **Sí:** mantener `npm --prefix frontend run build` como bloqueante. Detecta errores de empaquetado/compilación de producción que `typecheck` no cubre.
- **Sí:** replicar el modelo de permisos del backend (`subagent` de solo lectura + allow-list cerrada). Coherencia operativa y superficie mínima.
- **Sí:** replicar el veredicto y el formato de informe del backend, reemplazando `Migration show` por `Build` y, además, una fila `Format check (informativo)`.
- **Sí:** validar con dry-run sobre `spec-13` y `spec-14`. Son las specs de frontend más recientes y representativas (organizaciones y usuarios/invitaciones).
- **No:** levantar el servidor Vite, el backend o pruebas E2E en el verificador. El alcance es estático + comandos de `package.json`, igual que el verificador de backend respecto de migraciones.

## Riesgos identificados

| Riesgo | Mitigación |
| --- | --- |
| `format:check` falla por diferencias `CRLF` preexistentes en Windows | Se declara informativo/no bloqueante; el informe lo marca como observación y no altera el veredicto. |
| El dry-run sobre `spec-13`/`spec-14` arrastra ruido no relacionado (ramas ya mergeadas, fin de línea) | El veredicto se evalúa sobre el alcance de la SPEC; el ruido preexistente se documenta como limitación en el informe. |
| Duplicación con `accessibility-checker` y `ui-reference-reviewer` | El agente delega explícitamente y solo señala cobertura contractual, sin re-auditar accesibilidad ni visual. |
| `build` escribe artefactos en `frontend/dist/` aunque `edit: false` | Se documenta que el build es una verificación bloqueante; el agente no versiona ni modifica fuentes e informa si se generan artefactos. |
| Confusión con el verificador de backend por nombres parecidos | Nombres y descripciones distintos (`spec-verifier.md` vs `spec-verifier-frontend.md`) y allow-lists de prefijo `backend` vs `frontend`. |

## Lo que NO está en esta spec

- Modificar o unificar `.opencode/agents/spec-verifier.md` (backend).
- Crear `frontend/AGENTS.md`.
- Cambios en `frontend/` o `backend/` (código, tests, configuración, `package.json` o scripts).
- Ejecutar el servidor Vite, el backend o pruebas E2E contra un backend real.
- Reimplementar auditoría de accesibilidad WCAG o comparación visual contra `doc/ui/references/`.
- Instalar dependencias npm nuevas o agregar scripts npm.
