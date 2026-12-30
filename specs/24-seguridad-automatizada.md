# SPEC 24 — Seguridad automatizada

> **Estado:** Implemented
> **Depende de:** SPEC 23
> **Fecha:** 2026-12-27
> **Objetivo:** Incorporar controles automatizados de seguridad en GitHub Actions y Dependabot para proteger las dependencias de producción, analizar el código TypeScript con CodeQL y documentar la protección operativa del repositorio sin modificar el workflow de CI existente.

## Por qué existe esta spec

SPEC 23 implementó `.github/workflows/ci.yml` para validar formato, lint, tipos, compilación y tests de `backend/` y `frontend/`, dejando explícitamente fuera de alcance las auditorías de dependencias, SAST y escaneo de secretos.

Al auditar el estado actual del repositorio se observó que:

- No existen `.github/dependabot.yml`, `.github/workflows/security.yml` ni `.github/workflows/codeql.yml`.
- En `backend/` existen vulnerabilidades reportadas por `npm audit`: `cross-spawn` (`7.0.6`, severidad **critical** en runtime y desarrollo, corregible sin breaking change vía `npm audit fix`), `@nestjs/cli` (`12.0.13`, **high** en desarrollo, fijado a versión exacta), `typescript-eslint` (`8.72.2`, **moderate** en desarrollo, fijado a versión exacta), y `typeorm` (`0.3.31`, **moderate** en runtime junto a `glob` y `minimatch`, cuya actualización automática requiere `typeorm@1.1.4` con breaking change).
- En `frontend/` existen vulnerabilidades reportadas por `npm audit`: `axios` (`1.21.1`, **moderate** en runtime, corregible sin breaking change) y `minimatch` (`11.0.9`, **low** en desarrollo, corregible sin breaking change).
- Ambos `package-lock.json` (`lockfileVersion: 3`) contienen entradas opcionales específicas de plataforma con el campo `"libc"`, sensibles a modificaciones si se ejecutan versiones antiguas de `npm`.

Esta spec define los controles automatizados, la corrección inicial segura de los lockfiles y la documentación operativa requerida en GitHub para un repositorio público.

## Alcance

**Incluido:**

- Corrección inicial sin breaking changes ejecutando `npx npm@11 audit fix` (sin `--force`) en `backend/` y `frontend/` en un commit independiente previo a los workflows (asumiendo que el comando puede devolver código `1` si persisten vulnerabilidades sin parche compatible, siendo el control real `npm audit --omit=dev --audit-level=high` con salida `0`), verificando el diff completo de `package.json`, `package-lock.json` y la preservación de entradas `"libc"`.
- Archivo `.github/dependabot.yml` con actualizaciones semanales para `npm` (`/backend` y `/frontend`, agrupando `minor`/`patch` en `production-dependencies` y `development-dependencies` e ignorando actualizaciones major de `typeorm`) y para `github-actions` (`/`).
- Workflow independiente `.github/workflows/security.yml` ejecutado en `pull_request` (hacia `main`), `push` (a `main`), `schedule` semanal y `workflow_dispatch`, sin filtros de `paths`, con `permissions: contents: read` y dos jobs paralelos llamados `backend-audit` y `frontend-audit`.
- En `backend-audit` y `frontend-audit`: check bloqueante `npm audit --omit=dev --audit-level=high` y auditoría completa informativa ejecutada siempre (`if: always()`) sin hacer fallar el job (`continue-on-error: true`).
- Workflow `.github/workflows/codeql.yml` para `javascript-typescript` con `name: Analyze (${{ matrix.language }})`, `build-mode: none` (suite por defecto implícita sin declarar `queries`), permisos mínimos (`contents: read`, `security-events: write`, `actions: read`) y ejecución en `pull_request` (hacia `main`), `push` (a `main`), `schedule` semanal y `workflow_dispatch`, sin filtros de `paths`.
- Actualización de `README.md` documentando los workflows de seguridad, la política de `npm audit`, el procedimiento ante vulnerabilidades High/Critical sin fix compatible (incluyendo riesgo residual de `overrides`), la diferencia entre workflow en verde y ausencia de alertas abiertas, y las configuraciones operativas manuales en GitHub (Ruleset en `main`, Secret Scanning, Push Protection, Dependabot Alerts y revisión de alertas preexistentes tras el primer análisis de `main`).
- Validación de cierre mediante Pull Request real contra `main` (donde CodeQL analiza el PR y publica resultados en Code Scanning) y checklist operativa posterior al merge (configuración y verificación del Ruleset bloqueando alertas `High` o superiores, revisión de alertas preexistentes tras el primer análisis de `main` y ejecución manual vía `workflow_dispatch` de `security.yml`).

