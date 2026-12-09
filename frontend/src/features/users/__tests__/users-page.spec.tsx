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
  MembershipRole,
  OrganizationListResponse,
  OrganizationOption,
  OrganizationResponse,
  UserListResponse,
  UserMemberResponse,
  UserSummary,
} from '@/api/generated';
import { useAuthStore } from '@/stores/auth.store';
import { organizationsApi } from '@/features/organizations/api/organizations-api';
import { UsersPage } from '../pages/users-page';
import { usersApi } from '../api/users-api';

const toastSpies = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: toastSpies,
}));

vi.mock('../api/users-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/users-api')>();
  return {
    ...actual,
    usersApi: {
      listUsers: vi.fn(),
      getUserMember: vi.fn(),
      updateUserMembership: vi.fn(),
      deleteUser: vi.fn(),
    },
  };
});

vi.mock('@/features/organizations/api/organizations-api', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('@/features/organizations/api/organizations-api')
    >();
  return {
    ...actual,
    organizationsApi: {
      ...actual.organizationsApi,
      listOrganizations: vi.fn(),
      getOrganization: vi.fn(),
    },
  };
});

const mockedUsersApi = vi.mocked(usersApi);
const mockedOrganizationsApi = vi.mocked(organizationsApi);

const mspOrgId = '11111111-1111-4111-8111-111111111111';
const clientActiveId = '22222222-2222-4222-8222-222222222222';
const clientSuspendedId = '33333333-3333-4333-8333-333333333333';
const selfUserId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const technicianUserId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const clientUserId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const suspendedUserId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const clientAdminUserId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const mspAdminUser: UserSummary = {
  id: selfUserId,
  email: 'ana.admin@nexoit.local',
  fullName: 'Ana Admin',
  platformRole: null,
};

const clientAdminUser: UserSummary = {
  id: clientAdminUserId,
  email: 'cadmin@clinica.local',
  fullName: 'Carla Admin',
  platformRole: null,
};

