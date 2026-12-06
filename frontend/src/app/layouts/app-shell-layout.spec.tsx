import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import type { OrganizationOption, UserSummary } from '@/api/generated';
import { useAuthStore, type AuthStatus } from '@/stores/auth.store';
import { useUiStore } from '@/stores/ui.store';
import { AppShellLayout } from './app-shell-layout';

const mspOrg: OrganizationOption = {
  id: 'org-msp-1',
  name: 'NexoIT MSP',
  slug: 'nexoit-msp',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

const clientUser: UserSummary = {
  id: 'user-1',
  email: 'user@nexoit.local',
  fullName: 'Usuario Prueba',
  platformRole: null,
};

function renderLayout() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route path="/" element={<AppShellLayout />}>
            <Route path="dashboard" element={<p>Vista dashboard</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AppShellLayout navegación por estado de sesión', () => {
  beforeEach(() => {
    useUiStore.setState({
      sidebarCollapsed: false,
      mobileNavOpen: false,
      contextBanner: null,
    });
    useAuthStore.setState({
      status: 'unknown',
      sessionEpoch: 0,
      accessToken: null,
      expiresIn: null,
      user: null,
      activeOrganization: null,
      organizations: [],
      isTransitioningContext: false,
    });
  });

  it.each<AuthStatus>(['unknown', 'unauthenticated', 'pending_organization'])(
    'no muestra enlaces operativos cuando el estado es %s',
    (status) => {
      useAuthStore.setState({
        status,
        user: status === 'pending_organization' ? clientUser : null,
        activeOrganization: null,
      });

      renderLayout();

      const nav = screen.getByRole('navigation', { name: 'Menú principal' });
      expect(within(nav).queryAllByRole('link')).toHaveLength(0);
    },
  );

  it('muestra enlaces filtrados por RBAC cuando el estado es authenticated', () => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-1',
      user: clientUser,
      activeOrganization: mspOrg,
      organizations: [mspOrg],
    });

    renderLayout();

    const nav = screen.getByRole('navigation', { name: 'Menú principal' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual([
      'Dashboard',
      'Organizaciones',
      'Usuarios',
      'Invitaciones',
      'Inventario',
      'Tickets',
      'Mantenimiento',
      'Auditoría',
    ]);
  });
});