**Fuera de alcance (specs futuras):**

- Modificación de `.github/workflows/ci.yml` o renombre de sus checks `Backend` y `Frontend`.
- Actualización major de `typeorm` (`0.3.31` a `1.x`).
- Actualización manual de dependencias fijadas a versiones exactas en `package.json` (como `@nestjs/cli` y `typescript-eslint`), cuyo mantenimiento queda a cargo de Dependabot.
- Ejecución de `npm audit fix --force` o introducción de breaking changes.
- Pruebas dinámicas de seguridad (DAST) contra entornos desplegados.
- Escaneo de imágenes Docker o contenedores (Trivy, Grype).
- Escáneres de secretos de terceros en CI (Gitleaks, TruffleHog).
- Automatizar la configuración de Rulesets, Secret Scanning, Push Protection y Dependabot Alerts; se activan manualmente después del merge según la checklist operativa.

## Modelo de datos y contratos de configuración

Esta spec no introduce entidades, tablas, migraciones ni cambios en la API ni en el estado del frontend. Reutiliza `.nvmrc` (Node.js 22) y los archivos de dependencias de `backend/` (SPEC 02) y `frontend/` (SPEC 11).

**Archivos nuevos y modificados:**

- `backend/package-lock.json` y `frontend/package-lock.json` (modificados en commit previo aislado):
  - Actualizados únicamente vía `npx npm@11 audit fix` (sin `--force`). Este comando puede finalizar con código de salida `1` si subsisten vulnerabilidades sin corrección compatible en `devDependencies` o en rangos major (como `typeorm` `0.3.x`); el control de aceptación es que `npm audit --omit=dev --audit-level=high` devuelva código `0`.
  - `backend/package.json` y `frontend/package.json` permanecen sin cambios de versiones fijadas manualmente (`@nestjs/cli`, `typescript-eslint`, `typeorm` intactos).
  - Las entradas opcionales específicas de plataforma (`"libc"`) en ambos `package-lock.json` permanecen sin alteraciones accidentales.
- `.github/dependabot.yml` (nuevo):
  - `version: 2`.
  - Tres entradas en `updates`:
    1. `package-ecosystem: "npm"`, `directory: "/backend"`, `schedule.interval: "weekly"`, `schedule.day: "monday"`, `open-pull-requests-limit: 5`:
       - `groups`:
         - `production-dependencies`: `dependency-type: "production"`, `update-types: ["minor", "patch"]`.
         - `development-dependencies`: `dependency-type: "development"`, `update-types: ["minor", "patch"]`.
       - `ignore`: `dependency-name: "typeorm"`, `update-types: ["version-update:semver-major"]`.
    2. `package-ecosystem: "npm"`, `directory: "/frontend"`, `schedule.interval: "weekly"`, `schedule.day: "monday"`, `open-pull-requests-limit: 5`:
       - `groups`:
         - `production-dependencies`: `dependency-type: "production"`, `update-types: ["minor", "patch"]`.
         - `development-dependencies`: `dependency-type: "development"`, `update-types: ["minor", "patch"]`.
    3. `package-ecosystem: "github-actions"`, `directory: "/"`, `schedule.interval: "weekly"`, `schedule.day: "monday"`, `open-pull-requests-limit: 5`:
       - `groups`: `actions-minor-patch` con `update-types: ["minor", "patch"]`.
- `.github/workflows/security.yml` (nuevo):
  - `name: Security`
  - `on`: `pull_request` (ramas: `main`), `push` (ramas: `main`), `schedule` (`cron: "0 3 * * 1"` — lunes 03:00 UTC) y `workflow_dispatch`, sin filtros de `paths` y sin `pull_request_target`.
  - `permissions`: `contents: read`.
  - `concurrency`: grupo `${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}`, `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`.
  - Todas las GitHub Actions referenciadas por versión mayor (`actions/checkout@v4`, `actions/setup-node@v4`).
