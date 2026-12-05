
# NexoIT — Visual Guidelines

Estado: En definición
Versión: 1.0

## 1. Identidad visual

NexoIT debe transmitir:
- Profesionalismo empresarial.
- Confianza y seguridad.
- Modernidad tecnológica.
- Claridad operativa.
- Consistencia entre módulos.

Producto: SaaS B2B multi-tenant para MSPs y empresas de soporte IT.

## 2. Dirección visual

- Tema claro como experiencia principal.
- Azul marino para navegación y superficies oscuras.
- Azul eléctrico como color primario de acción.
- Fondos claros y superficies blancas.
- Bordes discretos.
- Sombras moderadas.
- Tipografía legible y jerarquía consistente.

## 3. Referencia de autenticación

Archivo:
references/01-authentication/login-desktop.png

Decisiones:
- Pantalla dividida en dos paneles en escritorio.
- Panel izquierdo blanco con formulario.
- Panel derecho azul marino con identidad comercial.
- Logo NexoIT en la parte superior.
- Formulario centrado verticalmente.
- Botón principal azul.
- Inputs con bordes discretos.
- Panel comercial con cuadrícula y conexiones de red.
- En móvil se oculta el panel comercial.

No implementar elementos visuales que impliquen
funcionalidades inexistentes en el backend.

## 4. Layout de la aplicación

- Sidebar: 248 px en estado expandido.
- Sidebar: 64 px en estado colapsado.
- Topbar: 56 px.
- Contenido principal con espaciado consistente.
- Navegación adaptada a los permisos del usuario.

## 5. Componentes

Utilizar:
- shadcn/ui.
- Tailwind CSS v4.
- Componentes reutilizables.
- Formularios accesibles.
- Tablas consistentes.
- Badges para estados.
- EmptyState.
- ErrorBanner.
- RoleGate.

## 6. Accesibilidad y responsive

- Objetivo WCAG 2.2 AA.
- Navegación por teclado.
- Foco visible.
- Contraste adecuado.
- Formularios con etiquetas.
- Adaptación a escritorio, tablet y móvil.

## 7. Reglas obligatorias

- No inventar funcionalidades.
- No inventar endpoints.
- No modificar contratos del backend por decisiones visuales.
- No duplicar componentes existentes.
- No ignorar permisos RBAC.
- No implementar datos ficticios en módulos operativos.
- Respetar las referencias visuales aprobadas.
- Mantener consistencia entre todas las pantallas.
