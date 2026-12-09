# AGENTS.md — NexoIT

## 1. Contexto y visión del proyecto

NexoIT es una plataforma SaaS multi-tenant para proveedores de servicios gestionados (MSP).

Su objetivo es permitir la administración centralizada y segura del inventario IT, tickets de soporte, usuarios y mantenimiento de múltiples empresas clientes.

El producto debe ser profesional, seguro, escalable y mantenible.

## 2. Stack tecnológico

### Frontend
- React 19.
- Vite.
- TypeScript (strict mode).
- Zustand para estado global del cliente.
- TanStack Query para estado remoto y fetching.
- Axios para comunicación HTTP.
- Tailwind CSS v4.
- shadcn/ui.
- React Hook Form.
- Zod para validación de formularios.

### Backend
- NestJS.
- TypeScript (strict mode).
- API REST.
- Passport.
- JWT.
- bcrypt.
- class-validator.
- class-transformer.
- @nestjs/swagger.

### Base de datos
- PostgreSQL.
- TypeORM (@nestjs/typeorm, pg).

### Infraestructura
- Docker Compose para PostgreSQL durante el desarrollo inicial.
- Frontend y backend ejecutados localmente.
- Git para control de versiones.


## 3. Reglas de arquitectura y código

### 3.1 Separación de responsabilidades
- Los controladores NestJS gestionan rutas HTTP, documentación Swagger y delegación a servicios.
- La lógica de negocio pertenece a los servicios.
- Los controladores no deben inyectar ni utilizar DataSource, EntityManager ni repositorios de TypeORM (@InjectRepository) directamente.
- El backend debe organizarse en módulos por dominio funcional.
- Escribir todos los identificadores de código (archivos, clases, funciones, variables, tipos, enums y métodos) en inglés.
- Mantener en español los mensajes de error HTTP, la documentación Swagger y cualquier texto visible para el usuario, respetando exactamente lo definido en `specs/`.
- Aplicar código limpio y legible sin refactorizar código fuera del alcance de la tarea actual.

### 3.2 Validación
- Todos los DTOs de entrada deben utilizar class-validator y class-transformer.
- Los DTOs deben documentarse con Swagger.
- Se utilizará ValidationPipe global con validación estricta.
- Las actualizaciones parciales utilizarán PartialType de @nestjs/swagger cuando corresponda.

### 3.3 Manejo de errores
- Utilizar excepciones HTTP nativas de NestJS.
- No utilizar throw new Error() para errores de negocio o HTTP.
- Los errores de TypeORM deben procesarse mediante un mecanismo centralizado en los servicios correspondientes.
- Registrar errores relevantes utilizando Logger.
- No exponer información interna ni datos sensibles en respuestas HTTP.

### 3.4 Tipado
- TypeScript strict mode obligatorio.
- Prohibido utilizar any.
- Priorizar tipos explícitos y estructuras seguras.
- No utilizar conversiones de tipos para ocultar errores.

### 3.5 Multi-tenancy y seguridad
- El aislamiento entre organizaciones MSP es un requisito crítico.
- Cada MSP solo puede acceder a sus propios datos y a los datos de sus clientes autorizados.
- El tenantId debe obtenerse del contexto de autenticación y autorización validado en el backend.
- Nunca confiar en un tenantId enviado por el frontend sin validación.
- Toda consulta u operación sobre recursos debe verificar pertenencia y autorización.
- Diferenciar el ámbito de la organización MSP del ámbito de cada empresa cliente.
- Los permisos deben comprobarse en el backend, no solamente en el frontend.
- Evitar accesos cruzados entre organizaciones, incluso cuando se conozcan identificadores de otros recursos.
- Las operaciones sensibles deben quedar auditadas cuando corresponda.

## 4. Spec-Driven Development (SDD)

El proyecto utiliza Spec-Driven Development como metodología obligatoria.

### 4.1 Especificaciones
- Ninguna funcionalidad de negocio puede implementarse sin una especificación en la carpeta specs/.
- Cada especificación debe describir objetivos, alcance, reglas de negocio, validaciones, permisos y criterios de aceptación.
- Toda especificación debe revisarse y aprobarse explícitamente antes de implementarse.
- La existencia de una especificación no significa que esté aprobada.

### 4.2 Creación de especificaciones
- Utilizar la skill /spec para analizar requisitos y generar especificaciones.
- Realizar las preguntas necesarias para resolver ambigüedades.
- No asumir decisiones funcionales o técnicas que no hayan sido acordadas.
- Esperar aprobación explícita del usuario.

### 4.3 Implementación
- Utilizar la skill /spec-impl para implementar exclusivamente especificaciones aprobadas.
- Implementar únicamente el alcance definido.
- No agregar funcionalidades fuera de la especificación.
- Si se detectan contradicciones o requisitos insuficientes, detenerse y solicitar una actualización.
- No modificar unilateralmente una especificación aprobada.

### 4.4 Verificación
Al finalizar una implementación:
- Ejecutar las verificaciones correspondientes.
- Backend: npx tsc --noEmit.
- Backend: npm run lint.
- Ejecutar pruebas cuando existan.
- Corregir errores antes de considerar terminada la tarea.
- Informar resultados reales. Nunca afirmar que una verificación fue exitosa si no se ejecutó.

## 5. Documentación y Context7

Context7 se utilizará de forma selectiva para consultar documentación actualizada de las tecnologías y dependencias del proyecto.

- NO invocar Context7 en tareas rutinarias, refactors o lógica de dominio ya definida en `specs/`.
- Usar Context7 ÚNICAMENTE cuando exista una duda concreta sobre APIs o versiones específicas instaladas (ej. NestJS 12, TypeORM, Vitest, React 19, Tailwind v4) o cuando el usuario lo solicite explícitamente ("usá context7").
- Cuando se consulte, priorizar la documentación correspondiente a las versiones instaladas.
- No inventar métodos, propiedades, configuraciones ni APIs.
- No reemplazar las especificaciones del proyecto por documentación externa.

Después de implementar una funcionalidad:
- Revisar si corresponde actualizar README.md o documentación técnica.
- Mantener la documentación coherente con la implementación verificada.
- No modificar especificaciones aprobadas para justificar cambios no autorizados.
- Informar qué documentación se actualizó.

## 6. Referencias visuales de UI

- Las referencias visuales oficiales están en `doc/ui/references/`.
- Las pautas generales están en `doc/ui/visual-guidelines.md`.
- Los agentes frontend deben consultar las referencias aplicables antes de implementar o revisar una pantalla.
- La carpeta de referencias es dinámica: pueden agregarse nuevas pantallas, imágenes y subcarpetas; no asumir una lista fija de pantallas ni rutas de imágenes.

## 7. Reglas de interacción con el usuario

- Comunicarse en español.
- Explicar decisiones técnicas de manera clara y progresiva.
- No avanzar sobre decisiones arquitectónicas importantes sin aprobación.
- Antes de instalar dependencias, explicar su propósito.
- Evitar instalaciones globales innecesarias.
- No eliminar archivos, configuraciones o datos sin autorización.
- Priorizar soluciones simples y mantenibles.
- No modificar archivos fuera del alcance solicitado.

## 8. Principio fundamental

La especificación aprobada es la fuente de verdad del comportamiento esperado del sistema.

La implementación debe adaptarse a la especificación, no la especificación a una implementación improvisada.

Ante cualquier duda, contradicción o falta de información, detenerse y consultar antes de continuar.