const activeMspOption: OrganizationOption = {
  id: mspOrgId,
  name: 'NexoIT MSP',
  slug: 'nexoit-msp',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

const activeClientOption: OrganizationOption = {
  id: clientActiveId,
  name: 'Clínica San Martín',
  slug: 'clinica-san-martin',
  type: 'CLIENT',
  mspId: mspOrgId,
  role: 'CLIENT_ADMIN',
};

const mspOrgResponse: OrganizationResponse = {
  id: mspOrgId,
  name: 'NexoIT MSP',
  slug: 'nexoit-msp',
  type: 'MSP',
  status: 'ACTIVE',
  mspId: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const clientActiveResponse: OrganizationResponse = {
  id: clientActiveId,
  name: 'Clínica San Martín',
  slug: 'clinica-san-martin',
  type: 'CLIENT',
  status: 'ACTIVE',
  mspId: mspOrgId,
  createdAt: '2026-12-02T12:00:00.000Z',
  updatedAt: '2026-12-02T12:00:00.000Z',
};

const clientSuspendedResponse: OrganizationResponse = {
  id: clientSuspendedId,
  name: 'Acme Suspendida',
  slug: 'acme-suspendida',
  type: 'CLIENT',
  status: 'SUSPENDED',
  mspId: mspOrgId,
  createdAt: '2026-12-03T15:00:00.000Z',
  updatedAt: '2026-12-04T09:30:00.000Z',
};

const orgById: Record<string, OrganizationResponse> = {
  [mspOrgId]: mspOrgResponse,
  [clientActiveId]: clientActiveResponse,
  [clientSuspendedId]: clientSuspendedResponse,
};

function makeMember(params: {
  id: string;
  email: string;
  fullName: string;
  organizationId: string;
  role: MembershipRole;
  isActive?: boolean;
  userIsActive?: boolean;
}): UserMemberResponse {
  return {
    id: params.id,
    email: params.email,
    fullName: params.fullName,
    userIsActive: params.userIsActive ?? true,
    membership: {
      id: `mem-${params.id}`,
      organizationId: params.organizationId,
      role: params.role,
      isActive: params.isActive ?? true,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  };
}

const selfMember = makeMember({
  id: selfUserId,
  email: 'ana.admin@nexoit.local',
  fullName: 'Ana Admin',
  organizationId: mspOrgId,
  role: 'MSP_ADMIN',
});

const technicianMember = makeMember({
  id: technicianUserId,
  email: 'tomas.tecnico@nexoit.local',
  fullName: 'Tomás Técnico',
  organizationId: mspOrgId,
  role: 'MSP_TECHNICIAN',
});

const clientUserMember = makeMember({
  id: clientUserId,
  email: 'carla.cliente@clinica.local',
  fullName: 'Carla Cliente',
  organizationId: clientActiveId,
  role: 'CLIENT_USER',
});

const suspendedMember = makeMember({
  id: suspendedUserId,
  email: 'sergio.suspendido@acme.local',
  fullName: 'Sergio Suspendido',
  organizationId: clientSuspendedId,
  role: 'CLIENT_USER',
});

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

function makeUserList(
  items: UserMemberResponse[],
  page = 1,
  totalPages = 1,
  total = items.length,
): UserListResponse {
  return {
    items,
    meta: { page, limit: 20, total, totalPages },
  };
}

function makeOrgList(
  items: OrganizationResponse[],
  page = 1,
  totalPages = 1,
  total = items.length,
): OrganizationListResponse {
  return {
    items,
    meta: { page, limit: 20, total, totalPages },
  };
}

function LocationSearchDisplay() {
  const location = useLocation();
  return <output data-testid="location-search">{location.search}</output>;
}

function renderUsersPage(initialEntry = '/users') {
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
            <Route path="/users" element={<UsersPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}

function authenticateAsMspAdmin() {
  useAuthStore.setState({
    status: 'authenticated',
    sessionEpoch: 1,
    accessToken: 'jwt-token',
    expiresIn: 900,
    user: mspAdminUser,
    activeOrganization: activeMspOption,
    organizations: [activeMspOption],
    isTransitioningContext: false,
  });
}

function authenticateAsClientAdmin() {
  useAuthStore.setState({
    status: 'authenticated',
    sessionEpoch: 1,
    accessToken: 'jwt-token',
    expiresIn: 900,
    user: clientAdminUser,
    activeOrganization: activeClientOption,
    organizations: [activeClientOption],
    isTransitioningContext: false,
  });
}

async function openRowActions(
  user: ReturnType<typeof userEvent.setup>,
  fullName: string,
) {
  await user.click(
    screen.getByRole('button', { name: `Acciones para ${fullName}` }),
  );
}

describe('UsersPage (integración)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authenticateAsMspAdmin();

    mockedOrganizationsApi.listOrganizations.mockResolvedValue(
      makeOrgList([mspOrgResponse, clientActiveResponse], 1, 1, 2),
    );
    mockedOrganizationsApi.getOrganization.mockImplementation((id) => {
      const organization = orgById[id];
      if (!organization) {
        return Promise.reject(
          makeApiError(404, 'Organización no encontrada'),
        );
      }
      return Promise.resolve(organization);
    });

    mockedUsersApi.listUsers.mockResolvedValue(makeUserList([]));
    mockedUsersApi.getUserMember.mockResolvedValue(selfMember);
    mockedUsersApi.updateUserMembership.mockResolvedValue(selfMember);
    mockedUsersApi.deleteUser.mockResolvedValue(undefined);
  });

  it('MSP_ADMIN en su MSP lista miembros, respeta la fila propia y edita la membresía enviando solo el delta', async () => {
    const user = userEvent.setup();

    mockedUsersApi.listUsers.mockResolvedValue(
      makeUserList([selfMember, technicianMember], 1, 1, 2),
    );

    renderUsersPage();

    expect(
      screen.getByRole('heading', { level: 1, name: 'Usuarios' }),
    ).toBeInTheDocument();

    expect(await screen.findByText('Tomás Técnico')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('location-search').textContent).toContain(
        `organizationId=${mspOrgId}`,
      );
    });

    expect(mockedUsersApi.listUsers).toHaveBeenCalledWith(
      { organizationId: mspOrgId, page: 1, limit: 20 },
      expect.any(AbortSignal),
    );

    // Filtros de rol y estado de membresía presentes para MSP_ADMIN
    expect(screen.getByLabelText('Rol')).toBeInTheDocument();
    expect(screen.getByLabelText('Estado de membresía')).toBeInTheDocument();

    // La fila del propio actor muestra el badge "Vos" y deshabilita sus acciones
    expect(screen.getByText('Vos')).toBeInTheDocument();
    await openRowActions(user, 'Ana Admin');
    expect(
      screen.getByText('No podés modificar tu propia membresía'),
    ).toBeInTheDocument();
    await user.keyboard('{Escape}');

    // Editar membresía del técnico: cambiar rol envía solo el campo modificado
    await openRowActions(user, 'Tomás Técnico');
    await user.click(
      screen.getByRole('menuitem', { name: 'Editar membresía' }),
    );

    const dialog = screen.getByRole('dialog');
    const roleSelect = within(dialog).getByLabelText('Rol');
    await user.selectOptions(roleSelect, 'MSP_ADMIN');

    const saveButton = within(dialog).getByRole('button', {
      name: 'Guardar',
    });
    await waitFor(() => expect(saveButton).toBeEnabled());
    await user.click(saveButton);

    await waitFor(() => {
      expect(mockedUsersApi.updateUserMembership).toHaveBeenCalledWith(
        technicianUserId,
        { organizationId: mspOrgId, role: 'MSP_ADMIN' },
      );
    });
    expect(toastSpies.success).toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Filtrar por rol sincroniza la URL y reinicia la página
    await user.selectOptions(screen.getByLabelText('Rol'), 'MSP_TECHNICIAN');
    await waitFor(() => {
      expect(mockedUsersApi.listUsers).toHaveBeenCalledWith(
        {
          organizationId: mspOrgId,
          page: 1,
          limit: 20,
          role: 'MSP_TECHNICIAN',
        },
        expect.any(AbortSignal),
      );
    });
    expect(screen.getByTestId('location-search').textContent).toContain(
      'role=MSP_TECHNICIAN',
    );
  });

  it('permite a MSP_ADMIN seleccionar una CLIENT como organización objetivo y deriva roles de cliente', async () => {
    const user = userEvent.setup();

    mockedUsersApi.listUsers.mockImplementation((params) => {
      if (params.organizationId === clientActiveId) {
        return Promise.resolve(makeUserList([clientUserMember], 1, 1, 1));
      }
      return Promise.resolve(makeUserList([selfMember, technicianMember]));
    });

    renderUsersPage();

    expect(await screen.findByText('Tomás Técnico')).toBeInTheDocument();

    // Esperar a que la organización por defecto se refleje en la URL antes de filtrar
    await waitFor(() => {
      expect(screen.getByTestId('location-search').textContent).toContain(
        `organizationId=${mspOrgId}`,
      );
    });

    // Filtrar por rol antes de cambiar de organización
    await user.selectOptions(screen.getByLabelText('Rol'), 'MSP_TECHNICIAN');
    await waitFor(() => {
      expect(screen.getByTestId('location-search').textContent).toContain(
        'role=MSP_TECHNICIAN',
      );
    });

    // Abrir el selector de organización objetivo
    await user.click(
      screen.getByRole('button', { name: /NexoIT MSP/ }),
    );

    const picker = screen.getByRole('dialog');
    expect(
      within(picker).getByText('Seleccionar organización'),
    ).toBeInTheDocument();

    await user.click(
      within(picker).getByRole('button', { name: /Clínica San Martín/ }),
    );

    // La selección actualiza la URL (sin page ni role) y consulta la nueva organización
    await waitFor(() => {
      expect(screen.getByTestId('location-search').textContent).toBe(
        `?organizationId=${clientActiveId}`,
      );
    });

    await waitFor(() => {
      expect(mockedUsersApi.listUsers).toHaveBeenCalledWith(
        { organizationId: clientActiveId, page: 1, limit: 20 },
        expect.any(AbortSignal),
      );
    });
    await waitFor(() => {
      expect(mockedOrganizationsApi.getOrganization).toHaveBeenCalledWith(
        clientActiveId,
        expect.anything(),
      );
    });

    // Los roles ofrecidos ahora corresponden a CLIENT
    expect(await screen.findByText('Carla Cliente')).toBeInTheDocument();
    const roleSelect = screen.getByLabelText('Rol');
    expect(
      within(roleSelect).getByRole('option', { name: 'Usuario Cliente' }),
    ).toBeInTheDocument();
    expect(
      within(roleSelect).queryByRole('option', { name: 'Técnico MSP' }),
    ).not.toBeInTheDocument();
  });

  it('permite lectura sobre una CLIENT suspendida pero deshabilita edición y baja', async () => {
    const user = userEvent.setup();

    mockedUsersApi.listUsers.mockResolvedValue(
      makeUserList([suspendedMember], 1, 1, 1),
    );

    renderUsersPage(`/users?organizationId=${clientSuspendedId}`);

    expect(await screen.findByText('Sergio Suspendido')).toBeInTheDocument();
    expect(screen.getByText('Organización suspendida')).toBeInTheDocument();

    expect(mockedUsersApi.listUsers).toHaveBeenCalledWith(
      { organizationId: clientSuspendedId, page: 1, limit: 20 },
      expect.any(AbortSignal),
    );

    await openRowActions(user, 'Sergio Suspendido');
    expect(
      screen.getByRole('menuitem', { name: 'Ver detalle' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: 'Editar membresía' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: 'Eliminar' }),
    ).not.toBeInTheDocument();
  });

  it('CLIENT_ADMIN opera sin selector ni filtro de rol sobre CLIENT_USER, edita estado y da de baja con email', async () => {
    const user = userEvent.setup();
    authenticateAsClientAdmin();

    mockedUsersApi.listUsers.mockResolvedValue(
      makeUserList([clientUserMember], 1, 1, 1),
    );
    mockedUsersApi.updateUserMembership.mockResolvedValue({
      ...clientUserMember,
      membership: { ...clientUserMember.membership, isActive: false },
    });

    renderUsersPage();

    expect(await screen.findByText('Carla Cliente')).toBeInTheDocument();

    expect(mockedUsersApi.listUsers).toHaveBeenCalledWith(
      { organizationId: clientActiveId, page: 1, limit: 20 },
      expect.any(AbortSignal),
    );

    // Sin selector interactivo ni filtro de rol; organización estática
    expect(
      screen.getByTestId('target-organization-static'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Rol')).not.toBeInTheDocument();
    expect(mockedOrganizationsApi.listOrganizations).not.toHaveBeenCalled();
    expect(
      mockedOrganizationsApi.getOrganization,
    ).not.toHaveBeenCalled();

    // Editar membresía (única opción CLIENT_USER): alternar estado activo
    await openRowActions(user, 'Carla Cliente');
    await user.click(
      screen.getByRole('menuitem', { name: 'Editar membresía' }),
    );

    const membershipDialog = screen.getByRole('dialog');
    const activeCheckbox =
      within(membershipDialog).getByLabelText('Membresía activa');
    expect(activeCheckbox).toBeChecked();
    await user.click(activeCheckbox);

    const saveButton = within(membershipDialog).getByRole('button', {
      name: 'Guardar',
    });
    await waitFor(() => expect(saveButton).toBeEnabled());
    await user.click(saveButton);

    await waitFor(() => {
      expect(mockedUsersApi.updateUserMembership).toHaveBeenCalledWith(
        clientUserId,
        { organizationId: clientActiveId, isActive: false },
      );
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Dar de baja exige escribir el email exacto
    await openRowActions(user, 'Carla Cliente');
    await user.click(screen.getByRole('menuitem', { name: 'Eliminar' }));

    const deleteDialog = screen.getByRole('dialog');
    expect(
      within(deleteDialog).getByText('Dar de baja usuario'),
    ).toBeInTheDocument();

    const confirmButton = within(deleteDialog).getByRole('button', {
      name: 'Eliminar usuario',
    });
    expect(confirmButton).toBeDisabled();

    await user.type(
      within(deleteDialog).getByPlaceholderText(clientUserMember.email),
      clientUserMember.email,
    );
    expect(confirmButton).toBeEnabled();
    await user.click(confirmButton);

    await waitFor(() => {
      expect(mockedUsersApi.deleteUser).toHaveBeenCalledWith(
        clientUserId,
        clientActiveId,
      );
    });
    expect(toastSpies.success).toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('sincroniza filtros en URLSearchParams, reinicia la página y maneja página fuera de rango', async () => {
    const user = userEvent.setup();

    const inactiveMember = makeMember({
      id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      email: 'ines.inactiva@nexoit.local',
      fullName: 'Inés Inactiva',
      organizationId: mspOrgId,
      role: 'MSP_TECHNICIAN',
      isActive: false,
    });

    mockedUsersApi.listUsers.mockResolvedValue(
      makeUserList([inactiveMember], 1, 2, 25),
    );

    renderUsersPage(`/users?organizationId=${mspOrgId}&page=5`);

    expect(
      await screen.findByText('Página fuera de rango'),
    ).toBeInTheDocument();
    expect(mockedUsersApi.listUsers).toHaveBeenCalledWith(
      { organizationId: mspOrgId, page: 5, limit: 20 },
      expect.any(AbortSignal),
    );

    await user.click(
      screen.getByRole('button', { name: 'Volver a la página 1' }),
    );
    await waitFor(() => {
      expect(mockedUsersApi.listUsers).toHaveBeenCalledWith(
        { organizationId: mspOrgId, page: 1, limit: 20 },
        expect.any(AbortSignal),
      );
    });
    expect(screen.getByTestId('location-search').textContent).not.toContain(
      'page=',
    );

    // Filtro de estado de membresía -> isActive=false y reinicio de página
    await user.selectOptions(
      screen.getByLabelText('Estado de membresía'),
      'INACTIVE',
    );
    await waitFor(() => {
      expect(mockedUsersApi.listUsers).toHaveBeenCalledWith(
        {
          organizationId: mspOrgId,
          page: 1,
          limit: 20,
          isActive: false,
        },
        expect.any(AbortSignal),
      );
    });

    // Búsqueda con debounce de 300 ms
    vi.useFakeTimers();
    try {
      const searchInput = screen.getByLabelText('Buscar');
      fireEvent.change(searchInput, { target: { value: '  ana  ' } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(350);
      });
    } finally {
      vi.useRealTimers();
    }

    await waitFor(() => {
      expect(mockedUsersApi.listUsers).toHaveBeenCalledWith(
        {
          organizationId: mspOrgId,
          page: 1,
          limit: 20,
          isActive: false,
          search: 'ana',
        },
        expect.any(AbortSignal),
      );
    });
    expect(screen.getByTestId('location-search').textContent).toContain(
      'search=ana',
    );
  });

  it('muestra inline los 409 de último admin y 429 con retryAfterSeconds, y maneja 404 al dar de baja', async () => {
    const user = userEvent.setup();

    mockedUsersApi.listUsers.mockResolvedValue(
      makeUserList([technicianMember], 1, 1, 1),
    );

    renderUsersPage();

    expect(await screen.findByText('Tomás Técnico')).toBeInTheDocument();

    // 409 de último MSP_ADMIN activo se muestra dentro del modal sin cerrarlo
    const lastAdminMessage =
      'No se puede desactivar al último MSP_ADMIN activo de la organización';
    mockedUsersApi.updateUserMembership.mockRejectedValueOnce(
      makeApiError(409, lastAdminMessage),
    );

    await openRowActions(user, 'Tomás Técnico');
    await user.click(
      screen.getByRole('menuitem', { name: 'Editar membresía' }),
    );

    let dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByLabelText('Membresía activa'));
    let saveButton = within(dialog).getByRole('button', {
      name: 'Guardar',
    });
    await waitFor(() => expect(saveButton).toBeEnabled());
    await user.click(saveButton);

    expect(
      await within(dialog).findByText(lastAdminMessage),
    ).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // 429 se formatea con retryAfterSeconds
    mockedUsersApi.updateUserMembership.mockRejectedValueOnce(
      makeApiError(429, 'Demasiadas solicitudes.', 15),
    );

    await openRowActions(user, 'Tomás Técnico');
    await user.click(
      screen.getByRole('menuitem', { name: 'Editar membresía' }),
    );

    dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByLabelText('Membresía activa'));
    saveButton = within(dialog).getByRole('button', { name: 'Guardar' });
    await waitFor(() => expect(saveButton).toBeEnabled());
    await user.click(saveButton);

    expect(
      await within(dialog).findByText(
        /Esperá 15 segundos antes de volver a intentar\./,
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // 404 al dar de baja cierra el diálogo y notifica con toast.error
    mockedUsersApi.deleteUser.mockRejectedValueOnce(
      makeApiError(404, 'Usuario no encontrado'),
    );

    await openRowActions(user, 'Tomás Técnico');
    await user.click(screen.getByRole('menuitem', { name: 'Eliminar' }));

    const deleteDialog = screen.getByRole('dialog');
    await user.type(
      within(deleteDialog).getByPlaceholderText(technicianMember.email),
      technicianMember.email,
    );
    await user.click(
      within(deleteDialog).getByRole('button', { name: 'Eliminar usuario' }),
    );

    await waitFor(() => {
      expect(toastSpies.error).toHaveBeenCalledWith('Usuario no encontrado');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});
