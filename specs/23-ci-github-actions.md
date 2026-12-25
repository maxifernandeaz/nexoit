# SPEC 23 — CI en GitHub Actions para backend y frontend

> **Estado:** Approved
> **Depende de:** SPEC 02, SPEC 03, SPEC 11
> **Fecha:** 2026-12-25
> **Objetivo:** Ejecutar automáticamente en GitHub Actions todas las validaciones bloqueantes de `backend` y `frontend` sobre Node.js 22 y PostgreSQL 17 en cada PR, push a `main` y ejecución manual.

## Por qué existe esta spec

El repositorio cuenta con scripts de formateo, lint, chequeo de tipos, compilación, tests unitarios y tests E2E en `backend/` y `frontend/`, pero hoy no existe ningún workflow de integración continua en `.github/workflows/` ni un archivo `.gitattributes` en la raíz del repositorio.

Además, `npm run format:check` falla actualmente en ambos proyectos (y `frontend/.prettierrc.json` tiene `"endOfLine": "auto"`), por lo que habilitar CI requiere normalizar primero los fines de línea y el formato en un commit aislado sin cambios de lógica.

## Alcance

**Incluido:**

- Archivo `.gitattributes` en la raíz del repositorio con `* text=auto eol=lf`.
- Eliminación de `"endOfLine": "auto"` en `frontend/.prettierrc.json` para alinear el formato con Prettier (`lf`) y `.gitattributes`.
- Commit propio de normalización y formateo con Prettier (`npm run format`) en `backend/` y `frontend/`, revisando el diff completo para evitar cambios de lógica, modificaciones innecesarias de documentación y archivos generados.
- Workflow `.github/workflows/ci.yml` disparado en `pull_request` (hacia `main`), `push` a `main` y `workflow_dispatch`, sin filtros de `paths`.
- Permisos mínimos en el workflow: `contents: read`.
- Control de concurrencia (`concurrency`) para cancelar corridas obsoletas en PRs sin cancelar las corridas de `main`.
- Dos jobs independientes y en paralelo (sin `needs` entre sí): `backend` (con servicio `postgres:17-alpine`) y `frontend`, usando Node.js 22 desde `.nvmrc` y caché de `npm`.
- Checks bloqueantes en `backend`: `format:check`, `lint`, `typecheck`, `build`, `test`, `db:test:setup` y `test:e2e`.
- Checks bloqueantes en `frontend`: `format:check`, `lint`, `typecheck`, `build` y `test`.
- Variables de entorno no sensibles definidas en el `env:` de los steps `db:test:setup` y `test:e2e` del job `backend`.
- Actualización de `README.md` documentando el workflow de CI y las reglas de formateo/EOL.
- Verificación de cierre con una corrida real en verde del workflow sobre un Pull Request contra `main`.

**Fuera de alcance (specs futuras):**

- Construcción o publicación de imágenes Docker de la aplicación (`backend` / `frontend`).
- Despliegue continuo (CD) a entornos de staging o producción.
- Pruebas E2E de navegador (Playwright / Cypress).
- Verificación de drift de OpenAPI (`api:types`).
- Auditorías de seguridad (`npm audit`, SAST, escaneo de dependencias o secretos).
- Recolección o umbrales de cobertura de tests (`test:cov`).
- Configuración manual de branch protection rules en la interfaz de GitHub (se documenta como recomendación opcional, fuera de código).

## Modelo de datos y contratos de configuración

Esta spec no introduce entidades, tablas, migraciones ni cambios en la API ni en el estado del frontend. Reutiliza el modelo de datos y los scripts existentes en `backend/` (SPEC 02, SPEC 03) y `frontend/` (SPEC 11).

**Archivos nuevos y modificados:**

- `.gitattributes` (nuevo en la raíz):
  - Contenido: `* text=auto eol=lf`.
  - `backend/.gitattributes` se conserva sin cambios.
- `frontend/.prettierrc.json` (modificado):
  - Se elimina `"endOfLine": "auto"`, quedando únicamente `"singleQuote": true` y `"trailingComma": "all"`, igual que `.prettierrc.json` de la raíz.
