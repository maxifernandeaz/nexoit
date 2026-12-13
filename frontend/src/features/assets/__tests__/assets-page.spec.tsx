import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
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
  AssetListResponse,
  AssetResponse,
  OrganizationListResponse,
  OrganizationOption,
  OrganizationResponse,
  UserListResponse,
  UserMemberResponse,
  UserSummary,
} from '@/api/generated';
import { organizationsApi } from '@/features/organizations/api/organizations-api';
import { usersApi } from '@/features/users/api/users-api';
import { useAuthStore } from '@/stores/auth.store';
import { assetsApi } from '../api/assets-api';
import { AssetsPage } from '../pages/assets-page';

const toastSpies = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: toastSpies,
}));

vi.mock('../api/assets-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/assets-api')>();
  return {
    ...actual,
    assetsApi: {
      listAssets: vi.fn(),
      getAsset: vi.fn(),
      createAsset: vi.fn(),
      updateAsset: vi.fn(),
      deleteAsset: vi.fn(),
    },
  };
});

vi.mock(
  '@/features/organizations/api/organizations-api',
  async (importOriginal) => {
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
  },
);

vi.mock('@/features/users/api/users-api', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/features/users/api/users-api')>();
  return {
    ...actual,
    usersApi: {
      ...actual.usersApi,
      listUsers: vi.fn(),
    },
  };
});

const mockedAssetsApi = vi.mocked(assetsApi);
const mockedOrganizationsApi = vi.mocked(organizationsApi);
const mockedUsersApi = vi.mocked(usersApi);

const mspOrgId = '11111111-1111-4111-8111-111111111111';
const clientActiveId = '22222222-2222-4222-8222-222222222222';
const clientSuspendedId = '33333333-3333-4333-8333-333333333333';

const assetActiveId = 'aaaa1111-1111-4111-8111-111111111111';
const assetRetiredId = 'bbbb2222-2222-4222-8222-222222222222';
const assetNoTagId = 'cccc3333-3333-4333-8333-333333333333';

const mspAdminUserId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const mspTechUserId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const clientAdminUserId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const clientUserUserId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const assigneeUserId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

const mspAdminUser: UserSummary = {
  id: mspAdminUserId,
  email: 'ana.admin@nexoit.local',
  fullName: 'Ana Admin',
  platformRole: null,
};

const mspTechUser: UserSummary = {
  id: mspTechUserId,
  email: 'tomas.tecnico@nexoit.local',
  fullName: 'Tomás Técnico',
  platformRole: null,
};

const clientAdminUser: UserSummary = {
  id: clientAdminUserId,
  email: 'carla.admin@clinica.local',
  fullName: 'Carla Admin',
  platformRole: null,
};

const clientRegularUser: UserSummary = {
  id: clientUserUserId,
  email: 'lucas.usuario@clinica.local',
  fullName: 'Lucas Usuario',
  platformRole: null,
};