- `.github/workflows/codeql.yml` (nuevo):
  - `name: CodeQL`
  - `on`: `pull_request` (ramas: `main`), `push` (ramas: `main`), `schedule` (`cron: "0 4 * * 1"` — lunes 04:00 UTC) y `workflow_dispatch`, sin filtros de `paths` y sin `pull_request_target`.
  - `permissions`:
    - `contents: read`
    - `security-events: write`
    - `actions: read`
  - `concurrency`: grupo `${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}`, `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`.
  - Job `analyze` con `name: Analyze (${{ matrix.language }})` en `ubuntu-latest`, matriz `language: [javascript-typescript]`, `actions/checkout@v4`, `github/codeql-action/init@v4` (`languages: ${{ matrix.language }}`, `build-mode: none`, sin declarar `queries` para usar la suite por defecto) y `github/codeql-action/analyze@v4` (`category: "/language:${{ matrix.language }}"`).
- `.github/workflows/ci.yml`:
  - **Sin modificaciones.** Conserva exactamente los checks `Backend` y `Frontend` definidos en SPEC 23.
- `README.md` (modificado):
  - Nueva sección de seguridad automatizada con todos los lineamientos operativos y de respuesta a vulnerabilidades.

**Detalle de jobs en `.github/workflows/security.yml`:**

Los jobs `backend-audit` y `frontend-audit` son independientes (no declaran `needs:` entre sí) y se ejecutan en paralelo sobre `ubuntu-latest`.

| Job | Directorio de trabajo | Setup | Paso bloqueante | Paso informativo |
| --- | --- | --- | --- | --- |
| `backend-audit` | `backend` | `actions/checkout@v4`, `actions/setup-node@v4` (`.nvmrc`, caché `npm`, `backend/package-lock.json`), `npm ci` | `npm audit --omit=dev --audit-level=high` | `npm audit --audit-level=moderate` (`if: always()`, `continue-on-error: true`) |
| `frontend-audit` | `frontend` | `actions/checkout@v4`, `actions/setup-node@v4` (`.nvmrc`, caché `npm`, `frontend/package-lock.json`), `npm ci` | `npm audit --omit=dev --audit-level=high` | `npm audit --audit-level=moderate` (`if: always()`, `continue-on-error: true`) |

**Documentación operativa obligatoria en `README.md`:**

1. **Workflows y Dependabot:** descripción de `.github/workflows/security.yml`, `.github/workflows/codeql.yml` y `.github/dependabot.yml` (incluyendo la exclusión de major bumps de `typeorm`).
2. **Diferencia entre workflow en verde y ausencia de alertas:** aclarar explícitamente que:
   - `security.yml` en verde garantiza ausencia de vulnerabilidades `High` o `Critical` en dependencias de producción (`--omit=dev`), pero pueden existir vulnerabilidades `Moderate`/`Low` o en `devDependencies` visibles en el paso informativo.
   - `codeql.yml` en verde garantiza que el análisis estático finalizó y subió el SARIF a GitHub Code Scanning; la existencia o bloqueo por alertas abiertas se evalúa en la pestaña *Security* y mediante la regla de Code Scanning del Ruleset.
3. **Actuación ante vulnerabilidad `High` o `Critical` sin actualización compatible disponible:**
   - Verificar alcance real y explotabilidad en NexoIT (¿se ejecuta la función afectada en producción o es transitiva inalcanzable?).
   - Evaluar mitigación mediante `overrides` en `package.json` únicamente si no introduce incompatibilidades ni breaking changes, validando con `npm ci` y la suite completa de CI.
   - **Riesgo residual de `overrides`:** forzar una dependencia transitiva fuera del rango declarado por el paquete padre puede provocar incompatibilidades de API o fallos sutiles en runtime no cubiertos por tests, además de dejar fijada una versión obsoleta en `package.json` si no se retira tras actualizar el paquete raíz; por ello debe aplicarse solo como mitigación temporal documentada y revisada hasta contar con un parche oficial compatible.
   - Si no existe parche compatible sin breaking change (p. ej. cambio major), documentar un análisis de riesgo y plan de migración en una spec o issue acotado, sin usar `npm audit fix --force` ni desactivar globalmente el check.
