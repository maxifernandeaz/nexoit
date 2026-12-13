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
import type {
  AssetListResponse,
  MaintenanceTaskListResponse,
  MaintenanceTaskResponse,
  OrganizationListResponse,
  OrganizationOption,
  UserListResponse,
  UserSummary,
} from '@/api/generated';
import { assetsApi } from '@/features/assets/api/assets-api';
import { organizationsApi } from '@/features/organizations/api/organizations-api';
import { usersApi } from '@/features/users/api/users-api';
import { useAuthStore } from '@/stores/auth.store';
import { maintenanceApi } from '../api/maintenance-api';
import { MaintenancePage } from '../pages/maintenance-page';

const toastSpies = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: toastSpies,
}));

vi.mock('../api/maintenance-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/maintenance-api')>();
  return {
    ...actual,
    maintenanceApi: {
      listMaintenanceTasks: vi.fn(),
      getMaintenanceTask: vi.fn(),
      createMaintenanceTask: vi.fn(),
      updateMaintenanceTask: vi.fn(),
      deleteMaintenanceTask: vi.fn(),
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

vi.mock('@/features/assets/api/assets-api', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/features/assets/api/assets-api')>();
  return {
    ...actual,
    assetsApi: {
      ...actual.assetsApi,
      listAssets: vi.fn(),
    },
  };
});

const MSP_ID = '11111111-1111-4111-8111-111111111111';
const CLIENT_A_ID = '22222222-2222-4222-8222-222222222222';
const CLIENT_SUSP_ID = '33333333-3333-4333-8333-333333333333';
const TASK_1_ID = '44444444-4444-4444-8444-444444444441';
const TASK_2_ID = '44444444-4444-4444-8444-444444444442';
const MSP_ADMIN_USER_ID = '55555555-5555-4555-8555-555555555551';
const MSP_TECH_USER_ID = '55555555-5555-4555-8555-555555555552';
const CLIENT_USER_ID = '55555555-5555-4555-8555-555555555553';
const ASSET_ID = '66666666-6666-4666-8666-666666666661';

function makeTask(
  overrides: Partial<MaintenanceTaskResponse> = {},
): MaintenanceTaskResponse {
  return {
    id: TASK_1_ID,
    organizationId: CLIENT_A_ID,
    organization: {
      id: CLIENT_A_ID,
      name: 'Acme Corp',
      slug: 'acme-corp',
      status: 'ACTIVE',
    },
    taskNumber: 1,
    code: 'MNT-0001',
    title: 'Revisión mensual de respaldos',
    description: 'Verificar integridad de snapshots.',
    status: 'SCHEDULED',
    priority: 'MEDIUM',
    frequency: 'MONTHLY',
    scheduledAt: '2026-12-20T14:00:00.000Z',
    startedAt: null,
    completedAt: null,
    cancelledAt: null,
    completionNotes: null,
    cancellationReason: null,
    isOverdue: false,
    createdByUserId: MSP_ADMIN_USER_ID,
    createdBy: { id: MSP_ADMIN_USER_ID, fullName: 'Admin MSP' },
    assignedToId: MSP_TECH_USER_ID,
    assignedTo: { id: MSP_TECH_USER_ID, fullName: 'Técnico MSP' },
    assetId: ASSET_ID,
    asset: {
      id: ASSET_ID,
      name: 'Servidor Principal',
      assetTag: 'SRV-001',
      category: 'SERVER',
      status: 'ACTIVE',
    },
    previousTaskId: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location-search">{location.search}</div>;
}

function renderMaintenancePage(initialEntry = '/maintenance') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route
            path="/maintenance"
            element={
              <>
                <MaintenancePage />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('MaintenancePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    const orgList: OrganizationListResponse = {
      items: [
        {
          id: CLIENT_A_ID,
          name: 'Acme Corp',
          slug: 'acme-corp',
          type: 'CLIENT',
          status: 'ACTIVE',
          mspId: MSP_ID,
          createdAt: '2026-11-01T00:00:00.000Z',
          updatedAt: '2026-11-01T00:00:00.000Z',
        },
      ],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    };

    const userList: UserListResponse = {
      items: [
        {
          id: MSP_TECH_USER_ID,
          email: 'tech@nexoit.local',
          fullName: 'Técnico MSP',
          userIsActive: true,
          createdAt: '2026-11-01T00:00:00.000Z',
          updatedAt: '2026-11-01T00:00:00.000Z',
          membership: {
            id: 'mem-1',
            organizationId: MSP_ID,
            role: 'MSP_TECHNICIAN',
            isActive: true,
            createdAt: '2026-11-01T00:00:00.000Z',
            updatedAt: '2026-11-01T00:00:00.000Z',
          },
        },
      ],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    };

    const assetList: AssetListResponse = {
      items: [
        {
          id: ASSET_ID,
          organizationId: CLIENT_A_ID,
          organization: {
            id: CLIENT_A_ID,
            name: 'Acme Corp',
            slug: 'acme-corp',
            status: 'ACTIVE',
          },
          name: 'Servidor Principal',
          assetTag: 'SRV-001',
          category: 'SERVER',
          status: 'ACTIVE',
          serialNumber: null,
          brand: null,
          model: null,
          notes: null,
          specifications: null,
          assignedUserId: null,
          assignedUser: null,
          createdAt: '2026-11-01T00:00:00.000Z',
          updatedAt: '2026-11-01T00:00:00.000Z',
        },
      ],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    };

    vi.mocked(organizationsApi.listOrganizations).mockResolvedValue(orgList);
    vi.mocked(usersApi.listUsers).mockResolvedValue(userList);
    vi.mocked(assetsApi.listAssets).mockResolvedValue(assetList);
  });

  it('MSP_ADMIN: renderiza listado agregado, badge Vencida, sincroniza filtros en URL y permite completar tarea recurrente con toast', async () => {
    const user = userEvent.setup();
    const mspAdminOrg: OrganizationOption = {
      id: MSP_ID,
      name: 'Nexo MSP',
      slug: 'nexo-msp',
      type: 'MSP',
      mspId: null,
      role: 'MSP_ADMIN',
    };
    const adminUser: UserSummary = {
      id: MSP_ADMIN_USER_ID,
      email: 'admin@nexoit.local',
      fullName: 'Admin MSP',
      platformRole: null,
    };

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt-admin',
      user: adminUser,
      activeOrganization: mspAdminOrg,
      organizations: [mspAdminOrg],
    });

    const overdueTask = makeTask({ isOverdue: true, frequency: 'MONTHLY' });
    const listResponse: MaintenanceTaskListResponse = {
      items: [overdueTask],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    };

    vi.mocked(maintenanceApi.listMaintenanceTasks).mockResolvedValue(
      listResponse,
    );
    vi.mocked(maintenanceApi.getMaintenanceTask).mockResolvedValue(overdueTask);
    vi.mocked(maintenanceApi.updateMaintenanceTask).mockResolvedValueOnce({
      ...overdueTask,
      status: 'COMPLETED',
      isOverdue: false,
      completedAt: '2026-12-20T15:00:00.000Z',
      completionNotes: 'Discos OK',
    });

    renderMaintenancePage();

    expect(
      screen.getByRole('heading', { name: 'Mantenimiento preventivo' }),
    ).toBeInTheDocument();

    expect(await screen.findByText('MNT-0001')).toBeInTheDocument();
    expect(screen.getByText('Vencida')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Nueva tarea/i }),
    ).toBeInTheDocument();

    await user.selectOptions(
      screen.getByLabelText('Filtrar por vencimiento'),
      'OVERDUE',
    );
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).toHaveTextContent(
        'overdue=OVERDUE',
      ),
    );

    await user.click(screen.getByRole('button', { name: 'MNT-0001' }));
    const sheet = await screen.findByRole('dialog');
    await user.click(within(sheet).getByRole('button', { name: /Completar/i }));

    const completeDialog = await screen.findByRole('dialog', {
      name: /Completar tarea MNT-0001/i,
    });
    await user.type(
      within(completeDialog).getByLabelText(/Notas de cierre/i),
      'Discos OK',
    );
    await user.click(
      within(completeDialog).getByRole('button', {
        name: /Confirmar cierre/i,
      }),
    );

    await waitFor(() =>
      expect(maintenanceApi.updateMaintenanceTask).toHaveBeenCalledWith(
        TASK_1_ID,
        {
          status: 'COMPLETED',
          completionNotes: 'Discos OK',
        },
      ),
    );
    expect(toastSpies.info).toHaveBeenCalledWith(
      'Se programó automáticamente la siguiente instancia recurrente.',
    );
  });

  it('MSP_ADMIN: bloquea scheduledAt al editar tarea IN_PROGRESS y permite eliminar con confirmación MNT-XXXX', async () => {
    const user = userEvent.setup();
    const mspAdminOrg: OrganizationOption = {
      id: MSP_ID,
      name: 'Nexo MSP',
      slug: 'nexo-msp',
      type: 'MSP',
      mspId: null,
      role: 'MSP_ADMIN',
    };
    const adminUser: UserSummary = {
      id: MSP_ADMIN_USER_ID,
      email: 'admin@nexoit.local',
      fullName: 'Admin MSP',
      platformRole: null,
    };

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt-admin',
      user: adminUser,
      activeOrganization: mspAdminOrg,
      organizations: [mspAdminOrg],
    });

    const inProgressTask = makeTask({
      id: TASK_2_ID,
      code: 'MNT-0002',
      status: 'IN_PROGRESS',
      startedAt: '2026-12-20T14:05:00.000Z',
    });

    vi.mocked(maintenanceApi.listMaintenanceTasks).mockResolvedValue({
      items: [inProgressTask],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(maintenanceApi.deleteMaintenanceTask).mockResolvedValueOnce();

    renderMaintenancePage();

    expect(await screen.findByText('MNT-0002')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Acciones para MNT-0002' }),
    );
    await user.click(screen.getByRole('menuitem', { name: /Editar/i }));

    const editDialog = await screen.findByRole('dialog', {
      name: /Editar tarea MNT-0002/i,
    });
    expect(
      within(editDialog).getByLabelText(/Fecha y hora programada/i),
    ).toBeDisabled();
    await user.click(
      within(editDialog).getByRole('button', { name: 'Cancelar' }),
    );

    await user.click(
      screen.getByRole('button', { name: 'Acciones para MNT-0002' }),
    );
    await user.click(screen.getByRole('menuitem', { name: /Eliminar/i }));

    const deleteDialog = await screen.findByRole('dialog', {
      name: /Eliminar tarea MNT-0002/i,
    });
    const confirmButton = within(deleteDialog).getByRole('button', {
      name: /Eliminar tarea/i,
    });
    expect(confirmButton).toBeDisabled();

    await user.type(
      within(deleteDialog).getByLabelText(/Escribí/i),
      'MNT-0002',
    );
    expect(confirmButton).toBeEnabled();
    await user.click(confirmButton);

    await waitFor(() =>
      expect(maintenanceApi.deleteMaintenanceTask).toHaveBeenCalledWith(
        TASK_2_ID,
      ),
    );
  });

  it('MSP_TECHNICIAN: no dispara GET /api/organizations ni GET /api/users, puede crear y no ve Eliminar', async () => {
    const user = userEvent.setup();
    const mspTechOrg: OrganizationOption = {
      id: MSP_ID,
      name: 'Nexo MSP',
      slug: 'nexo-msp',
      type: 'MSP',
      mspId: null,
      role: 'MSP_TECHNICIAN',
    };
    const clientOpt: OrganizationOption = {
      id: CLIENT_A_ID,
      name: 'Acme Corp',
      slug: 'acme-corp',
      type: 'CLIENT',
      mspId: MSP_ID,
      role: 'MSP_TECHNICIAN',
    };
    const techUser: UserSummary = {
      id: MSP_TECH_USER_ID,
      email: 'tech@nexoit.local',
      fullName: 'Técnico MSP',
      platformRole: null,
    };

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt-tech',
      user: techUser,
      activeOrganization: mspTechOrg,
      organizations: [mspTechOrg, clientOpt],
    });

    const task = makeTask();
    vi.mocked(maintenanceApi.listMaintenanceTasks).mockResolvedValue({
      items: [task],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(maintenanceApi.createMaintenanceTask).mockResolvedValueOnce(
      task,
    );

    renderMaintenancePage();
    expect(await screen.findByText('MNT-0001')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Acciones para MNT-0001' }),
    );
    expect(
      screen.queryByRole('menuitem', { name: /Eliminar/i }),
    ).not.toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: /Nueva tarea/i }));
    const createDialog = await screen.findByRole('dialog', {
      name: /Nueva tarea de mantenimiento/i,
    });

    await user.selectOptions(
      within(createDialog).getByLabelText(/Empresa cliente/i),
      CLIENT_A_ID,
    );
    await user.type(
      within(createDialog).getByLabelText(/Título/i),
      'Limpieza preventiva UPS',
    );
    await user.type(
      within(createDialog).getByLabelText(/Fecha y hora programada/i),
      '2026-12-22T10:30',
    );
    await user.selectOptions(
      within(createDialog).getByLabelText(/Técnico asignado/i),
      MSP_TECH_USER_ID,
    );
    await user.click(
      within(createDialog).getByRole('button', { name: /Programar tarea/i }),
    );

    await waitFor(() =>
      expect(maintenanceApi.createMaintenanceTask).toHaveBeenCalledTimes(1),
    );
    expect(organizationsApi.listOrganizations).not.toHaveBeenCalled();
    expect(organizationsApi.getOrganization).not.toHaveBeenCalled();
    expect(usersApi.listUsers).not.toHaveBeenCalled();
  });

  it('CLIENT_USER: opera en modo estrictamente de solo lectura y muestra aviso en organización SUSPENDED', async () => {
    const clientOrg: OrganizationOption = {
      id: CLIENT_SUSP_ID,
      name: 'Cliente Suspendido',
      slug: 'cliente-suspendido',
      type: 'CLIENT',
      mspId: MSP_ID,
      role: 'CLIENT_USER',
    };
    const clientUser: UserSummary = {
      id: CLIENT_USER_ID,
      email: 'client@acme.local',
      fullName: 'Usuario Cliente',
      platformRole: null,
    };

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt-client',
      user: clientUser,
      activeOrganization: clientOrg,
      organizations: [clientOrg],
    });

    const suspendedTask = makeTask({
      organizationId: CLIENT_SUSP_ID,
      organization: {
        id: CLIENT_SUSP_ID,
        name: 'Cliente Suspendido',
        slug: 'cliente-suspendido',
        status: 'SUSPENDED',
      },
    });

    vi.mocked(maintenanceApi.listMaintenanceTasks).mockResolvedValue({
      items: [suspendedTask],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });

    renderMaintenancePage();

    expect(await screen.findByText('MNT-0001')).toBeInTheDocument();
    expect(screen.getByText('Organización suspendida')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Nueva tarea/i }),
    ).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(
      screen.getByRole('button', { name: 'Acciones para MNT-0001' }),
    );
    expect(
      screen.getByRole('menuitem', { name: /Ver detalle/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: /Editar/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: /Eliminar/i }),
    ).not.toBeInTheDocument();
  });

  it('muestra error HTTP en listado y permite reintentar', async () => {
    const user = userEvent.setup();
    const mspAdminOrg: OrganizationOption = {
      id: MSP_ID,
      name: 'Nexo MSP',
      slug: 'nexo-msp',
      type: 'MSP',
      mspId: null,
      role: 'MSP_ADMIN',
    };
    const adminUser: UserSummary = {
      id: MSP_ADMIN_USER_ID,
      email: 'admin@nexoit.local',
      fullName: 'Admin MSP',
      platformRole: null,
    };

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt-admin',
      user: adminUser,
      activeOrganization: mspAdminOrg,
      organizations: [mspAdminOrg],
    });

    vi.mocked(maintenanceApi.listMaintenanceTasks)
      .mockRejectedValueOnce(new Error('Fallo de red'))
      .mockResolvedValueOnce({
        items: [],
        meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      });

    renderMaintenancePage();

    expect(
      await screen.findByText('No pudimos cargar las tareas de mantenimiento'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    await waitFor(() =>
      expect(maintenanceApi.listMaintenanceTasks).toHaveBeenCalledTimes(2),
    );
    expect(
      await screen.findByText('Todavía no hay tareas de mantenimiento registradas'),
    ).toBeInTheDocument();
  });
});
