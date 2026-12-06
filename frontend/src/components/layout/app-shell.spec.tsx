import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrganizationOption, UserSummary } from '@/api/generated';
import { ErrorBoundary } from '@/components/shared/error-boundary';
import { ForbiddenPage } from '@/components/shared/forbidden-page';
import { NotFoundPage } from '@/components/shared/not-found-page';
import { NAV_ITEMS } from '@/permissions/navigation';
import { useUiStore } from '@/stores/ui.store';
import { AppShell } from './app-shell';
import { ScopeBadge } from './scope-badge';

const mspOrg: OrganizationOption = {
  id: 'org-msp-1',
  name: 'NexoIT MSP',
  slug: 'nexoit-msp',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

const sampleUser: UserSummary = {
  id: 'user-1',
  email: 'admin@nexoit.local',
  fullName: 'Admin MSP',
  platformRole: null,
};

function renderAppShell(options?: {
  initialRoute?: string;
  sidebarCollapsed?: boolean;
  organizations?: OrganizationOption[];
  contextBanner?: {
    variant: 'warning' | 'danger' | 'info';
    title: string;
    description?: string;
  } | null;
}) {
  const onToggleSidebarCollapsed = vi.fn();
  const onMobileNavOpenChange = vi.fn();
  const onSelectOrganization = vi.fn();
  const onLogout = vi.fn();

  const utils = render(
    <MemoryRouter initialEntries={[options?.initialRoute ?? '/tickets']}>
      <AppShell
        navItems={[...NAV_ITEMS]}
        scope="MSP"
        activeOrganization={mspOrg}
        organizations={options?.organizations ?? [mspOrg]}
        onSelectOrganization={onSelectOrganization}
        user={sampleUser}
        onLogout={onLogout}
        sidebarCollapsed={options?.sidebarCollapsed ?? false}
        mobileNavOpen={false}
        contextBanner={options?.contextBanner ?? null}
        onToggleSidebarCollapsed={onToggleSidebarCollapsed}
        onMobileNavOpenChange={onMobileNavOpenChange}
      >
        <h1>Contenido principal</h1>
      </AppShell>
    </MemoryRouter>,
  );

  return {
    ...utils,
    onToggleSidebarCollapsed,
    onMobileNavOpenChange,
    onSelectOrganization,
    onLogout,
  };
}

describe('AppShell y accesibilidad base', () => {
  beforeEach(() => {
    useUiStore.setState({
      sidebarCollapsed: false,
      mobileNavOpen: false,
      contextBanner: null,
    });
  });

  it('renderiza landmarks semánticos, skip link como primer enfocable y aria-current="page" en ruta activa', () => {
    renderAppShell({ initialRoute: '/tickets' });

    const skipLink = screen.getByRole('link', {
      name: 'Saltar al contenido principal',
    });
    expect(skipLink).toHaveAttribute('href', '#main-content');

    const aside = screen.getByRole('complementary', {
      name: 'Navegación principal',
    });
    const nav = within(aside).getByRole('navigation', {
      name: 'Menú principal',
    });
    const header = screen.getByRole('banner');
    const main = screen.getByRole('main');

    expect(aside).toBeInTheDocument();
    expect(nav).toBeInTheDocument();
    expect(header).toBeInTheDocument();
    expect(main).toHaveAttribute('id', 'main-content');
    expect(main).toHaveAttribute('tabindex', '-1');

    const activeLink = within(nav).getByRole('link', { name: 'Tickets' });
    expect(activeLink).toHaveAttribute('aria-current', 'page');

    const inactiveLink = within(nav).getByRole('link', { name: 'Dashboard' });
    expect(inactiveLink).not.toHaveAttribute('aria-current');
  });

  it('expone nombres accesibles y aria-expanded en botones de sidebar y menú móvil', async () => {
    const user = userEvent.setup();
    const { onToggleSidebarCollapsed, onMobileNavOpenChange } =
      renderAppShell();

    const collapseBtn = screen.getByRole('button', {
      name: 'Colapsar barra lateral',
    });
    expect(collapseBtn).toHaveAttribute('aria-expanded', 'true');
    await user.click(collapseBtn);
    expect(onToggleSidebarCollapsed).toHaveBeenCalledTimes(1);

    const mobileBtn = screen.getByRole('button', {
      name: 'Abrir menú de navegación',
    });
    expect(mobileBtn).toHaveAttribute('aria-expanded', 'false');
    await user.click(mobileBtn);
    expect(onMobileNavOpenChange).toHaveBeenCalledWith(true);
  });

  it('colapsa el sidebar a 64px (w-16) y muestra Tooltip accesible al enfocar/pasar el puntero por un ítem', async () => {
    const user = userEvent.setup();
    renderAppShell({ sidebarCollapsed: true });

    const aside = screen.getByRole('complementary', {
      name: 'Navegación principal',
    });
    expect(aside.className).toContain('w-16');

    const expandBtn = screen.getByRole('button', {
      name: 'Expandir barra lateral',
    });
    expect(expandBtn).toHaveAttribute('aria-expanded', 'false');

    const dashboardLink = within(aside).getByRole('link', {
      name: 'Dashboard',
    });
    await user.hover(dashboardLink);

    expect(await screen.findByRole('tooltip')).toHaveTextContent('Dashboard');
  });

  it('renderiza ScopeBadge diferenciando MSP, CLIENT y PLATFORM', () => {
    const { rerender } = render(<ScopeBadge scope="MSP" />);
    expect(screen.getByText('MSP')).toHaveAttribute('data-scope', 'MSP');

    rerender(<ScopeBadge scope="CLIENT" />);
    expect(screen.getByText('Cliente')).toHaveAttribute('data-scope', 'CLIENT');

    rerender(<ScopeBadge scope="PLATFORM" />);
    expect(screen.getByText('Plataforma')).toHaveAttribute(
      'data-scope',
      'PLATFORM',
    );
  });

  it('renderiza el banner contextual cuando contextBanner está activo (ej. organización SUSPENDED)', () => {
    renderAppShell({
      contextBanner: {
        variant: 'danger',
        title: 'Organización suspendida',
        description:
          'Solo lectura habilitada. Las mutaciones operativas están bloqueadas.',
      },
    });

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Organización suspendida');
    expect(alert).toHaveTextContent(
      'Solo lectura habilitada. Las mutaciones operativas están bloqueadas.',
    );
  });

  it('renderiza ForbiddenPage (403) y NotFoundPage (404)', () => {
    render(
      <MemoryRouter>
        <ForbiddenPage />
        <NotFoundPage />
      </MemoryRouter>,
    );

    expect(screen.getByText('HTTP 403')).toBeInTheDocument();
    expect(screen.getByText('Acceso denegado')).toBeInTheDocument();
    expect(screen.getByText('HTTP 404')).toBeInTheDocument();
    expect(screen.getByText('Página no encontrada')).toBeInTheDocument();
  });

  it('ErrorBoundary captura errores de render y permite reintentar', async () => {
    const user = userEvent.setup();
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let shouldThrow = true;

    function CrashableComponent() {
      if (shouldThrow) {
        throw new Error('Render crash');
      }
      return <p>Recuperado correctamente</p>;
    }

    render(
      <ErrorBoundary>
        <CrashableComponent />
      </ErrorBoundary>,
    );

    expect(screen.getByText('Ocurrió un error inesperado')).toBeInTheDocument();

    shouldThrow = false;
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(screen.getByText('Recuperado correctamente')).toBeInTheDocument();
    consoleSpy.mockRestore();
  });

  it('muestra OrgSwitcher interactivo con >1 organización y acción Cerrar sesión en el menú de usuario', async () => {
    const user = userEvent.setup();
    const clientOrg: OrganizationOption = {
      id: 'org-client-1',
      name: 'Acme Corp',
      slug: 'acme-corp',
      type: 'CLIENT',
      mspId: 'org-msp-1',
      role: 'CLIENT_ADMIN',
    };

    const { onSelectOrganization, onLogout } = renderAppShell({
      organizations: [mspOrg, clientOrg],
    });

    const switcherTrigger = screen.getByRole('button', {
      name: 'Cambiar organización activa',
    });
    await user.click(switcherTrigger);

    const activeOption = await screen.findByRole('menuitem', {
      name: /NexoIT MSP/i,
    });
    expect(activeOption).toHaveAttribute('aria-current', 'true');
    expect(activeOption).toHaveAttribute('aria-disabled', 'true');

    await user.click(
      screen.getByRole('menuitem', { name: /Acme Corp/i }),
    );
    expect(onSelectOrganization).toHaveBeenCalledWith('org-client-1');

    await user.click(screen.getByRole('button', { name: 'Menú de usuario' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Cerrar sesión' }),
    );
    expect(onLogout).toHaveBeenCalledTimes(1);
  });
});
