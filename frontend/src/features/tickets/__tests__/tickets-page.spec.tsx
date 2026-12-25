import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AssetListResponse,
  OrganizationListResponse,
  OrganizationOption,
  OrganizationResponse,
  TicketCommentListResponse,
  TicketCommentResponse,
  TicketListResponse,
  TicketResponse,
  UserListResponse,
  UserSummary,
} from '@/api/generated';
import { assetsApi } from '@/features/assets/api/assets-api';
import { organizationsApi } from '@/features/organizations/api/organizations-api';
import { usersApi } from '@/features/users/api/users-api';
import { useAuthStore } from '@/stores/auth.store';
import { ticketsApi } from '../api/tickets-api';
import { TicketsPage } from '../pages/tickets-page';

const toastSpies = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: toastSpies,
}));

vi.mock('../api/tickets-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/tickets-api')>();
  return {
    ...actual,
    ticketsApi: {
      listTickets: vi.fn(),
      getTicket: vi.fn(),
      createTicket: vi.fn(),
      updateTicket: vi.fn(),
      deleteTicket: vi.fn(),
      listTicketComments: vi.fn(),
      addTicketComment: vi.fn(),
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
const USER_MSP_ID = '44444444-4444-4444-8444-444444444444';
const USER_CLIENT_ID = '55555555-5555-4555-8555-555555555555';
const TICKET_1_ID = '66666666-6666-4666-8666-666666666666';
const TICKET_2_ID = '77777777-7777-4777-8777-777777777777';

const mspUser: UserSummary = {
  id: USER_MSP_ID,
  email: 'admin@msp.test',
  fullName: 'Ana MSP',
  platformRole: null,
};

const clientUser: UserSummary = {
  id: USER_CLIENT_ID,
  email: 'user@acme.test',
  fullName: 'Carlos Cliente',
  platformRole: null,
};

const mspAdminOrg: OrganizationOption = {
  id: MSP_ID,
  name: 'Nexo MSP',
  slug: 'nexo-msp',
  type: 'MSP',
  mspId: MSP_ID,
  role: 'MSP_ADMIN',
};

const mspTechOrg: OrganizationOption = {
  id: MSP_ID,
  name: 'Nexo MSP',
  slug: 'nexo-msp',
  type: 'MSP',
  mspId: MSP_ID,
  role: 'MSP_TECHNICIAN',
};

const clientAOptionForTech: OrganizationOption = {
  id: CLIENT_A_ID,
  name: 'Acme Corp',
  slug: 'acme-corp',
  type: 'CLIENT',
  mspId: MSP_ID,
  role: 'MSP_TECHNICIAN',
};

const clientUserOrg: OrganizationOption = {
  id: CLIENT_A_ID,
  name: 'Acme Corp',
  slug: 'acme-corp',
  type: 'CLIENT',
  mspId: MSP_ID,
  role: 'CLIENT_USER',
};

function makeTicket(overrides?: Partial<TicketResponse>): TicketResponse {
  return {
    id: TICKET_1_ID,
    organizationId: CLIENT_A_ID,
    organization: {
      id: CLIENT_A_ID,
      name: 'Acme Corp',
      slug: 'acme-corp',
      status: 'ACTIVE',
    },
    ticketNumber: 1,
    code: 'TKT-0001',
    title: 'No enciende notebook',
    description: 'Falla al presionar encendido',
    status: 'OPEN',
    priority: 'HIGH',
    category: 'HARDWARE',
    createdByUserId: USER_CLIENT_ID,
    createdBy: { id: USER_CLIENT_ID, fullName: 'Carlos Cliente' },
    requesterId: USER_CLIENT_ID,
    requester: { id: USER_CLIENT_ID, fullName: 'Carlos Cliente' },
    assignedToId: null,
    assignedTo: null,
    assetId: null,
    asset: null,
    resolvedAt: null,
    closedAt: null,
    createdAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-10T10:00:00.000Z',
    ...overrides,
  };
}

function LocationSearchProbe() {
  const location = useLocation();
  return <div data-testid="location-search">{location.search}</div>;
}

function renderTicketsPage(initialEntry = '/tickets') {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route
            path="/tickets"
            element={
              <>
                <TicketsPage />
                <LocationSearchProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('TicketsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    const emptyComments: TicketCommentListResponse = {
      items: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    };
    vi.mocked(ticketsApi.listTicketComments).mockResolvedValue(emptyComments);

    const emptyAssets: AssetListResponse = {
      items: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    };
    vi.mocked(assetsApi.listAssets).mockResolvedValue(emptyAssets);

    const emptyUsers: UserListResponse = {
      items: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    };
    vi.mocked(usersApi.listUsers).mockResolvedValue(emptyUsers);

    const orgList: OrganizationListResponse = {
      items: [
        {
          id: CLIENT_A_ID,
          name: 'Acme Corp',
          slug: 'acme-corp',
          type: 'CLIENT',
          status: 'ACTIVE',
          mspId: MSP_ID,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    };
    vi.mocked(organizationsApi.listOrganizations).mockResolvedValue(orgList);
  });

  it('MSP_ADMIN ve listado agregado inicial, abre detalle con nota interna y elimina con TKT-XXXX', async () => {
    const ticket = makeTicket();
    const listResponse: TicketListResponse = {
      items: [ticket],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    };
    vi.mocked(ticketsApi.listTickets).mockResolvedValue(listResponse);
    vi.mocked(ticketsApi.getTicket).mockResolvedValue(ticket);

    const commentCreated: TicketCommentResponse = {
      id: 'c-1',
      ticketId: ticket.id,
      organizationId: ticket.organizationId,
      authorUserId: USER_MSP_ID,
      author: { id: USER_MSP_ID, fullName: 'Ana MSP' },
      body: 'Nota interna MSP',
      isInternal: true,
      createdAt: '2026-12-10T11:00:00.000Z',
    };
    vi.mocked(ticketsApi.addTicketComment).mockResolvedValue(commentCreated);
    vi.mocked(ticketsApi.deleteTicket).mockResolvedValue(undefined);

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      user: mspUser,
      activeOrganization: mspAdminOrg,
      organizations: [mspAdminOrg],
    });

    const user = userEvent.setup();
    renderTicketsPage();

    expect(
      screen.getByRole('heading', { level: 1, name: 'Tickets' }),
    ).toBeInTheDocument();

    await waitFor(() =>
      expect(screen.getByText('TKT-0001')).toBeInTheDocument(),
    );

    expect(ticketsApi.listTickets).toHaveBeenCalledWith(
      { page: 1, limit: 20 },
      expect.any(AbortSignal),
    );

    await user.click(
      screen.getByRole('button', { name: 'No enciende notebook' }),
    );

    await waitFor(() =>
      expect(
        screen.getByText('Falla al presionar encendido'),
      ).toBeInTheDocument(),
    );

    await user.type(
      screen.getByLabelText('Agregar comentario'),
      'Nota interna MSP',
    );
    await user.click(
      screen.getByLabelText('Nota interna (solo visible para el MSP)'),
    );
    await user.click(screen.getByRole('button', { name: 'Enviar comentario' }));

    await waitFor(() =>
      expect(ticketsApi.addTicketComment).toHaveBeenCalledWith(ticket.id, {
        body: 'Nota interna MSP',
        isInternal: true,
      }),
    );

    await user.click(screen.getByRole('button', { name: 'Eliminar' }));

    const dialog = await screen.findByRole('dialog');
    const confirmInput = within(dialog).getByLabelText(/Escribí/i);
    const deleteBtn = within(dialog).getByRole('button', {
      name: 'Eliminar ticket',
    });
    expect(deleteBtn).toBeDisabled();

    await user.type(confirmInput, 'TKT-0001');
    expect(deleteBtn).toBeEnabled();
    await user.click(deleteBtn);

    await waitFor(() =>
      expect(ticketsApi.deleteTicket).toHaveBeenCalledWith(ticket.id),
    );
  });

  it('MSP_TECHNICIAN no dispara /api/organizations ni /api/users y respeta SUSPENDED desde ticket.organization.status', async () => {
    const suspendedTicket = makeTicket({
      id: TICKET_2_ID,
      organizationId: CLIENT_SUSP_ID,
      organization: {
        id: CLIENT_SUSP_ID,
        name: 'Cliente Suspendido SA',
        slug: 'cliente-suspendido',
        status: 'SUSPENDED',
      },
      code: 'TKT-0002',
      title: 'Consulta histórica',
    });

    vi.mocked(ticketsApi.listTickets).mockResolvedValue({
      items: [suspendedTicket],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(ticketsApi.getTicket).mockResolvedValue(suspendedTicket);

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      user: mspUser,
      activeOrganization: mspTechOrg,
      organizations: [mspTechOrg, clientAOptionForTech],
    });

    const user = userEvent.setup();
    renderTicketsPage();

    await waitFor(() =>
      expect(screen.getByText('TKT-0002')).toBeInTheDocument(),
    );

    expect(screen.getByText('Suspendida')).toBeInTheDocument();
    expect(organizationsApi.listOrganizations).not.toHaveBeenCalled();
    expect(organizationsApi.getOrganization).not.toHaveBeenCalled();
    expect(usersApi.listUsers).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole('button', { name: 'Consulta histórica' }),
    );

    await waitFor(() =>
      expect(
        screen.getByText(/La empresa cliente está suspendida/i),
      ).toBeInTheDocument(),
    );

    expect(
      screen.queryByRole('button', { name: 'Editar ticket' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Eliminar' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText('Agregar comentario'),
    ).not.toBeInTheDocument();
  });

  it('CLIENT_USER confirma cierre en ticket RESOLVED y no ve opciones MSP', async () => {
    const resolvedTicket = makeTicket({
      status: 'RESOLVED',
      requesterId: USER_CLIENT_ID,
    });
    const closedTicket = makeTicket({
      status: 'CLOSED',
      requesterId: USER_CLIENT_ID,
      closedAt: '2026-12-10T12:00:00.000Z',
    });

    vi.mocked(ticketsApi.listTickets).mockResolvedValue({
      items: [resolvedTicket],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(ticketsApi.getTicket).mockResolvedValue(resolvedTicket);
    vi.mocked(ticketsApi.updateTicket).mockResolvedValue(closedTicket);

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      user: clientUser,
      activeOrganization: clientUserOrg,
      organizations: [clientUserOrg],
    });

    const user = userEvent.setup();
    renderTicketsPage();

    await waitFor(() =>
      expect(screen.getByText('TKT-0001')).toBeInTheDocument(),
    );

    expect(screen.queryByLabelText('Empresa cliente')).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'No enciende notebook' }),
    );

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Confirmar cierre' }),
      ).toBeInTheDocument(),
    );
    expect(
      screen.queryByLabelText('Nota interna (solo visible para el MSP)'),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Confirmar cierre' }));

    const dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: 'Confirmar cierre' }),
    );

    await waitFor(() =>
      expect(ticketsApi.updateTicket).toHaveBeenCalledWith(resolvedTicket.id, {
        status: 'CLOSED',
      }),
    );
  });

  it('sincroniza filtros en URLSearchParams', async () => {
    vi.mocked(ticketsApi.listTickets).mockResolvedValue({
      items: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      user: mspUser,
      activeOrganization: mspAdminOrg,
      organizations: [mspAdminOrg],
    });

    const user = userEvent.setup();
    renderTicketsPage();

    await user.selectOptions(screen.getByLabelText('Estado'), 'OPEN');
    await user.selectOptions(screen.getByLabelText('Prioridad'), 'URGENT');

    await waitFor(() => {
      const searchText =
        screen.getByTestId('location-search').textContent ?? '';
      expect(searchText).toContain('status=OPEN');
      expect(searchText).toContain('priority=URGENT');
    });
  });

  it('mspAdmin puede abrir el modal de creación y crear un ticket', async () => {
    const createdTicket = makeTicket({
      code: 'TKT-0099',
      title: 'Nuevo incidente',
    });
    vi.mocked(ticketsApi.listTickets).mockResolvedValue({
      items: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
    vi.mocked(ticketsApi.createTicket).mockResolvedValue(createdTicket);
    vi.mocked(ticketsApi.getTicket).mockResolvedValue(createdTicket);

    const clientDetail: OrganizationResponse = {
      id: CLIENT_A_ID,
      name: 'Acme Corp',
      slug: 'acme-corp',
      type: 'CLIENT',
      status: 'ACTIVE',
      mspId: MSP_ID,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    vi.mocked(organizationsApi.getOrganization).mockResolvedValue(clientDetail);

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      user: mspUser,
      activeOrganization: mspAdminOrg,
      organizations: [mspAdminOrg],
    });

    const user = userEvent.setup();
    renderTicketsPage(`/tickets?organizationId=${CLIENT_A_ID}`);

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Nuevo ticket' }),
      ).toBeInTheDocument(),
    );

    await user.click(screen.getByRole('button', { name: 'Nuevo ticket' }));
    const dialog = await screen.findByRole('dialog');

    await user.type(
      within(dialog).getByLabelText('Título *'),
      'Nuevo incidente',
    );
    await user.type(
      within(dialog).getByLabelText('Descripción *'),
      'Descripción del incidente',
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Crear ticket' }),
    );

    await waitFor(() =>
      expect(ticketsApi.createTicket).toHaveBeenCalledWith({
        organizationId: CLIENT_A_ID,
        title: 'Nuevo incidente',
        description: 'Descripción del incidente',
        category: 'HARDWARE',
        priority: 'MEDIUM',
      }),
    );
  });
});
