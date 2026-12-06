import { Navigate, Route, Routes } from 'react-router';
import { AppShellLayout } from '@/app/layouts/app-shell-layout';
import { ForbiddenPage } from '@/components/shared/forbidden-page';
import { NotFoundPage } from '@/components/shared/not-found-page';
import { PlaceholderPage } from '@/features/placeholder/placeholder-page';
import { ROUTE_PATHS } from './route-paths';

export function AppRouter() {
  return (
    <Routes>
      <Route path={ROUTE_PATHS.ROOT} element={<AppShellLayout />}>
        <Route
          index
          element={<Navigate to={ROUTE_PATHS.DASHBOARD} replace />}
        />
        <Route
          path={ROUTE_PATHS.DASHBOARD}
          element={
            <PlaceholderPage
              title="Dashboard"
              description="Resumen operativo multi-tenant y métricas clave."
              routePath={ROUTE_PATHS.DASHBOARD}
            />
          }
        />
        <Route
          path={ROUTE_PATHS.ORGANIZATIONS}
          element={
            <PlaceholderPage
              title="Organizaciones"
              description="Gestión de organizaciones MSP y empresas cliente."
              routePath={ROUTE_PATHS.ORGANIZATIONS}
            />
          }
        />
        <Route
          path={ROUTE_PATHS.USERS}
          element={
            <PlaceholderPage
              title="Usuarios"
              description="Administración de usuarios y roles por ámbito."
              routePath={ROUTE_PATHS.USERS}
            />
          }
        />
        <Route
          path={ROUTE_PATHS.INVITATIONS}
          element={
            <PlaceholderPage
              title="Invitaciones"
              description="Emisión y seguimiento de invitaciones pendientes."
              routePath={ROUTE_PATHS.INVITATIONS}
            />
          }
        />
        <Route
          path={ROUTE_PATHS.ASSETS}
          element={
            <PlaceholderPage
              title="Inventario IT"
              description="Activos tecnológicos, asignaciones y estados."
              routePath={ROUTE_PATHS.ASSETS}
            />
          }
        />
        <Route
          path={ROUTE_PATHS.TICKETS}
          element={
            <PlaceholderPage
              title="Tickets"
              description="Mesa de ayuda, incidentes y notas internas MSP."
              routePath={ROUTE_PATHS.TICKETS}
            />
          }
        />
        <Route
          path={ROUTE_PATHS.MAINTENANCE}
          element={
            <PlaceholderPage
              title="Mantenimiento"
              description="Planes y órdenes de mantenimiento preventivo."
              routePath={ROUTE_PATHS.MAINTENANCE}
            />
          }
        />
        <Route
          path={ROUTE_PATHS.AUDIT_LOGS}
          element={
            <PlaceholderPage
              title="Auditoría"
              description="Registro inmutable de eventos y trazabilidad."
              routePath={ROUTE_PATHS.AUDIT_LOGS}
            />
          }
        />
        <Route
          path={ROUTE_PATHS.PROFILE}
          element={
            <PlaceholderPage
              title="Mi perfil"
              description="Datos de cuenta y preferencias del usuario."
              routePath={ROUTE_PATHS.PROFILE}
            />
          }
        />
        <Route path={ROUTE_PATHS.FORBIDDEN} element={<ForbiddenPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
