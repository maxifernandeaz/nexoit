# NexoIT

NexoIT es una plataforma SaaS multi-tenant para proveedores de servicios gestionados (MSP). Permite administrar de forma centralizada y segura el inventario IT, los tickets de soporte, los usuarios y el mantenimiento de múltiples empresas clientes, manteniendo el aislamiento entre organizaciones.

## Stack

- **Backend:** NestJS 12 (ESM) con TypeScript estricto.
- **Persistencia:** PostgreSQL 17 mediante TypeORM 0.3 y el driver `pg`.
- **Base de datos local:** Docker Compose con un único servicio PostgreSQL y volumen persistente.
- **Calidad y pruebas:** ESLint, Prettier y Vitest + Supertest.
- **Documentación de API:** Swagger en `/api/docs`.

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

2. Levantar PostgreSQL:

   ```bash
   docker compose up -d
   ```

3. Instalar dependencias del backend:

   ```bash
   cd backend
   npm install
   ```

4. Aplicar las migraciones:

   ```bash
   npm run migration:run
   ```

5. Arrancar el backend en modo desarrollo:

   ```bash
   npm run start:dev
   ```

El backend queda disponible en `http://localhost:3000`, la salud en `http://localhost:3000/api/health` y Swagger en `http://localhost:3000/api/docs`.

## Comandos básicos

Todos los comandos del backend se ejecutan desde `backend/`.

| Comando | Descripción |
| --- | --- |
| `npm run start:dev` | Arranca el backend con recarga automática. |
| `npm run build` | Compila el backend. |
| `npm run typecheck` | Verifica los tipos con `tsc --noEmit`. |
| `npm run lint` | Ejecuta ESLint. |
| `npm test` | Ejecuta las pruebas unitarias. |
| `npm run test:e2e` | Ejecuta las pruebas e2e contra PostgreSQL. |
| `npm run migration:run` | Aplica las migraciones pendientes. |
| `npm run migration:show` | Muestra el estado de las migraciones. |
| `npm run migration:revert` | Revierte la última migración aplicada. |

## Health check

`GET /api/health` es público y comprueba la conectividad con PostgreSQL:

- `200 OK`: `{ "status": "ok", "database": "connected", "timestamp": "ISOString" }`
- `503 Service Unavailable`: `{ "status": "error", "database": "disconnected", "timestamp": "ISOString" }`

## Notas

- `docker compose down -v` elimina el volumen y, por tanto, los datos locales.
- Los archivos `.env` reales no se versionan; solo los `.env.example`.
- Las migraciones son la única vía de creación y evolución del esquema; no se usa `synchronize`.