4. **Configuración manual en GitHub (*Repository Settings*):**
   - **Ruleset sobre `main`:**
     - Exigir status checks aprobados antes del merge: `Backend`, `Frontend` (de `ci.yml`), `backend-audit`, `frontend-audit` (de `security.yml`) y `Analyze (javascript-typescript)` (de `codeql.yml`).
     - Habilitar la regla de **Code Scanning results** exigiendo resultados de **CodeQL** y configurando el bloqueo de alertas con severidad **High o superior** (High y Critical) introducidas en el PR.
     - Documentar que las alertas preexistentes detectadas tras el primer análisis de `main` se revisan por separado: se corrigen en un cambio aparte o se descartan con motivo documentado en GitHub Code Scanning.
   - **Code Security (*Settings -> Code security*):**
     - Habilitar **Secret scanning** y **Push protection** (disponibles sin costo en repositorios públicos para bloquear pushes con tokens/credenciales conocidas).
     - Habilitar **Dependabot alerts** (y opcionalmente **Dependabot security updates**).
     - **No** habilitar **CodeQL Default setup** mientras exista `.github/workflows/codeql.yml` (ambos modos son excluyentes y generan conflicto de resultados).

## Plan de implementación

Cada paso deja el repositorio en un estado funcional, consistente y verificable de forma independiente.

1. **Commit 1 — Corrección segura de vulnerabilidades en lockfiles (`npx npm@11 audit fix`):**
   - Ejecutar `npx npm@11 audit fix` (sin `--force`) dentro de `backend/` y `frontend/` (el comando puede devolver código `1` si persisten vulnerabilidades restantes sin parche compatible, como `typeorm` `0.3.x` o `devDependencies` fijadas a versión exacta).
   - Inspeccionar `git diff` completo de `backend/package.json`, `backend/package-lock.json`, `frontend/package.json` y `frontend/package-lock.json` para verificar que:
     - No se modificaron versiones exactas fijadas en `package.json` (`@nestjs/cli`, `typescript-eslint`, `typeorm`).
     - No se introdujeron breaking changes ni actualizaciones major de `typeorm`.
     - No se eliminaron ni corrompieron dependencias opcionales específicas de plataforma ni entradas `"libc"` en los `package-lock.json`.
   - Confirmar que el control bloqueante `npm audit --omit=dev --audit-level=high` termina con código `0` en `backend/` y `frontend/`, y verificar `npm ci` + checks locales de ambos subproyectos.
   - Registrar estos cambios en un commit independiente previo a los workflows.
2. **Commit 2 — Configuración de Dependabot, workflows de seguridad y documentación:**
   - Crear `.github/dependabot.yml` con las reglas de `npm` (`/backend`, `/frontend`), `github-actions` (`/`), agrupación `minor`/`patch` por tipo (`production` / `development`) e `ignore` de major updates para `typeorm`.
   - Crear `.github/workflows/security.yml` con `permissions: contents: read`, triggers (`pull_request`, `push`, `schedule`, `workflow_dispatch`), `concurrency`, y jobs paralelos `backend-audit` y `frontend-audit` (bloqueante `--omit=dev --audit-level=high` + informativo completo).
   - Crear `.github/workflows/codeql.yml` con job `analyze` (`name: Analyze (${{ matrix.language }})`) para `javascript-typescript`, `build-mode: none` (sin declarar `queries`, usando la suite por defecto), permisos mínimos y triggers (`pull_request`, `push`, `schedule`, `workflow_dispatch`).
   - Confirmar con `git diff` que `.github/workflows/ci.yml` no tiene modificaciones.
   - Actualizar `README.md` con la documentación completa de seguridad automatizada, política de `npm audit`, procedimiento ante vulnerabilidades sin fix compatible (incluyendo riesgo residual de `overrides`) y guía manual de Ruleset, Secret Scanning, Push Protection, Dependabot Alerts y revisión de alertas preexistentes.
3. **Validación en PR real contra `main`:**
   - Abrir Pull Request contra `main` con ambos commits.
   - Confirmar que en el PR terminan en verde `Backend` y `Frontend` (de `ci.yml`, ejecutando `npm ci`), `backend-audit` y `frontend-audit` (de `security.yml`) y `Analyze (javascript-typescript)` (`codeql.yml`).
   - Confirmar únicamente que CodeQL analiza el PR y publica sus resultados en GitHub Code Scanning.
4. **Verificación y checklist operativa posterior al merge:**
   - Configurar en GitHub el Ruleset sobre `main` exigiendo los status checks requeridos (`Backend`, `Frontend`, `backend-audit`, `frontend-audit`, `Analyze (javascript-typescript)`) y la regla de Code Scanning con resultados de CodeQL y bloqueo de alertas `High` o superiores, verificando su activación operativa.
   - Configurar/verificar manualmente Secret Scanning, Push Protection y Dependabot Alerts según `README.md`.
   - Tras el primer análisis de CodeQL sobre `main`, revisar las alertas preexistentes: corregirlas en un cambio aparte o descartarlas con motivo documentado en GitHub Code Scanning.
   - Ejecutar manualmente `.github/workflows/security.yml` mediante `workflow_dispatch` sobre `main` y confirmar que finaliza en verde.

