import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiError } from '@/api/error-normalizer';
import type {
  OrganizationListResponse,
  OrganizationOption,
  OrganizationResponse,
  UserSummary,
} from '@/api/generated';
import { authApi } from '@/features/auth/api/auth-api';
import { useAuthStore } from '@/stores/auth.store';
import { organizationsApi } from '../api/organizations-api';
import { OrganizationsPage } from '../pages/organizations-page';

const toastSpies = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: toastSpies,
}));

vi.mock('../api/organizations-api', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../api/organizations-api')>();
  return {
    ...actual,
    organizationsApi: {
      listOrganizations: vi.fn(),
      getOrganization: vi.fn(),
      createOrganization: vi.fn(),
      updateOrganization: vi.fn(),
      suspendOrganization: vi.fn(),
      reactivateOrganization: vi.fn(),
      deleteOrganization: vi.fn(),
    },
  };
});

vi.mock('@/features/auth/api/auth-api', () => ({
  authApi: {
    login: vi.fn(),
    selectOrganization: vi.fn(),
    logout: vi.fn(),
    getMe: vi.fn(),
    getOrganizations: vi.fn(),
  },
}));

const mockedOrganizationsApi = vi.mocked(organizationsApi);
const mockedAuthApi = vi.mocked(authApi);

const platformUser: UserSummary = {
  id: 'u-platform-1',
  email: 'platform@nexoit.local',
  fullName: 'Platform Admin',
  platformRole: 'PLATFORM_ADMIN',
};

const mspAdminUser: UserSummary = {
  id: 'u-msp-admin-1',
  email: 'admin@nexoit.local',
  fullName: 'MSP Admin',
  platformRole: null,
};

