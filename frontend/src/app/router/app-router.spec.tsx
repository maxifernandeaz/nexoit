import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  OrganizationOption,
  Role,
  SessionResponse,
  UserSummary,
} from '@/api/generated';
import { profileApi } from '@/features/profile/api/profile-api';
import { useAuthStore } from '@/stores/auth.store';
import { useUiStore } from '@/stores/ui.store';
import { AppRouter } from './app-router';
import { sanitizeRedirectPath } from './route-access';
import { ROUTE_PATHS } from './route-paths';

vi.mock('@/features/profile/api/profile-api', () => ({
  profileApi: {
    getProfileSession: vi.fn(),
    updateProfile: vi.fn(),
    changePassword: vi.fn(),
  },
}));

const platformUser: UserSummary = {
  id: 'user-platform-1',
  email: 'platform@nexoit.local',
  fullName: 'Platform Admin',
  platformRole: 'PLATFORM_ADMIN',
};

const tenantUser: UserSummary = {
  id: 'user-tenant-1',
  email: 'tenant@nexoit.local',
  fullName: 'Tenant User',
  platformRole: null,
};

function makeOrganization(
  type: 'MSP' | 'CLIENT',
  role: Role,
): OrganizationOption {
  return {
    id: `org-${type.toLowerCase()}-${role.toLowerCase()}`,
    name: type === 'MSP' ? 'NexoIT MSP' : 'Cliente Demo',
    slug: type === 'MSP' ? 'nexoit-msp' : 'cliente-demo',
    type,
    mspId: type === 'CLIENT' ? 'org-msp-1' : null,
    role,
  };
}

function LocationDisplay() {
  const location = useLocation();
  return (
    <output data-testid="current-location">
      {`${location.pathname}${location.search}`}
    </output>
  );
}