const activeMspAdminOption: OrganizationOption = {
  id: mspOrgId,
  name: 'NexoIT MSP',
  slug: 'nexoit-msp',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

const activeMspTechOption: OrganizationOption = {
  id: mspOrgId,
  name: 'NexoIT MSP',
  slug: 'nexoit-msp',
  type: 'MSP',
  mspId: null,
  role: 'MSP_TECHNICIAN',
};

const activeClientAdminOption: OrganizationOption = {
  id: clientActiveId,
  name: 'Clínica San Martín',
  slug: 'clinica-san-martin',
  type: 'CLIENT',
  mspId: mspOrgId,
  role: 'CLIENT_ADMIN',
};

const activeClientUserOption: OrganizationOption = {
  id: clientActiveId,
  name: 'Clínica San Martín',
  slug: 'clinica-san-martin',
  type: 'CLIENT',
  mspId: mspOrgId,
  role: 'CLIENT_USER',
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

function makeAsset(
  overrides: Partial<AssetResponse> & { id: string; name: string },
): AssetResponse {
  const organizationId = overrides.organizationId ?? clientActiveId;
  return {
    organizationId,
    organization: {
      id: organizationId,
      name:
        organizationId === clientSuspendedId
          ? 'Acme Suspendida'
          : 'Clínica San Martín',
      slug:
        organizationId === clientSuspendedId
          ? 'acme-suspendida'
          : 'clinica-san-martin',
      status: organizationId === clientSuspendedId ? 'SUSPENDED' : 'ACTIVE',
    },
    assetTag: 'NB-001',
    category: 'LAPTOP',
    status: 'ACTIVE',
    assignedUserId: assigneeUserId,
    assignedUser: {
      id: assigneeUserId,
      fullName: 'Laura Gómez',
      email: 'laura.gomez@clinica.local',
    },
    brand: 'Dell',
    model: 'Latitude 5540',
    serialNumber: 'SN-12345',
    location: 'Piso 2',
    notes: 'Equipo asignado a recepción',
    specifications: { ram_gb: 16, ssd: true, os: 'Windows 11' },
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-02T10:00:00.000Z',
    ...overrides,
  };
}

const activeAsset = makeAsset({
  id: assetActiveId,
  name: 'Laptop Dell Latitude 5540',
  assetTag: 'NB-001',
});

const retiredAsset = makeAsset({
  id: assetRetiredId,
  name: 'Servidor Antiguo HP',
  assetTag: 'SRV-099',
  category: 'SERVER',
  status: 'RETIRED',
  assignedUserId: null,
  assignedUser: null,
  location: 'Depósito',
  specifications: null,
});

const noTagAsset = makeAsset({
  id: assetNoTagId,
  name: 'Monitor LG 27',
  assetTag: null,
  category: 'PERIPHERAL',
  status: 'IN_STOCK',
  assignedUserId: null,
  assignedUser: null,
  location: 'Pañol',
  specifications: null,
});

const activeClientMember: UserMemberResponse = {
  id: assigneeUserId,
  email: 'laura.gomez@clinica.local',
  fullName: 'Laura Gómez',
  userIsActive: true,
  membership: {
    id: 'mem-1',
    organizationId: clientActiveId,
    role: 'CLIENT_USER',
    isActive: true,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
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
    isNetworkError: status === 0,
    isTimeout: false,
    isAborted: false,
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
  };
}

function makeAssetList(
  items: AssetResponse[],
  page = 1,
  totalPages = 1,
  total = items.length,
): AssetListResponse {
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

function makeUserList(items: UserMemberResponse[]): UserListResponse {
  return {
    items,
    meta: { page: 1, limit: 20, total: items.length, totalPages: 1 },
  };
}

function LocationSearchDisplay() {
  const location = useLocation();
  return <output data-testid="location-search">{location.search}</output>;
}

function renderAssetsPage(initialEntry = '/assets') {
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
            <Route path="/assets" element={<AssetsPage />} />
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
    activeOrganization: activeMspAdminOption,
    organizations: [activeMspAdminOption],
    isTransitioningContext: false,
  });
}

function authenticateAsMspTechnician() {
  useAuthStore.setState({
    status: 'authenticated',
    sessionEpoch: 1,
    accessToken: 'jwt-token',
    expiresIn: 900,
    user: mspTechUser,
    activeOrganization: activeMspTechOption,
    organizations: [activeMspTechOption],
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
    activeOrganization: activeClientAdminOption,
    organizations: [activeClientAdminOption],
    isTransitioningContext: false,
  });
}

function authenticateAsClientUser() {
  useAuthStore.setState({
    status: 'authenticated',
    sessionEpoch: 1,
    accessToken: 'jwt-token',
    expiresIn: 900,
    user: clientRegularUser,
    activeOrganization: activeClientUserOption,
    organizations: [activeClientUserOption],
    isTransitioningContext: false,
  });
}

async function openRowActions(
  user: ReturnType<typeof userEvent.setup>,
  assetName: string,
) {
  await user.click(
    screen.getByRole('button', { name: `Acciones para ${assetName}` }),
  );
}

describe('AssetsPage (integración)', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockedOrganizationsApi.listOrganizations.mockResolvedValue(
      makeOrgList([
        mspOrgResponse,
        clientActiveResponse,
        clientSuspendedResponse,
      ]),
    );
    mockedOrganizationsApi.getOrganization.mockImplementation(async (id) => {
      const org = orgById[id];
      if (!org) {
        throw makeApiError(404, 'Organización no encontrada');
      }
      return org;
    });

    mockedAssetsApi.listAssets.mockResolvedValue(makeAssetList([activeAsset]));
    mockedAssetsApi.getAsset.mockResolvedValue(activeAsset);
    mockedAssetsApi.createAsset.mockResolvedValue(activeAsset);
    mockedAssetsApi.updateAsset.mockResolvedValue(activeAsset);
    mockedAssetsApi.deleteAsset.mockResolvedValue(undefined);

    mockedUsersApi.listUsers.mockResolvedValue(
      makeUserList([activeClientMember]),
    );
  });

  describe('MSP_ADMIN — selección de empresa cliente sin default', () => {
    it('renderiza <h1>Inventario IT</h1> sin default de CLIENT y no consulta /assets hasta seleccionar una', async () => {
      authenticateAsMspAdmin();
      const user = userEvent.setup();

      renderAssetsPage('/assets');

      expect(
        screen.getByRole('heading', { level: 1, name: 'Inventario IT' }),
      ).toBeInTheDocument();
      expect(
        await screen.findByRole('heading', {
          level: 2,
          name: 'Seleccioná una empresa cliente',
        }),
      ).toBeInTheDocument();
      expect(mockedAssetsApi.listAssets).not.toHaveBeenCalled();

      const selectorButton = screen.getByRole('button', {
        name: /Seleccioná una empresa cliente/i,
      });
      await user.click(selectorButton);

      const dialog = await screen.findByRole('dialog');
      expect(
        within(dialog).queryByText('NexoIT MSP'),
      ).not.toBeInTheDocument();

      await user.click(
        within(dialog).getByRole('button', { name: /Clínica San Martín/i }),
      );

      await waitFor(() => {
        expect(mockedAssetsApi.listAssets).toHaveBeenCalledWith(
          {
            organizationId: clientActiveId,
            page: 1,
            limit: 20,
          },
          expect.anything(),
        );
      });

      expect(screen.getByTestId('location-search').textContent).toContain(
        `organizationId=${clientActiveId}`,
      );
      expect(
        await screen.findByText('Laptop Dell Latitude 5540'),
      ).toBeInTheDocument();
    });

    it('muestra "No hay empresas cliente disponibles" cuando la MSP no tiene clientes', async () => {
      authenticateAsMspAdmin();
      mockedOrganizationsApi.listOrganizations.mockResolvedValue(
        makeOrgList([mspOrgResponse]),
      );

      renderAssetsPage('/assets');

      expect(
        await screen.findByRole('heading', {
          level: 2,
          name: 'No hay empresas cliente disponibles',
        }),
      ).toBeInTheDocument();
      expect(mockedAssetsApi.listAssets).not.toHaveBeenCalled();
    });

    it('descarta organizationId de tipo MSP o inexistente (404) y vuelve al estado vacío', async () => {
      authenticateAsMspAdmin();

      renderAssetsPage(`/assets?organizationId=${mspOrgId}`);

      expect(
        await screen.findByRole('heading', {
          level: 2,
          name: 'Seleccioná una empresa cliente',
        }),
      ).toBeInTheDocument();
      expect(mockedAssetsApi.listAssets).not.toHaveBeenCalled();

      renderAssetsPage(
        '/assets?organizationId=99999999-9999-4999-8999-999999999999',
      );

      await waitFor(() => {
        expect(toastSpies.error).toHaveBeenCalledWith(
          'Organización no encontrada',
        );
      });
    });
  });

  describe('MSP_TECHNICIAN — sin eliminar y responsable de solo lectura', () => {
    it('permite alta y edición, oculta Eliminar y deja el responsable en solo lectura', async () => {
      authenticateAsMspTechnician();
      const user = userEvent.setup();

      renderAssetsPage(`/assets?organizationId=${clientActiveId}`);

      expect(
        await screen.findByText('Laptop Dell Latitude 5540'),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Nuevo activo' }),
      ).toBeInTheDocument();

      await openRowActions(user, 'Laptop Dell Latitude 5540');
      expect(
        screen.getByRole('menuitem', { name: 'Ver detalle' }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('menuitem', { name: 'Editar' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('menuitem', { name: 'Eliminar' }),
      ).not.toBeInTheDocument();

      await user.click(screen.getByRole('menuitem', { name: 'Editar' }));

      const dialog = await screen.findByRole('dialog', {
        name: 'Editar activo',
      });
      expect(within(dialog).getByText('Laura Gómez')).toBeInTheDocument();
      expect(
        within(dialog).queryByRole('button', { name: /Cambiar|Seleccionar/i }),
      ).not.toBeInTheDocument();
      expect(mockedUsersApi.listUsers).not.toHaveBeenCalled();
    });
  });

  describe('CLIENT_ADMIN — CRUD completo con status null en sesión CLIENT', () => {
    it('usa activeOrganization como etiqueta estática sin consultar /organizations y permite CRUD', async () => {
      authenticateAsClientAdmin();
      const user = userEvent.setup();

      renderAssetsPage('/assets');

      expect(
        await screen.findByText('Laptop Dell Latitude 5540'),
      ).toBeInTheDocument();
      expect(
        screen.getByTestId('target-organization-static'),
      ).toHaveTextContent('Clínica San Martín');
      expect(mockedOrganizationsApi.getOrganization).not.toHaveBeenCalled();
      expect(mockedOrganizationsApi.listOrganizations).not.toHaveBeenCalled();

      expect(
        screen.getByRole('button', { name: 'Nuevo activo' }),
      ).toBeEnabled();

      await openRowActions(user, 'Laptop Dell Latitude 5540');
      expect(
        screen.getByRole('menuitem', { name: 'Ver detalle' }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('menuitem', { name: 'Editar' }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('menuitem', { name: 'Eliminar' }),
      ).toBeInTheDocument();
    });
  });

  describe('CLIENT_USER — solo lectura', () => {
    it('muestra listado y detalle pero oculta Nuevo activo, Editar y Eliminar', async () => {
      authenticateAsClientUser();
      const user = userEvent.setup();

      renderAssetsPage('/assets');

      expect(
        await screen.findByText('Laptop Dell Latitude 5540'),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Nuevo activo' }),
      ).not.toBeInTheDocument();

      await openRowActions(user, 'Laptop Dell Latitude 5540');
      expect(
        screen.getByRole('menuitem', { name: 'Ver detalle' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('menuitem', { name: 'Editar' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('menuitem', { name: 'Eliminar' }),
      ).not.toBeInTheDocument();

      await user.click(screen.getByRole('menuitem', { name: 'Ver detalle' }));

      await waitFor(() => {
        expect(mockedAssetsApi.getAsset).toHaveBeenCalledWith(
          assetActiveId,
          expect.anything(),
        );
      });

      const sheet = await screen.findByRole('dialog');
      expect(within(sheet).getByText('Detalle de activo')).toBeInTheDocument();
      expect(within(sheet).getByText('ram_gb')).toBeInTheDocument();
      expect(
        within(sheet).queryByRole('button', { name: 'Editar' }),
      ).not.toBeInTheDocument();
      expect(
        within(sheet).queryByRole('button', { name: 'Eliminar' }),
      ).not.toBeInTheDocument();
    });
  });

  describe('Filtros, búsqueda y paginación en URL', () => {
    it('sincroniza búsqueda, categoría, estado y asignación, y reinicia page a 1', async () => {
      authenticateAsClientAdmin();
      const user = userEvent.setup();

      renderAssetsPage('/assets?page=3');

      await waitFor(() => {
        expect(mockedAssetsApi.listAssets).toHaveBeenCalledWith(
          { organizationId: clientActiveId, page: 3, limit: 20 },
          expect.anything(),
        );
      });

      await user.selectOptions(screen.getByLabelText('Categoría'), 'SERVER');

      await waitFor(() => {
        expect(mockedAssetsApi.listAssets).toHaveBeenCalledWith(
          {
            organizationId: clientActiveId,
            page: 1,
            limit: 20,
            category: 'SERVER',
          },
          expect.anything(),
        );
      });
      expect(screen.getByTestId('location-search').textContent).not.toContain(
        'page=3',
      );

      await user.selectOptions(
        screen.getByLabelText('Estado'),
        'IN_MAINTENANCE',
      );
      await user.selectOptions(screen.getByLabelText('Asignación'), 'ASSIGNED');

      await waitFor(() => {
        expect(mockedAssetsApi.listAssets).toHaveBeenCalledWith(
          {
            organizationId: clientActiveId,
            page: 1,
            limit: 20,
            category: 'SERVER',
            status: 'IN_MAINTENANCE',
            unassigned: false,
          },
          expect.anything(),
        );
      });

      await user.selectOptions(
        screen.getByLabelText('Asignación'),
        'UNASSIGNED',
      );
      await user.type(screen.getByLabelText('Buscar'), 'Dell');

      await waitFor(() => {
        expect(mockedAssetsApi.listAssets).toHaveBeenCalledWith(
          {
            organizationId: clientActiveId,
            page: 1,
            limit: 20,
            category: 'SERVER',
            status: 'IN_MAINTENANCE',
            unassigned: true,
            search: 'Dell',
          },
          expect.anything(),
        );
      });
    });

    it('muestra estado de página fuera de rango y permite volver a la página 1', async () => {
      authenticateAsClientAdmin();
      mockedAssetsApi.listAssets.mockResolvedValue(
        makeAssetList([], 4, 2, 25),
      );
      const user = userEvent.setup();

      renderAssetsPage('/assets?page=4');

      expect(
        await screen.findByRole('heading', {
          level: 2,
          name: 'Página fuera de rango',
        }),
      ).toBeInTheDocument();

      await user.click(
        screen.getByRole('button', { name: 'Volver a la página 1' }),
      );

      expect(screen.getByTestId('location-search').textContent).toBe('');
    });
  });

  describe('Alta de activo y manejo de 409 de assetTag', () => {
    it('crea un activo con especificaciones y responsable, y limpia responsable al elegir IN_STOCK', async () => {
      authenticateAsClientAdmin();
      const user = userEvent.setup();

      renderAssetsPage('/assets');
      await screen.findByText('Laptop Dell Latitude 5540');

      await user.click(screen.getByRole('button', { name: 'Nuevo activo' }));
      const dialog = await screen.findByRole('dialog', {
        name: 'Nuevo activo',
      });

      await user.type(
        within(dialog).getByLabelText('Nombre *'),
        '  Switch Cisco 2960  ',
      );
      await user.type(
        within(dialog).getByLabelText('Etiqueta de activo'),
        '  sw-010  ',
      );
      await user.selectOptions(
        within(dialog).getByLabelText('Categoría *'),
        'NETWORK',
      );

      // Seleccionar responsable
      await user.click(within(dialog).getByRole('button', { name: 'Seleccionar' }));
      await user.click(
        await within(dialog).findByRole('button', { name: /Laura Gómez/i }),
      );
      expect(within(dialog).getByText('Laura Gómez')).toBeInTheDocument();

      // Cambiar a IN_STOCK limpia el responsable y deshabilita el picker
      await user.selectOptions(
        within(dialog).getByLabelText('Estado *'),
        'IN_STOCK',
      );
      expect(
        within(dialog).getByText('Sin responsable asignado'),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole('button', { name: 'Seleccionar' }),
      ).toBeDisabled();

      // Volver a ACTIVE y agregar especificación
      await user.selectOptions(
        within(dialog).getByLabelText('Estado *'),
        'ACTIVE',
      );
      await user.click(
        within(dialog).getByRole('button', { name: 'Agregar especificación' }),
      );
      await user.type(within(dialog).getByLabelText('Clave #1'), 'ports');
      await user.selectOptions(within(dialog).getByLabelText('Tipo'), 'number');
      await user.type(within(dialog).getByLabelText('Valor'), '24');

      await user.click(
        within(dialog).getByRole('button', { name: 'Crear activo' }),
      );

      await waitFor(() => {
        expect(mockedAssetsApi.createAsset).toHaveBeenCalledWith({
          organizationId: clientActiveId,
          name: 'Switch Cisco 2960',
          assetTag: 'SW-010',
          category: 'NETWORK',
          status: 'ACTIVE',
          assignedUserId: null,
          brand: null,
          model: null,
          serialNumber: null,
          location: null,
          notes: null,
          specifications: { ports: 24 },
        });
      });
      expect(toastSpies.success).toHaveBeenCalledWith(
        'Activo creado correctamente',
      );
    });

    it('muestra error 409 de assetTag duplicado en el campo sin cerrar el modal', async () => {
      authenticateAsClientAdmin();
      mockedAssetsApi.createAsset.mockRejectedValueOnce(
        makeApiError(409, 'Ya existe un activo con la etiqueta NB-001'),
      );
      const user = userEvent.setup();

      renderAssetsPage('/assets');
      await screen.findByText('Laptop Dell Latitude 5540');

      await user.click(screen.getByRole('button', { name: 'Nuevo activo' }));
      const dialog = await screen.findByRole('dialog', {
        name: 'Nuevo activo',
      });

      await user.type(within(dialog).getByLabelText('Nombre *'), 'Notebook X');
      await user.type(
        within(dialog).getByLabelText('Etiqueta de activo'),
        'nb-001',
      );
      await user.click(
        within(dialog).getByRole('button', { name: 'Crear activo' }),
      );

      expect(
        await within(dialog).findByText(
          'Ya existe un activo con la etiqueta NB-001',
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('dialog', { name: 'Nuevo activo' }),
      ).toBeInTheDocument();
    });
  });

  describe('Edición delta, estado RETIRED y conflicto 409', () => {
    it('deshabilita Guardar sin cambios y envía solo el delta en PATCH', async () => {
      authenticateAsClientAdmin();
      const user = userEvent.setup();

      renderAssetsPage('/assets');
      await screen.findByText('Laptop Dell Latitude 5540');

      await openRowActions(user, 'Laptop Dell Latitude 5540');
      await user.click(screen.getByRole('menuitem', { name: 'Editar' }));

      const dialog = await screen.findByRole('dialog', {
        name: 'Editar activo',
      });
      const saveButton = within(dialog).getByRole('button', { name: 'Guardar' });
      expect(saveButton).toBeDisabled();

      const locationInput = within(dialog).getByLabelText('Ubicación');
      await user.clear(locationInput);
      await user.type(locationInput, 'Piso 3');
      await user.selectOptions(
        within(dialog).getByLabelText('Estado *'),
        'IN_STOCK',
      );

      expect(saveButton).toBeEnabled();
      await user.click(saveButton);

      await waitFor(() => {
        expect(mockedAssetsApi.updateAsset).toHaveBeenCalledWith(
          assetActiveId,
          {
            status: 'IN_STOCK',
            assignedUserId: null,
            location: 'Piso 3',
          },
        );
      });
      expect(toastSpies.success).toHaveBeenCalledWith(
        'Activo actualizado correctamente',
      );
    });

    it('bloquea el cambio de estado si el activo es RETIRED y muestra 409 inline', async () => {
      authenticateAsClientAdmin();
      mockedAssetsApi.listAssets.mockResolvedValue(
        makeAssetList([retiredAsset]),
      );
      mockedAssetsApi.updateAsset.mockRejectedValueOnce(
        makeApiError(409, 'Un activo retirado no puede reactivarse'),
      );
      const user = userEvent.setup();

      renderAssetsPage('/assets');
      await screen.findByText('Servidor Antiguo HP');

      await openRowActions(user, 'Servidor Antiguo HP');
      await user.click(screen.getByRole('menuitem', { name: 'Editar' }));

      const dialog = await screen.findByRole('dialog', {
        name: 'Editar activo',
      });
      expect(within(dialog).getByLabelText('Estado *')).toBeDisabled();

      const notesInput = within(dialog).getByLabelText('Notas');
      await user.type(notesInput, ' - verificado');
      await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));

      expect(
        await within(dialog).findByText(
          'Un activo retirado no puede reactivarse',
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('dialog', { name: 'Editar activo' }),
      ).toBeInTheDocument();
    });
  });

  describe('Baja lógica con confirmación reforzada', () => {
    it('exige escribir el assetTag exacto o el name si falta assetTag y ejecuta DELETE', async () => {
      authenticateAsClientAdmin();
      mockedAssetsApi.listAssets.mockResolvedValue(
        makeAssetList([activeAsset, noTagAsset]),
      );
      const user = userEvent.setup();

      renderAssetsPage('/assets');
      await screen.findByText('Monitor LG 27');

      await openRowActions(user, 'Monitor LG 27');
      await user.click(screen.getByRole('menuitem', { name: 'Eliminar' }));

      const dialog = await screen.findByRole('dialog', {
        name: 'Dar de baja activo',
      });
      const confirmBtn = within(dialog).getByRole('button', {
        name: 'Eliminar activo',
      });
      expect(confirmBtn).toBeDisabled();

      await user.type(
        within(dialog).getByLabelText(/para confirmar/i),
        'Monitor LG 27',
      );
      expect(confirmBtn).toBeEnabled();

      await user.click(confirmBtn);

      await waitFor(() => {
        expect(mockedAssetsApi.deleteAsset).toHaveBeenCalledWith(assetNoTagId);
      });
      expect(toastSpies.success).toHaveBeenCalledWith(
        'Activo eliminado correctamente',
      );
    });
  });

  describe('CLIENT SUSPENDED y errores 404 / 429 / red', () => {
    it('en CLIENT SUSPENDED muestra aviso, permite lectura y deshabilita mutaciones', async () => {
      authenticateAsMspAdmin();
      const suspendedAsset = makeAsset({
        id: 'dddd4444-4444-4444-8444-444444444444',
        organizationId: clientSuspendedId,
        name: 'Router Sucursal',
        assetTag: 'RTR-01',
      });
      mockedAssetsApi.listAssets.mockResolvedValue(
        makeAssetList([suspendedAsset]),
      );
      const user = userEvent.setup();

      renderAssetsPage(`/assets?organizationId=${clientSuspendedId}`);

      expect(
        await screen.findByText('Organización suspendida'),
      ).toBeInTheDocument();
      expect(await screen.findByText('Router Sucursal')).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Nuevo activo' }),
      ).toBeDisabled();

      await openRowActions(user, 'Router Sucursal');
      expect(
        screen.getByRole('menuitem', { name: 'Ver detalle' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('menuitem', { name: 'Editar' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('menuitem', { name: 'Eliminar' }),
      ).not.toBeInTheDocument();
    });

    it('maneja 404 al abrir detalle, 503 recuperable en listado y 429 en mutación', async () => {
      authenticateAsClientAdmin();
      const user = userEvent.setup();

      // 503 en listado + reintento
      mockedAssetsApi.listAssets
        .mockRejectedValueOnce(makeApiError(503, 'Servicio no disponible'))
        .mockResolvedValueOnce(makeAssetList([activeAsset]));

      renderAssetsPage('/assets');

      expect(
        await screen.findByText('No pudimos cargar el inventario'),
      ).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Reintentar' }));
      expect(
        await screen.findByText('Laptop Dell Latitude 5540'),
      ).toBeInTheDocument();

      // 404 al abrir detalle
      mockedAssetsApi.getAsset.mockRejectedValueOnce(
        makeApiError(404, 'Activo no encontrado'),
      );
      await user.click(
        screen.getByRole('button', { name: 'Laptop Dell Latitude 5540' }),
      );
      await waitFor(() => {
        expect(toastSpies.error).toHaveBeenCalledWith('Activo no encontrado');
      });

      // 429 con retryAfterSeconds en alta
      mockedAssetsApi.createAsset.mockRejectedValueOnce(
        makeApiError(429, 'Demasiadas solicitudes', 30),
      );
      await user.click(screen.getByRole('button', { name: 'Nuevo activo' }));
      const dialog = await screen.findByRole('dialog', {
        name: 'Nuevo activo',
      });
      await user.type(within(dialog).getByLabelText('Nombre *'), 'Impresora');
      await user.click(
        within(dialog).getByRole('button', { name: 'Crear activo' }),
      );

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        /30/,
      );
    });
  });
});
