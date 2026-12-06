import { Route, Routes } from 'react-router';
import { AppShellLayout } from '@/app/layouts/app-shell-layout';
import { ForbiddenPage } from '@/components/shared/forbidden-page';
import { NotFoundPage } from '@/components/shared/not-found-page';
import { LoginPage } from '@/features/auth/pages/login-page';
import { SelectOrganizationPage } from '@/features/auth/pages/select-organization-page';
import { PlaceholderPage } from '@/features/placeholder/placeholder-page';
import {
  DefaultSessionRedirect,
  PendingOrganizationRoute,
  ProtectedRoute,
  PublicOnlyRoute,
  RequirePermission,
} from './route-guards';
import { ROUTE_PATHS } from './route-paths';

export function AppRouter() {
  return (
    <Routes>
      <Route element={<PublicOnlyRoute />}>
        <Route path={ROUTE_PATHS.LOGIN} element={<LoginPage />} />
      </Route>

      <Route element={<PendingOrganizationRoute />}>
        <Route
          path={ROUTE_PATHS.SELECT_ORGANIZATION}
          element={<SelectOrganizationPage />}
        />
      </Route>

      <Route
        path={ROUTE_PATHS.ROOT}
        element={
          <ProtectedRoute>
            <AppShellLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<DefaultSessionRedirect />} />
        <Route
          path={ROUTE_PATHS.DASHBOARD}
          element={
            <RequirePermission resource="dashboard">
              <PlaceholderPage
                title="Dashboard"
                description="Resumen operativo multi-tenant y métricas clave."
                routePath={ROUTE_PATHS.DASHBOARD}
              />
            </RequirePermission>
          }
        />
        <Route
          path={ROUTE_PATHS.ORGANIZATIONS}
          element={
            <RequirePermission resource="organizations">
              <PlaceholderPage
                title="Organizaciones"
                description="Gestión de organizaciones MSP y empresas cliente."
                routePath={ROUTE_PATHS.ORGANIZATIONS}
              />
            </RequirePermission>
          }
        />
        <Route
          path={ROUTE_PATHS.USERS}
          element={
            <RequirePermission resource="users">
              <PlaceholderPage
                title="Usuarios"
                description="Administración de usuarios y roles por ámbito."
                routePath={ROUTE_PATHS.USERS}
              />
            </RequirePermission>
          }
        />
        <Route
          path={ROUTE_PATHS.INVITATIONS}
          element={
            <RequirePermission resource="invitations">
              <PlaceholderPage
                title="Invitaciones"
                description="Emisión y seguimiento de invitaciones pendientes."
                routePath={ROUTE_PATHS.INVITATIONS}
              />
            </RequirePermission>
          }
        />
        <Route
          path={ROUTE_PATHS.ASSETS}
          element={
            <RequirePermission resource="assets">
              <PlaceholderPage
                title="Inventario IT"
                description="Activos tecnológicos, asignaciones y estados."
                routePath={ROUTE_PATHS.ASSETS}
              />
            </RequirePermission>
          }
        />
        <Route
          path={ROUTE_PATHS.TICKETS}
          element={
            <RequirePermission resource="tickets">
              <PlaceholderPage
                title="Tickets"
                description="Mesa de ayuda, incidentes y notas internas MSP."
                routePath={ROUTE_PATHS.TICKETS}
              />
            </RequirePermission>
          }
        />
        <Route
          path={ROUTE_PATHS.MAINTENANCE}
          element={
            <RequirePermission resource="maintenance">
              <PlaceholderPage
                title="Mantenimiento"
                description="Planes y órdenes de mantenimiento preventivo."
                routePath={ROUTE_PATHS.MAINTENANCE}
              />
            </RequirePermission>
          }
        />
        <Route
          path={ROUTE_PATHS.AUDIT_LOGS}
          element={
            <RequirePermission resource="audit">
              <PlaceholderPage
                title="Auditoría"
                description="Registro inmutable de eventos y trazabilidad."
                routePath={ROUTE_PATHS.AUDIT_LOGS}
              />
            </RequirePermission>
          }
        />
        <Route
          path={ROUTE_PATHS.PROFILE}
          element={
            <RequirePermission resource="profile">
              <PlaceholderPage
                title="Mi perfil"
                description="Datos de cuenta y preferencias del usuario."
                routePath={ROUTE_PATHS.PROFILE}
              />
            </RequirePermission>
          }
        />
        <Route path={ROUTE_PATHS.FORBIDDEN} element={<ForbiddenPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