function renderAppRouter(initialEntries: string[]) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={initialEntries}>
        <LocationDisplay />
        <AppRouter />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AppRouter y guards de ruta', () => {
  beforeEach(() => {
    const pendingSelectionSession: SessionResponse = {
      accessToken: null,
      expiresIn: null,
      tokenType: null,
      requiresOrganizationSelection: true,
      user: platformUser,
      activeOrganization: null,
      organizations: [],
    };
    vi.mocked(profileApi.getProfileSession).mockResolvedValue(
      pendingSelectionSession,
    );
    useUiStore.setState({
      sidebarCollapsed: false,
      mobileNavOpen: false,
      contextBanner: null,
    });
    useAuthStore.setState({
      status: 'unauthenticated',
      sessionEpoch: 0,
      accessToken: null,
      expiresIn: null,
      user: null,
      activeOrganization: null,
      organizations: [],
      isTransitioningContext: false,
    });
  });

  describe('sanitizeRedirectPath', () => {
    it.each([
      '//evil.com',
      '///evil.com',
      'https://evil.com/tickets',
      'http://localhost/tickets',
      '/\\evil.com',
      'tickets',
      '/tickets\nHeader: value',
      '/tickets\x00',
      ROUTE_PATHS.ROOT,
      ROUTE_PATHS.LOGIN,
      ROUTE_PATHS.SELECT_ORGANIZATION,
      ROUTE_PATHS.FORBIDDEN,
      '',
      null,
      undefined,
    ])('rechaza ruta insegura o excluida: %p', (raw) => {
      expect(sanitizeRedirectPath(raw)).toBeNull();
    });

    it('acepta rutas internas válidas preservando query y hash', () => {
      expect(sanitizeRedirectPath('/tickets?status=OPEN#detalle')).toBe(
        '/tickets?status=OPEN#detalle',
      );
      expect(sanitizeRedirectPath('  /assets/123  ')).toBe('/assets/123');
    });
  });

  describe('estado unauthenticated', () => {
    it('redirige una ruta protegida a /login preservando ?redirect= sanitizado', () => {
      renderAppRouter(['/tickets?status=open']);

      expect(screen.getByTestId('current-location')).toHaveTextContent(
        '/login?redirect=%2Ftickets%3Fstatus%3Dopen',
      );
      expect(
        screen.getByRole('heading', { name: 'Iniciar sesión' }),
      ).toBeInTheDocument();
    });

    it('redirige "/" a /login sin ?redirect=%2F', () => {
      renderAppRouter(['/']);

      expect(screen.getByTestId('current-location')).toHaveTextContent(
        '/login',
      );
    });

    it('redirige /select-organization a /login', () => {
      renderAppRouter(['/select-organization']);

      expect(screen.getByTestId('current-location')).toHaveTextContent(
        '/login',
      );
    });
  });

  describe('estado pending_organization', () => {
    beforeEach(() => {
      useAuthStore.setState({
        status: 'pending_organization',
        user: tenantUser,
        organizations: [
          makeOrganization('MSP', 'MSP_ADMIN'),
          makeOrganization('CLIENT', 'CLIENT_ADMIN'),
        ],
      });
    });

    it('redirige /login a /select-organization preservando ?redirect=', () => {
      renderAppRouter(['/login?redirect=%2Ftickets']);

      expect(screen.getByTestId('current-location')).toHaveTextContent(
        '/select-organization?redirect=%2Ftickets',
      );
      expect(
        screen.getByText('Seleccioná una organización'),
      ).toBeInTheDocument();
    });

    it('redirige ruta protegida a /select-organization preservando ?redirect=', () => {
      renderAppRouter(['/assets?view=grid']);

      expect(screen.getByTestId('current-location')).toHaveTextContent(
        '/select-organization?redirect=%2Fassets%3Fview%3Dgrid',
      );
    });
  });

  describe('estado authenticated — PLATFORM_ADMIN', () => {
    beforeEach(() => {
      useAuthStore.setState({
        status: 'authenticated',
        accessToken: 'jwt-platform',
        user: platformUser,
        activeOrganization: null,
        organizations: [],
      });
    });

    it('redirige "/" a /organizations', () => {
      renderAppRouter(['/']);

      expect(screen.getByTestId('current-location')).toHaveTextContent(
        '/organizations',
      );
      expect(
        screen.getByRole('heading', { name: 'Organizaciones' }),
      ).toBeInTheDocument();
    });

    it('ignora ?redirect= no permitido (/tickets) al salir de /login y va a /organizations', () => {
      renderAppRouter(['/login?redirect=%2Ftickets']);

      expect(screen.getByTestId('current-location')).toHaveTextContent(
        '/organizations',
      );
    });

    it('bloquea open-redirect //evil.com y https://evil.com en /login', () => {
      const { unmount } = renderAppRouter(['/login?redirect=//evil.com']);
      expect(screen.getByTestId('current-location')).toHaveTextContent(
        '/organizations',
      );
      unmount();

      renderAppRouter(['/login?redirect=https://evil.com/phish']);
      expect(screen.getByTestId('current-location')).toHaveTextContent(
        '/organizations',
      );
    });

    it('renderiza ForbiddenPage sin cambiar URL en rutas sin permiso y enlaza a /organizations', () => {
      renderAppRouter(['/dashboard']);

      expect(screen.getByTestId('current-location')).toHaveTextContent(
        '/dashboard',
      );
      expect(screen.getByText('HTTP 403')).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'Volver al inicio' }),
      ).toHaveAttribute('href', ROUTE_PATHS.ORGANIZATIONS);
    });

    it('renderiza NotFoundPage con enlace a /organizations', () => {
      renderAppRouter(['/ruta-inexistente']);

      expect(screen.getByText('HTTP 404')).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'Volver al inicio' }),
      ).toHaveAttribute('href', ROUTE_PATHS.ORGANIZATIONS);
    });
  });

  describe('estado authenticated — roles tenant y matriz RBAC', () => {
    it('MSP_ADMIN en "/" redirige a /dashboard y respeta ?redirect= válido en /login y /select-organization', () => {
      const mspAdminOrg = makeOrganization('MSP', 'MSP_ADMIN');
      useAuthStore.setState({
        status: 'authenticated',
        accessToken: 'jwt-msp-admin',
        user: tenantUser,
        activeOrganization: mspAdminOrg,
        organizations: [mspAdminOrg],
      });

      const { unmount } = renderAppRouter(['/']);
      expect(screen.getByTestId('current-location')).toHaveTextContent(
        '/dashboard',
      );
      unmount();

      const { unmount: unmountLogin } = renderAppRouter([
        '/login?redirect=%2Ftickets%3Fid%3D42',
      ]);
      expect(screen.getByTestId('current-location')).toHaveTextContent(
        '/tickets?id=42',
      );
      unmountLogin();

      renderAppRouter(['/select-organization?redirect=%2Fassets']);
      expect(screen.getByTestId('current-location')).toHaveTextContent(
        '/assets',
      );
    });

    it('MSP_ADMIN permite /audit-logs y /profile por ser una sesión autenticada', () => {
      const mspAdminOrg = makeOrganization('MSP', 'MSP_ADMIN');
      useAuthStore.setState({
        status: 'authenticated',
        accessToken: 'jwt-msp-admin',
        user: tenantUser,
        activeOrganization: mspAdminOrg,
        organizations: [mspAdminOrg],
      });

      for (const { path, heading } of [
        { path: '/audit-logs', heading: 'Auditoría' },
        { path: '/profile', heading: 'Mi perfil' },
      ]) {
        const { unmount } = renderAppRouter([path]);
        expect(screen.getByTestId('current-location')).toHaveTextContent(path);
        expect(
          screen.getByRole('heading', { name: heading }),
        ).toBeInTheDocument();
        if (path === ROUTE_PATHS.PROFILE) {
          expect(screen.getByText('Datos personales')).toBeInTheDocument();
          expect(
            screen.queryByText('Módulo en construcción'),
          ).not.toBeInTheDocument();
        }
        unmount();
      }
    });

    it.each<{
      type: 'MSP' | 'CLIENT';
      role: Role;
      allowedPath: string;
      allowedHeading: string;
      forbiddenPath: string;
    }>([
      {
        type: 'MSP',
        role: 'MSP_TECHNICIAN',
        allowedPath: '/tickets',
        allowedHeading: 'Tickets',
        forbiddenPath: '/organizations',
      },
      {
        type: 'MSP',
        role: 'MSP_TECHNICIAN',
        allowedPath: '/assets',
        allowedHeading: 'Inventario IT',
        forbiddenPath: '/users',
      },
      {
        type: 'MSP',
        role: 'MSP_TECHNICIAN',
        allowedPath: '/maintenance',
        allowedHeading: 'Mantenimiento preventivo',
        forbiddenPath: '/audit-logs',
      },
      {
        type: 'CLIENT',
        role: 'CLIENT_ADMIN',
        allowedPath: '/audit-logs',
        allowedHeading: 'Auditoría',
        forbiddenPath: '/organizations',
      },
      {
        type: 'CLIENT',
        role: 'CLIENT_USER',
        allowedPath: '/maintenance',
        allowedHeading: 'Mantenimiento preventivo',
        forbiddenPath: '/invitations',
      },
      {
        type: 'CLIENT',
        role: 'CLIENT_USER',
        allowedPath: '/profile',
        allowedHeading: 'Mi perfil',
        forbiddenPath: '/audit-logs',
      },
    ])(
      '$type ($role): permite $allowedPath y bloquea $forbiddenPath con HTTP 403 hacia /dashboard',
      ({ type, role, allowedPath, allowedHeading, forbiddenPath }) => {
        const org = makeOrganization(type, role);
        useAuthStore.setState({
          status: 'authenticated',
          accessToken: `jwt-${role}`,
          user: tenantUser,
          activeOrganization: org,
          organizations: [org],
        });

        const { unmount } = renderAppRouter([allowedPath]);
        expect(screen.getByTestId('current-location')).toHaveTextContent(
          allowedPath,
        );
        expect(
          screen.getByRole('heading', { name: allowedHeading }),
        ).toBeInTheDocument();
        if (allowedPath === ROUTE_PATHS.PROFILE) {
          expect(screen.getByText('Datos personales')).toBeInTheDocument();
          expect(
            screen.queryByText('Módulo en construcción'),
          ).not.toBeInTheDocument();
        }
        unmount();

        renderAppRouter([forbiddenPath]);
        expect(screen.getByTestId('current-location')).toHaveTextContent(
          forbiddenPath,
        );
        expect(screen.getByText('HTTP 403')).toBeInTheDocument();
        expect(
          screen.getByRole('link', { name: 'Volver al inicio' }),
        ).toHaveAttribute('href', ROUTE_PATHS.DASHBOARD);
      },
    );

    it('renderiza NotFoundPage con enlace a /dashboard para usuario tenant', () => {
      const clientOrg = makeOrganization('CLIENT', 'CLIENT_USER');
      useAuthStore.setState({
        status: 'authenticated',
        accessToken: 'jwt-client',
        user: tenantUser,
        activeOrganization: clientOrg,
        organizations: [clientOrg],
      });

      renderAppRouter(['/no-existe']);

      expect(screen.getByText('HTTP 404')).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'Volver al inicio' }),
      ).toHaveAttribute('href', ROUTE_PATHS.DASHBOARD);
    });

    it('renderiza DashboardPage en /dashboard para usuario tenant', () => {
      const mspAdminOrg = makeOrganization('MSP', 'MSP_ADMIN');
      useAuthStore.setState({
        status: 'authenticated',
        accessToken: 'jwt-msp-admin',
        user: tenantUser,
        activeOrganization: mspAdminOrg,
        organizations: [mspAdminOrg],
      });

      renderAppRouter(['/dashboard']);

      expect(screen.getByTestId('current-location')).toHaveTextContent(
        '/dashboard',
      );
      expect(
        screen.getByRole('heading', { name: 'Dashboard' }),
      ).toBeInTheDocument();
    });
  });
});