- `.github/workflows/ci.yml` (nuevo):
  - `on`: `pull_request` (rama destino `main`), `push` (rama `main`) y `workflow_dispatch`.
  - `permissions`: `contents: read`.
  - `concurrency`: grupo por workflow y ref (`${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}`) con `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`.
  - Runner: `ubuntu-latest`.
  - Checkout y Node.js: `actions/checkout@v4` y `actions/setup-node@v4` con `node-version-file: .nvmrc`, `cache: npm` y `cache-dependency-path` apuntando al `package-lock.json` de cada subproyecto (`backend/package-lock.json` y `frontend/package-lock.json`).
  - Timeouts: no se configuran `timeout-minutes` preventivos; se utilizan los valores por defecto de GitHub Actions y solo se ajustarán si alguna ejecución real falla por tiempo en CI.
- `README.md` (modificado):
  - Se agrega una sección explicando el workflow de CI, sus triggers, los checks ejecutados y la convención de fines de línea `LF`.

**Detalle de jobs en `.github/workflows/ci.yml`:**

Los jobs `backend` y `frontend` son independientes (no declaran `needs:` entre sí) y se ejecutan en paralelo en runners `ubuntu-latest` separados.

| Job | Servicios | Instalación | Pasos bloqueantes (en orden) |
| --- | --- | --- | --- |
| `backend` | `postgres:17-alpine` (`POSTGRES_USER: nexoit`, `POSTGRES_PASSWORD: nexoit_dev`, `POSTGRES_DB: nexoit`, puerto `5432:5432`, healthcheck con `pg_isready`) | `npm ci` (`working-directory: backend`) | `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm run test`, `npm run db:test:setup`, `npm run test:e2e` |
| `frontend` | Ninguno | `npm ci` (`working-directory: frontend`) | `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm run test` |

**Ubicación y carga de variables de entorno en el job `backend`:**

Las variables se declaran inline exclusivamente en la clave `env:` de los steps `db:test:setup` y `test:e2e` dentro de `jobs.backend.steps` en `.github/workflows/ci.yml` (no en un archivo `backend/.env` ni a nivel global de `jobs.backend.env`):

- `DATABASE_URL`: `postgresql://nexoit:nexoit_dev@localhost:5432/nexoit`
- `TEST_DATABASE_URL`: `postgresql://nexoit:nexoit_dev@localhost:5432/nexoit_test`
- `JWT_ACCESS_SECRET`: secreto de prueba no sensible de al menos 32 bytes UTF-8 definido inline en el workflow (ej. `ci_test_secret_min_32_bytes_nexoit_2026!`)
- `CORS_ORIGIN`: `http://localhost:5173`
- `THROTTLING_ENABLED`: `false`

Al definirse en el `env:` de cada step, GitHub Actions las exporta al entorno antes de iniciar `npm run`, garantizando que estén disponibles en `process.env` desde el arranque de los procesos que las consumen:

- En `db:test:setup`: `node scripts/setup-test-db.mjs` las lee al iniciar (su `dotenv.config({ override: false })` respeta el entorno ya cargado sin requerir `backend/.env`) y propaga `DATABASE_URL` con el valor de `TEST_DATABASE_URL` al subproceso `npm run migration:run` (`src/database/data-source.ts`).
- En `test:e2e`: `vitest` ejecuta `test/helpers/setup-env.ts` antes de cargar los tests y `AppModule` (igualmente con `override: false`), validando `TEST_DATABASE_URL` y `DATABASE_URL` y dejando listas `JWT_ACCESS_SECRET`, `CORS_ORIGIN` y `THROTTLING_ENABLED`.
- En `npm run test`: el paso corre sin `env:` inyectado para mantener el aislamiento de los tests unitarios.

## Plan de implementación

Cada paso deja el repositorio en un estado funcional y verificable de forma independiente.