## Criterios de aceptación

- [x] Existe un commit independiente previo a los workflows generado con `npx npm@11 audit fix` (sin `--force`) en `backend/` y `frontend/` (aceptando que `audit fix` pueda salir con código `1` por vulnerabilidades restantes sin parche compatible).
- [x] Las dependencias fijadas a versiones exactas (`@nestjs/cli`, `typescript-eslint`, `typeorm`) no fueron actualizadas manualmente ni sufrieron breaking changes, y las entradas `"libc"` en ambos `package-lock.json` no fueron alteradas accidentalmente.
- [x] El control `npm audit --omit=dev --audit-level=high` termina con código de salida `0` tanto en `backend/` como en `frontend/`.
- [x] `.github/workflows/ci.yml` permanece sin modificaciones y sus checks `Backend` y `Frontend` conservan sus nombres y comportamiento con `npm ci` en verde sobre el PR.
- [x] Existe `.github/dependabot.yml` configurado para `npm` (`/backend` y `/frontend`, semanal, agrupación `minor`/`patch` en producción y desarrollo, ignorando major updates de `typeorm`) y `github-actions` (`/`).
- [x] Existe `.github/workflows/security.yml` sin filtros `paths`, sin `pull_request_target`, con `permissions: contents: read`, triggers `pull_request` (`main`), `push` (`main`), `schedule` semanal y `workflow_dispatch`, y jobs paralelos `backend-audit` y `frontend-audit`.
- [x] En `security.yml`, ambos jobs ejecutan `npm audit --omit=dev --audit-level=high` como paso bloqueante y la auditoría completa como paso informativo con `if: always()` y `continue-on-error: true`.
- [x] Existe `.github/workflows/codeql.yml` sin filtros `paths`, sin `pull_request_target`, con permisos mínimos (`contents: read`, `security-events: write`, `actions: read`), job `analyze` con `name: Analyze (${{ matrix.language }})`, lenguaje `javascript-typescript`, `build-mode: none` (sin declarar `queries`), `github/codeql-action/*@v4`, y triggers `pull_request` (`main`), `push` (`main`), `schedule` semanal y `workflow_dispatch`.
- [x] Todas las actions en los nuevos workflows están referenciadas por versión mayor (`@v4`).
- [x] `README.md` documenta los workflows de seguridad, la política de `npm audit`, la diferencia entre workflow en verde y ausencia de alertas abiertas, el procedimiento ante vulnerabilidades `High`/`Critical` sin parche compatible (incluyendo el riesgo residual de `overrides`), la regla del Ruleset sobre `main` que exige resultados de CodeQL y bloquea alertas de severidad `High` o superiores, y la configuración manual de Secret Scanning, Push Protection y Dependabot Alerts.
- [x] Sobre un PR real contra `main`, pasan en verde `Backend`, `Frontend`, `backend-audit`, `frontend-audit` y `Analyze (javascript-typescript)`, y CodeQL analiza el PR y publica sus resultados en GitHub Code Scanning.
- [x] Como checklist operativa posterior al merge a `main`, se configura y verifica en el Ruleset de `main` el bloqueo de alertas de CodeQL de severidad `High` o superiores (junto con los status checks requeridos), Secret Scanning, Push Protection y Dependabot Alerts.
- [x] Tras el primer análisis de CodeQL sobre `main`, las alertas preexistentes se revisan para corregirlas en un cambio aparte o descartarlas con motivo documentado.
- [x] Después del merge a `main`, la ejecución manual (`workflow_dispatch`) de `security.yml` finaliza en verde.

## Decisiones tomadas y descartadas