const activeMspOption: OrganizationOption = {
  id: 'msp-1',
  name: 'NexoIT MSP',
  slug: 'nexoit-msp',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

const mspOrgActive: OrganizationResponse = {
  id: 'msp-1',
  name: 'NexoIT MSP',
  slug: 'nexoit-msp',
  type: 'MSP',
  status: 'ACTIVE',
  mspId: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const clientOrgActive: OrganizationResponse = {
  id: 'cli-1',
  name: 'Clínica San Martín',
  slug: 'clinica-san-martin',
  type: 'CLIENT',
  status: 'ACTIVE',
  mspId: 'msp-1',
  createdAt: '2026-12-02T12:00:00.000Z',
  updatedAt: '2026-12-02T12:00:00.000Z',
};

const clientOrgSuspended: OrganizationResponse = {
  id: 'cli-2',
  name: 'Acme Suspendida',
  slug: 'acme-suspendida',
  type: 'CLIENT',
  status: 'SUSPENDED',
  mspId: 'msp-1',
  createdAt: '2026-12-03T15:00:00.000Z',
  updatedAt: '2026-12-04T09:30:00.000Z',
};

function makeApiError(
  status: number,
  message: string,
  retryAfterSeconds?: number | null,
): ApiError {
  return {
    status,
    message,
    messages: [message],
    isNetworkError: false,
    isTimeout: false,
    isAborted: false,
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
  };
}

function makeListResponse(
  items: OrganizationResponse[],
  page = 1,
  totalPages = 1,
  total = items.length,
): OrganizationListResponse {
  return {
    items,
    meta: {
      page,
      limit: 20,
      total,
      totalPages,
    },
  };
}

function LocationSearchDisplay() {
  const location = useLocation();
  return <output data-testid="location-search">{location.search}</output>;
}

function renderOrganizationsPage(initialEntry = '/organizations') {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <LocationSearchDisplay />
          <Routes>
            <Route path="/organizations" element={<OrganizationsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}

describe('OrganizationsPage (integración)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      status: 'authenticated',
      sessionEpoch: 1,
      accessToken: 'jwt-token',
      expiresIn: 900,
      user: platformUser,
      activeOrganization: null,
      organizations: [],
      isTransitioningContext: false,
    });
  });

  it('permite a PLATFORM_ADMIN listar MSPs, autogenerar slug al crear y respetar edición sin cambios', async () => {
    const user = userEvent.setup();

    mockedOrganizationsApi.listOrganizations.mockResolvedValue(
      makeListResponse([mspOrgActive]),
    );
    mockedOrganizationsApi.createOrganization.mockResolvedValueOnce({
      ...mspOrgActive,
      id: 'msp-2',
      name: 'NexoIT Sur',
      slug: 'nexoit-sur',
    });

    renderOrganizationsPage();

    expect(
      screen.getByRole('heading', { level: 1, name: 'Organizaciones' }),
    ).toBeInTheDocument();

    expect(await screen.findByText('NexoIT MSP')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /nueva organización/i }),
    );

    const dialog = screen.getByRole('dialog');
    const nameInput = within(dialog).getByLabelText('Nombre');
    const slugInput = within(dialog).getByLabelText('Slug');

    await user.type(nameInput, 'Clínica Ñandú!');
    expect(slugInput).toHaveValue('clinica-nandu');

    // Al editar slug manualmente deja de autogenerarse desde name
    await user.clear(slugInput);
    await user.type(slugInput, 'nexoit-sur');
    await user.clear(nameInput);
    await user.type(nameInput, 'NexoIT Sur');
    expect(slugInput).toHaveValue('nexoit-sur');

    await user.click(
      within(dialog).getByRole('button', { name: 'Crear organización' }),
    );

    await waitFor(() => {
      expect(mockedOrganizationsApi.createOrganization).toHaveBeenCalledWith({
        name: 'NexoIT Sur',
        slug: 'nexoit-sur',
      });
    });

    // Abrir edición sobre mspOrgActive y verificar botón Guardar deshabilitado sin cambios
    await user.click(
      screen.getByRole('button', { name: 'Acciones para NexoIT MSP' }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Editar' }));

    const editDialog = screen.getByRole('dialog');
    const saveButton = within(editDialog).getByRole('button', {
      name: 'Guardar',
    });
    expect(saveButton).toBeDisabled();

    // Espacios adicionales normalizados siguen manteniendo Guardar deshabilitado
    const editNameInput = within(editDialog).getByLabelText('Nombre');
    await user.clear(editNameInput);
    await user.type(editNameInput, '  NexoIT MSP  ');
    expect(saveButton).toBeDisabled();
  });

  it('sincroniza filtros page/status/search en URLSearchParams y maneja página fuera de rango', async () => {
    const user = userEvent.setup();

    mockedOrganizationsApi.listOrganizations
      .mockResolvedValueOnce(makeListResponse([], 5, 2, 25))
      .mockResolvedValue(makeListResponse([mspOrgActive], 1, 2, 25));

    renderOrganizationsPage(
      '/organizations?page=5&status=SUSPENDED&search=acme',
    );

    expect(
      await screen.findByText('Página fuera de rango'),
    ).toBeInTheDocument();
    expect(mockedOrganizationsApi.listOrganizations).toHaveBeenCalledWith(
      {
        page: 5,
        limit: 20,
        status: 'SUSPENDED',
        search: 'acme',
      },
      expect.any(AbortSignal),
    );

    await user.click(
      screen.getByRole('button', { name: 'Volver a la página 1' }),
    );

    await waitFor(() => {
      expect(screen.getByTestId('location-search').textContent).toBe(
        '?status=SUSPENDED&search=acme',
      );
    });

    // Cambiar filtro de estado reinicia page y omite status=ALL de la URL
    await user.selectOptions(screen.getByLabelText('Estado'), 'ALL');
    await waitFor(() => {
      expect(screen.getByTestId('location-search').textContent).toBe(
        '?search=acme',
      );
    });

    // Debounce de búsqueda (300ms)
    vi.useFakeTimers();
    try {
      const searchInput = screen.getByLabelText('Buscar');
      fireEvent.change(searchInput, { target: { value: 'nueva-msp' } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(350);
      });
    } finally {
      vi.useRealTimers();
    }

    await waitFor(() => {
      expect(screen.getByTestId('location-search').textContent).toBe(
        '?search=nueva-msp',
      );
    });
  });

  it('permite a MSP_ADMIN editar su MSP (actualizando activeOrganization y OrgSwitcher sin rotar sesión) y restringe acciones sobre su MSP', async () => {
    const user = userEvent.setup();

    useAuthStore.setState({
      status: 'authenticated',
      sessionEpoch: 7,
      user: mspAdminUser,
      activeOrganization: activeMspOption,
      organizations: [activeMspOption],
    });

    mockedOrganizationsApi.listOrganizations.mockResolvedValue(
      makeListResponse([mspOrgActive, clientOrgActive, clientOrgSuspended]),
    );

    const updatedMsp: OrganizationResponse = {
      ...mspOrgActive,
      name: 'NexoIT MSP Renovada',
    };
    mockedOrganizationsApi.updateOrganization.mockResolvedValueOnce(updatedMsp);
    mockedAuthApi.getOrganizations.mockResolvedValueOnce({
      organizations: [
        {
          ...activeMspOption,
          name: 'NexoIT MSP Renovada',
        },
      ],
    });

    renderOrganizationsPage();

    expect(await screen.findByText('Sesión activa')).toBeInTheDocument();

    // Su propia MSP solo habilita Ver detalle y Editar (nunca Suspender/Reactivar/Eliminar)
    await user.click(
      screen.getByRole('button', { name: 'Acciones para NexoIT MSP' }),
    );
    expect(
      screen.getByRole('menuitem', { name: 'Ver detalle' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('menuitem', { name: 'Editar' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: 'Suspender' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: 'Reactivar' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: 'Eliminar' }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: 'Editar' }));
    const dialog = screen.getByRole('dialog');
    const nameInput = within(dialog).getByLabelText('Nombre');
    await user.clear(nameInput);
    await user.type(nameInput, 'NexoIT MSP Renovada');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));

    await waitFor(() => {
      // PATCH envía solo el delta { name }
      expect(mockedOrganizationsApi.updateOrganization).toHaveBeenCalledWith(
        'msp-1',
        { name: 'NexoIT MSP Renovada' },
      );
    });

    await waitFor(() => {
      expect(mockedAuthApi.getOrganizations).toHaveBeenCalledTimes(1);
    });

    const storeState = useAuthStore.getState();
    expect(storeState.activeOrganization?.name).toBe('NexoIT MSP Renovada');
    expect(storeState.organizations[0]?.name).toBe('NexoIT MSP Renovada');
    // No rota nexo_rt ni incrementa sessionEpoch
    expect(storeState.sessionEpoch).toBe(7);
  });

  it('permite editar, suspender, reactivar y eliminar CLIENT con confirmación por slug y limpieza de detalle', async () => {
    const user = userEvent.setup();

    useAuthStore.setState({
      status: 'authenticated',
      sessionEpoch: 3,
      user: mspAdminUser,
      activeOrganization: activeMspOption,
      organizations: [activeMspOption],
    });

    mockedOrganizationsApi.listOrganizations.mockResolvedValue(
      makeListResponse([clientOrgActive, clientOrgSuspended]),
    );
    mockedOrganizationsApi.getOrganization.mockResolvedValue(
      clientOrgSuspended,
    );
    mockedOrganizationsApi.updateOrganization.mockResolvedValueOnce({
      ...clientOrgSuspended,
      name: 'Acme Editada',
    });
    mockedOrganizationsApi.suspendOrganization.mockResolvedValueOnce({
      ...clientOrgActive,
      status: 'SUSPENDED',
    });
    mockedOrganizationsApi.reactivateOrganization.mockResolvedValueOnce({
      ...clientOrgSuspended,
      status: 'ACTIVE',
    });
    mockedOrganizationsApi.deleteOrganization.mockResolvedValueOnce();
    mockedAuthApi.getOrganizations.mockResolvedValue({
      organizations: [activeMspOption],
    });

    renderOrganizationsPage();

    expect(await screen.findByText('Acme Suspendida')).toBeInTheDocument();

    // Abrir drawer de detalle sobre organización SUSPENDED
    await user.click(screen.getByRole('button', { name: 'Acme Suspendida' }));
    expect(
      await screen.findByText('Organización suspendida'),
    ).toBeInTheDocument();

    // Editar organización SUSPENDED (delta solo name)
    await user.click(screen.getByRole('button', { name: 'Editar' }));
    const editDialog = screen.getByRole('dialog');
    const editName = within(editDialog).getByLabelText('Nombre');
    await user.clear(editName);
    await user.type(editName, 'Acme Editada');
    await user.click(
      within(editDialog).getByRole('button', { name: 'Guardar' }),
    );
    await waitFor(() => {
      expect(mockedOrganizationsApi.updateOrganization).toHaveBeenCalledWith(
        'cli-2',
        { name: 'Acme Editada' },
      );
    });

    // Reactivar desde el drawer
    await user.click(screen.getByRole('button', { name: 'Reactivar' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Reactivar',
      }),
    );
    await waitFor(() => {
      expect(
        mockedOrganizationsApi.reactivateOrganization,
      ).toHaveBeenCalledWith('cli-2');
    });

    // Eliminar desde el drawer exigiendo slug exacto y cerrando drawer sin refetch 404
    mockedOrganizationsApi.getOrganization.mockClear();
    await user.click(screen.getByRole('button', { name: 'Eliminar' }));
    const deleteDialog = screen.getByRole('dialog');
    const confirmDeleteBtn = within(deleteDialog).getByRole('button', {
      name: 'Eliminar organización',
    });
    expect(confirmDeleteBtn).toBeDisabled();

    await user.type(
      within(deleteDialog).getByLabelText(/para confirmar/i),
      'acme-suspendida',
    );
    expect(confirmDeleteBtn).toBeEnabled();
    await user.click(confirmDeleteBtn);

    await waitFor(() => {
      expect(mockedOrganizationsApi.deleteOrganization).toHaveBeenCalledWith(
        'cli-2',
      );
    });

    await waitFor(() => {
      expect(
        screen.queryByText('Detalle de organización'),
      ).not.toBeInTheDocument();
    });
    // Tras eliminar no debe disparar un refetch 404 del detalle eliminado
    expect(mockedOrganizationsApi.getOrganization).not.toHaveBeenCalled();

    // Suspender clientOrgActive desde la tabla
    await user.click(
      screen.getByRole('button', { name: 'Acciones para Clínica San Martín' }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Suspender' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Suspender',
      }),
    );
    await waitFor(() => {
      expect(mockedOrganizationsApi.suspendOrganization).toHaveBeenCalledWith(
        'cli-1',
      );
    });
  });

  it('muestra errores 409 de slug duplicado, las 5 precondiciones 409 de DELETE, 404 y 429 con retryAfterSeconds', async () => {
    const user = userEvent.setup();

    mockedOrganizationsApi.listOrganizations.mockResolvedValue(
      makeListResponse([mspOrgActive]),
    );
    mockedOrganizationsApi.getOrganization.mockResolvedValue(mspOrgActive);

    renderOrganizationsPage();
    expect(await screen.findByText('NexoIT MSP')).toBeInTheDocument();

    // 1. 409 en creación mapeado al campo slug + 429 con retryAfterSeconds
    mockedOrganizationsApi.createOrganization
      .mockRejectedValueOnce(makeApiError(409, 'El slug ya está en uso'))
      .mockRejectedValueOnce(makeApiError(429, 'Demasiadas solicitudes.', 12));

    await user.click(
      screen.getByRole('button', { name: /nueva organización/i }),
    );
    const createDialog = screen.getByRole('dialog');
    await user.type(within(createDialog).getByLabelText('Nombre'), 'Nueva MSP');
    await user.click(
      within(createDialog).getByRole('button', { name: 'Crear organización' }),
    );
    expect(
      await within(createDialog).findByText('El slug ya está en uso'),
    ).toBeInTheDocument();

    await user.click(
      within(createDialog).getByRole('button', { name: 'Crear organización' }),
    );
    expect(
      await within(createDialog).findByText(
        /Esperá 12 segundos antes de volver a intentar\./,
      ),
    ).toBeInTheDocument();
    await user.click(
      within(createDialog).getByRole('button', { name: 'Cancelar' }),
    );

    // 2. Las 5 precondiciones 409 en DELETE mantienen el diálogo abierto con su mensaje
    const preconditions = [
      'No se puede eliminar la organización porque tiene empresas cliente asociadas',
      'No se puede eliminar la organización porque tiene memberships activas',
      'No se puede eliminar la organización porque tiene activos de inventario no eliminados',
      'No se puede eliminar la organización porque tiene tickets asociados no eliminados',
      'No se puede eliminar la organización porque tiene tareas de mantenimiento asociadas no eliminadas',
    ];

    await user.click(
      screen.getByRole('button', { name: 'Acciones para NexoIT MSP' }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Eliminar' }));

    const deleteDialog = screen.getByRole('dialog');
    await user.type(
      within(deleteDialog).getByLabelText(/para confirmar/i),
      'nexoit-msp',
    );

    for (const message of preconditions) {
      mockedOrganizationsApi.deleteOrganization.mockRejectedValueOnce(
        makeApiError(409, message),
      );
      await user.click(
        within(deleteDialog).getByRole('button', {
          name: 'Eliminar organización',
        }),
      );
      expect(
        await within(deleteDialog).findByText(message),
      ).toBeInTheDocument();
    }

    // 3. 404 en DELETE cierra el diálogo y notifica con toast.error
    mockedOrganizationsApi.deleteOrganization.mockRejectedValueOnce(
      makeApiError(404, 'Organización no encontrada'),
    );
    await user.click(
      within(deleteDialog).getByRole('button', {
        name: 'Eliminar organización',
      }),
    );

    await waitFor(() => {
      expect(toastSpies.error).toHaveBeenCalledWith(
        'Organización no encontrada',
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // 4. Drawer con mspId: null muestra '—' y fechas formateadas
    await user.click(screen.getByRole('button', { name: 'NexoIT MSP' }));
    expect(
      await screen.findByText('Detalle de organización'),
    ).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });
});