1. **Normalización de fines de línea y formateo base (commit propio, sin cambios de lógica):**
   - Crear `.gitattributes` en la raíz con `* text=auto eol=lf`.
   - Eliminar `"endOfLine": "auto"` de `frontend/.prettierrc.json`.
   - Ejecutar `npm run format` en `backend/` y `frontend/`.
   - Verificar localmente `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build` y `npm run test` en ambos proyectos.
   - Revisar `git status` y el `git diff` completo de ambos proyectos (`backend/`, `frontend/` y raíz) para confirmar que no hay cambios de lógica, modificaciones innecesarias de documentación (como `README.md` o `specs/`) ni archivos generados o ignorados (`dist/`, `coverage/`, `frontend/src/api/generated/openapi.ts`, `package-lock.json`).
   - Registrar este paso en un commit exclusivo de formateo y normalización.
2. **Creación del workflow de CI:**
   - Crear `.github/workflows/ci.yml` con triggers (`pull_request` a `main`, `push` a `main`, `workflow_dispatch`), `permissions: contents: read`, `concurrency` y los jobs independientes en paralelo `backend` y `frontend` (sin `needs:` entre sí) según el contrato definido.
3. **Documentación en `README.md`:**
   - Agregar la sección de Integración Continua (CI) en `README.md` describiendo triggers, checks de `backend` y `frontend`, uso de `.nvmrc` / PostgreSQL 17 y convención `LF` con `.gitattributes`.
4. **Validación en PR real contra `main`:**
   - Abrir un Pull Request real en GitHub apuntando a `main` con los commits de la rama de implementación.
   - Confirmar que los jobs `backend` y `frontend` se ejecutan en GitHub Actions y finalizan en verde sin fallos ni skips.

## Criterios de aceptación

- [ ] Existe `.gitattributes` en la raíz del repositorio con `* text=auto eol=lf`.
- [ ] `frontend/.prettierrc.json` no contiene `"endOfLine": "auto"` y coincide con el formato `LF` del proyecto.
- [ ] El commit de formateo de `backend/` y `frontend/` es exclusivo para normalización y formateo, y la revisión de su `git diff` completo confirma ausencia de cambios de lógica, modificaciones innecesarias de documentación y archivos generados.
- [ ] `npm run format:check` pasa con código `0` tanto en `backend/` como en `frontend/`.
- [ ] Existe `.github/workflows/ci.yml` con `permissions: contents: read`.
- [ ] El workflow se dispara en `pull_request` hacia `main`, `push` a `main` y `workflow_dispatch`, sin filtros de `paths`.
- [ ] El workflow configura `concurrency` cancelando corridas previas en `pull_request` sin cancelar corridas en `main`.
- [ ] Los jobs `backend` y `frontend` son independientes (sin `needs:` entre sí), se ejecutan en paralelo sobre `ubuntu-latest`, usan Node.js 22 vía `.nvmrc` y caché de `npm` con `cache-dependency-path` específico de cada subproyecto.
- [ ] El job `backend` levanta un servicio `postgres:17-alpine` con healthcheck `pg_isready`, define las variables de entorno requeridas en el `env:` de los steps `db:test:setup` y `test:e2e` (disponibles desde el inicio de cada proceso sin depender de `backend/.env`), y ejecuta de forma bloqueante `npm ci`, `format:check`, `lint`, `typecheck`, `build`, `test`, `db:test:setup` y `test:e2e`.
- [ ] El paso `npm run db:test:setup` en CI valida `DATABASE_URL` y `TEST_DATABASE_URL`, crea la base de datos `nexoit_test` en PostgreSQL 17 y aplica correctamente todas las migraciones (`npm run migration:run`) antes de ejecutar `npm run test:e2e`.
- [ ] El job `frontend` ejecuta de forma bloqueante `npm ci`, `format:check`, `lint`, `typecheck`, `build` y `test`.
- [ ] Ningún job define `timeout-minutes` preventivos (se usan los defaults de GitHub Actions salvo que fallen en CI).
- [ ] `README.md` documenta el workflow de CI y la convención de fines de línea.
- [ ] El workflow `.github/workflows/ci.yml` termina en verde en ambos jobs (`backend` y `frontend`) sobre un Pull Request real contra `main`.

## Decisiones tomadas y descartadas