- **Sí:** Workflow independiente `.github/workflows/security.yml` con jobs `backend-audit` y `frontend-audit`. **Motivo:** preserva intacto el contrato de SPEC 23 en `ci.yml`, evita mezclar fallos de red/advisories de `npm` con regresiones de código/tests y permite ejecución semanal vía `schedule` y manual vía `workflow_dispatch`.
- **No:** Agregar `npm audit` dentro de `ci.yml` o modificar sus checks `Backend` / `Frontend`. **Motivo:** altera SPEC 23 y acopla la estabilidad del CI de código a cambios externos en la base de advisories de npm.
- **Sí:** Bloquear en `npm audit --omit=dev --audit-level=high` y mantener la auditoría completa como informativa (`if: always()`, `continue-on-error: true`). **Motivo:** protege las dependencias desplegadas en producción frente a severidades `High` y `Critical` sin paralizar PRs por `devDependencies` o por `typeorm@0.3.31` (`moderate` con único fix major a `1.1.4`).
- **No:** Usar `npm audit fix --force` o bloquear `moderate` en CI. **Motivo:** introduciría breaking changes no planificados (como `typeorm@1.1.4`) fuera del alcance de esta spec.
- **Sí:** Ejecutar `npx npm@11 audit fix` en un commit separado previo y revisar el diff de `package-lock.json` (incluyendo entradas `"libc"`), validando el cierre mediante `npm audit --omit=dev --audit-level=high` en `0`. **Motivo:** garantiza compatibilidad con `lockfileVersion: 3`, evita fallar el flujo por el código `1` de `audit fix` ante vulnerabilidades restantes no bloqueantes y separa cambios de lockfiles de los workflows.
- **Sí:** Dejar `@nestjs/cli` y `typescript-eslint` sin actualizar manualmente y delegar su mantenimiento a Dependabot con agrupación `minor`/`patch` separada por `production` y `development`. **Motivo:** mantiene limpia la trazabilidad de actualizaciones y evita PRs ruidosos mezclando runtime y tooling.
- **Sí:** CodeQL con job `analyze` (`name: Analyze (${{ matrix.language }})`), `build-mode: none` y sin declarar `queries` (suite por defecto implícita) mediante `.github/workflows/codeql.yml` usando `@v4`. **Motivo:** `javascript-typescript` no requiere paso de compilación para CodeQL, `@v4` usa el runtime soportado (Node 24), el nombre explícito permite referenciar `Analyze (javascript-typescript)` en el Ruleset y la suite por defecto evita ruido inicial antes de evaluar reglas adicionales.
- **No:** Usar `pull_request_target` o habilitar CodeQL Default Setup junto a `codeql.yml`. **Motivo:** `pull_request_target` amplía innecesariamente la superficie de riesgo en PRs externos y Default Setup entra en conflicto con workflows personalizados.

## Riesgos identificados

| Riesgo | Mitigación |
| --- | --- |
| Publicación de un nuevo advisory `High` o `Critical` en producción sin parche compatible que bloquee PRs | Documentar el protocolo de análisis de explotabilidad, evaluación temporal de `overrides` junto con su riesgo residual y manejo de excepciones acotadas en `README.md`, sin usar `--force`. |
| Corrupción o pérdida de entradas `"libc"` en `package-lock.json` al correr `audit fix` con versiones previas de `npm` | Exigir `npx npm@11 audit fix` y revisar explícitamente el `git diff` de ambos `package-lock.json` buscando cambios en campos `"libc"` o dependencias opcionales de plataforma. |
| Conflicto entre `.github/workflows/codeql.yml` y CodeQL Default Setup en GitHub | Documentar explícitamente en `README.md` que CodeQL Default Setup debe permanecer desactivado en *Repository Settings*. |
| Aparición de alertas preexistentes en CodeQL al activar el análisis sobre el repositorio | Usar la suite por defecto sin declarar `queries`; el Ruleset bloquea alertas `High` o superiores del PR, y las alertas preexistentes detectadas tras el primer análisis de `main` se revisan por separado para corregirlas en un cambio aparte o descartarlas con motivo. |
| Desincronización del check requerido en Ruleset si algún workflow filtrara por `paths` | Prohibir filtros `paths` en `security.yml` y `codeql.yml` para que siempre reporten estado en cada PR hacia `main`. |

## Qué **no** está en esta spec

- Modificaciones a `.github/workflows/ci.yml` o a los nombres de checks de SPEC 23.
- Migración major de `typeorm` a `1.x`.
- Actualización manual de `@nestjs/cli`, `typescript-eslint` u otras dependencias fijadas a versiones exactas.
- Ejecución de `npm audit fix --force`.
- Pruebas DAST, escaneo de imágenes Docker o escáneres de secretos de terceros en CI.
- Ejecución automática de configuraciones manuales en la interfaz web de GitHub.