- **Sí:** Dos jobs en paralelo (`backend` y `frontend`). **Motivo:** reduce el tiempo total de feedback y evita instalar dependencias o levantar PostgreSQL 17 para los checks del `frontend`.
- **No:** Un único job secuencial o tres jobs separando static checks de tests. **Motivo:** un solo job es más lento y mezclar pasos de ambos subproyectos acopla el feedback; tres jobs agregan overhead de `actions/checkout` y `npm ci` innecesario para el tamaño actual del repo.
- **Sí:** Sin filtro de `paths` en `pull_request` ni `push`. **Motivo:** garantiza que `backend` y `frontend` reporten estado siempre, condición necesaria para usar ambos checks como requeridos en `main` sin PRs bloqueados en estado pendiente.
- **No:** Filtro de `paths` por carpeta. **Motivo:** ante cambios en la raíz (`.prettierrc.json`, `.nvmrc`, `.gitattributes`, `.github/workflows/ci.yml`) o configuración compartida, podría omitir checks o romper status checks requeridos.
- **Sí:** Agregar `.gitattributes` en la raíz con `* text=auto eol=lf` y quitar `"endOfLine": "auto"` de `frontend/.prettierrc.json`. **Motivo:** evita falsos positivos de `format:check` entre Windows (`CRLF`) y Linux (`LF` en CI).
- **No:** Mantener `"endOfLine": "auto"` en `frontend/.prettierrc.json`. **Motivo:** permite que archivos editados en Windows entren con `CRLF` y queden inconsistentes respecto de `.gitattributes` y `backend/`.
- **Sí:** Usar `npm run db:test:setup` + `npm run test:e2e` con variables inline de prueba no sensibles. **Motivo:** reutiliza las validaciones fail-fast y el flujo oficial de migraciones sobre `nexoit_test` ya definidos en `backend/scripts/setup-test-db.mjs` (SPEC 02/03), sin requerir Secrets en el repositorio.
- **No:** Guardar credenciales dummy de CI en GitHub Secrets/Variables o correr `migration:run` manualmente. **Motivo:** añade configuración externa innecesaria para datos efímeros de un contenedor Postgres descartable y duplicaría la lógica de `setup-test-db.mjs`.
- **Sí:** Mantener los timeouts por defecto de GitHub Actions. **Motivo:** evita cortar corridas válidas por estimaciones arbitrarias; solo se ajustarán si en la práctica algún job falla o se cuelga en CI.

## Riesgos identificados

| Riesgo | Mitigación |
| --- | --- |
| Archivos ya indexados en Git con `CRLF` tras agregar `.gitattributes` | El primer commit ejecuta `npm run format` sobre ambos subproyectos y normaliza los finales de línea en el índice antes de activar el workflow. |
| Race condition entre inicio del job `backend` y disponibilidad de PostgreSQL 17 | Configurar `options` con healthcheck `pg_isready` en el servicio `postgres:17-alpine` para que GitHub Actions espere a que la base acepte conexiones antes de ejecutar los steps. |
| Fallos de `setup-test-db.mjs` o `setup-env.ts` por variables faltantes o iguales | Definir explícitamente `DATABASE_URL` (`.../nexoit`), `TEST_DATABASE_URL` (`.../nexoit_test`), `JWT_ACCESS_SECRET` (>= 32 bytes), `CORS_ORIGIN` y `THROTTLING_ENABLED=false` en la clave `env:` de los steps `db:test:setup` y `test:e2e` para que estén cargadas desde el arranque de cada proceso sin requerir `backend/.env`. |
| Inestabilidad en `test:e2e` si Vitest ejecuta archivos en paralelo | `backend/vitest.config.e2e.ts` ya fija `fileParallelism: false`, garantizando ejecución secuencial contra `nexoit_test`. |

## Qué **no** está en esta spec

- Dockerización (`Dockerfile` / build de imágenes) de `backend` o `frontend`.
- Despliegue automático o publicación de artefactos.
- Tests E2E de navegador (Playwright / Cypress).
- Chequeo de drift de tipos OpenAPI (`api:types`).
- Auditorías de seguridad (`npm audit`, escaneo de vulnerabilidades o secretos).
- Reporte o umbrales mínimos de cobertura de código (`test:cov`).
- Reglas de branch protection configuradas manualmente en GitHub.
