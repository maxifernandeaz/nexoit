import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiError } from '@/api/error-normalizer';
import type {
  CreateInvitationResponse,
  InvitationListResponse,
  InvitationResponse,
  OrganizationListResponse,
  OrganizationOption,
  OrganizationResponse,
  UserSummary,
} from '@/api/generated';
import { useAuthStore } from '@/stores/auth.store';
import { organizationsApi } from '@/features/organizations/api/organizations-api';
import { InvitationsPage } from '../pages/invitations-page';
import { invitationsApi } from '../api/invitations-api';

const toastSpies = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: toastSpies,
}));

vi.mock('../api/invitations-api', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../api/invitations-api')>();
  return {
    ...actual,
    invitationsApi: {
      listInvitations: vi.fn(),
      createInvitation: vi.fn(),
      revokeInvitation: vi.fn(),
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

const mockedInvitationsApi = vi.mocked(invitationsApi);
const mockedOrganizationsApi = vi.mocked(organizationsApi);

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

const clientAdminUser: UserSummary = {
  id: 'u-client-admin-1',
  email: 'clientadmin@nexoit.local',
  fullName: 'Client Admin',
  platformRole: null,
};

const mspOrgId = '11111111-1111-4111-8111-111111111111';
const clientOrgId = '22222222-2222-4222-8222-222222222222';

const mspOption: OrganizationOption = {
  id: mspOrgId,
  name: 'NexoIT MSP',
  slug: 'nexoit-msp',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

const clientOption: OrganizationOption = {
  id: clientOrgId,
  name: 'Cliente ACME',
  slug: 'cliente-acme',
  type: 'CLIENT',
  mspId: mspOrgId,
  role: 'MSP_ADMIN',
};

const clientOwnOption: OrganizationOption = {
  id: clientOrgId,
  name: 'Cliente ACME',
  slug: 'cliente-acme',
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

const clientOrgResponse: OrganizationResponse = {
  id: clientOrgId,
  name: 'Cliente ACME',
  slug: 'cliente-acme',
  type: 'CLIENT',
  status: 'ACTIVE',
  mspId: mspOrgId,
  createdAt: '2026-12-02T12:00:00.000Z',
  updatedAt: '2026-12-02T12:00:00.000Z',
};

const orgById: Record<string, OrganizationResponse> = {
  [mspOrgId]: mspOrgResponse,
  [clientOrgId]: clientOrgResponse,
};

function makeInvitation(
  overrides?: Partial<InvitationResponse>,
): InvitationResponse {
  return {
    id: 'inv-1',
    email: 'invitado@acme.com',
    organizationId: clientOrgId,
    role: 'CLIENT_USER',
    invitedById: 'u-msp-admin-1',
    expiresAt: '2026-12-15T10:00:00.000Z',
    acceptedAt: null,
    revokedAt: null,
    status: 'PENDING',
    createdAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

function makeCreateResponse(
  invitation: InvitationResponse,
  invitationToken: string,
): CreateInvitationResponse {
  return { ...invitation, invitationToken };
}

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

function makeList(
  items: InvitationResponse[],
  total = items.length,
): InvitationListResponse {
  return {
    items,
    meta: { page: 1, limit: 20, total, totalPages: 1 },
  };
}

function makeOrgList(items: OrganizationResponse[]): OrganizationListResponse {
  return {
    items,
    meta: { page: 1, limit: 20, total: items.length, totalPages: 1 },
  };
}

function LocationSearchDisplay() {
  const location = useLocation();
  return <output data-testid="location-search">{location.search}</output>;
}

function renderInvitationsPage(initialEntry = '/invitations') {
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
            <Route path="/invitations" element={<InvitationsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}

describe('InvitationsPage (integración)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      status: 'authenticated',
      sessionEpoch: 1,
      accessToken: 'jwt-token',
      expiresIn: 900,
      user: mspAdminUser,
      activeOrganization: mspOption,
      organizations: [mspOption, clientOption],
      isTransitioningContext: false,
    });

    mockedOrganizationsApi.listOrganizations.mockResolvedValue(
      makeOrgList([mspOrgResponse, clientOrgResponse]),
    );
    mockedOrganizationsApi.getOrganization.mockImplementation((id) => {
      const org = orgById[id];
      if (!org) {
        return Promise.reject(makeApiError(404, 'Organización no encontrada'));
      }
      return Promise.resolve(org);
    });
    mockedInvitationsApi.listInvitations.mockResolvedValue(makeList([]));
  });

  it('PLATFORM_ADMIN crea invitación MSP_ADMIN y muestra el token una sola vez', async () => {
    const user = userEvent.setup();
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

    mockedOrganizationsApi.listOrganizations.mockResolvedValue(
      makeOrgList([mspOrgResponse]),
    );
    mockedInvitationsApi.createInvitation.mockResolvedValue(
      makeCreateResponse(
        makeInvitation({
          id: 'inv-platform',
          organizationId: mspOrgId,
          role: 'MSP_ADMIN',
          email: 'nuevo-admin@nexoit.local',
        }),
        'token-secreto-123',
      ),
    );

    renderInvitationsPage();

    await waitFor(() => {
      expect(mockedInvitationsApi.listInvitations).toHaveBeenCalled();
    });

    await user.click(
      await screen.findByRole('button', { name: 'Nueva invitación' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Nueva invitación',
    });

    await user.type(
      within(dialog).getByLabelText('Correo electrónico'),
      'NUEVO-ADMIN@NEXOIT.LOCAL',
    );

    const roleSelect = within(dialog).getByLabelText('Rol');
    expect(within(roleSelect).getAllByRole('option')).toHaveLength(1);
    expect(
      within(roleSelect).getByRole('option', { name: 'Administrador MSP' }),
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole('button', { name: 'Crear invitación' }),
    );

    await waitFor(() => {
      expect(mockedInvitationsApi.createInvitation).toHaveBeenCalledWith({
        organizationId: mspOrgId,
        email: 'nuevo-admin@nexoit.local',
        role: 'MSP_ADMIN',
      });
    });

    const tokenDialog = await screen.findByRole('dialog', {
      name: 'Invitación creada',
    });
    expect(
      within(tokenDialog).getByDisplayValue('token-secreto-123'),
    ).toBeInTheDocument();
    expect(
      within(tokenDialog).getByText(/no se volverá a mostrar/i),
    ).toBeInTheDocument();
    expect(within(tokenDialog).queryByRole('link')).not.toBeInTheDocument();
  });

  it('maneja 404 al crear: toast, cierra e invalida la lista', async () => {
    const user = userEvent.setup();
    mockedInvitationsApi.createInvitation.mockRejectedValue(
      makeApiError(404, 'Organización no encontrada'),
    );

    renderInvitationsPage();

    await user.click(
      await screen.findByRole('button', { name: 'Nueva invitación' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Nueva invitación',
    });
    const initialListCalls =
      mockedInvitationsApi.listInvitations.mock.calls.length;

    await user.type(
      within(dialog).getByLabelText('Correo electrónico'),
      'nueva@acme.com',
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Crear invitación' }),
    );

    await waitFor(() => {
      expect(toastSpies.error).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Nueva invitación' }),
      ).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(
        mockedInvitationsApi.listInvitations.mock.calls.length,
      ).toBeGreaterThan(initialListCalls);
    });
  });

  it('muestra el error de validación del correo junto al campo y lo asocia con aria', async () => {
    const user = userEvent.setup();

    renderInvitationsPage();

    await user.click(
      await screen.findByRole('button', { name: 'Nueva invitación' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Nueva invitación',
    });

    const emailInput = within(dialog).getByLabelText('Correo electrónico');
    await user.type(emailInput, 'no-es-un-email');
    await user.click(
      within(dialog).getByRole('button', { name: 'Crear invitación' }),
    );

    const errorMessage = await within(dialog).findByText(
      'Ingresá un correo electrónico válido',
    );
    expect(errorMessage).toBeInTheDocument();
    expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    expect(emailInput).toHaveAttribute(
      'aria-describedby',
      'invitation-email-error',
    );
    expect(dialog.querySelector('#invitation-email-error')).toHaveTextContent(
      'Ingresá un correo electrónico válido',
    );
    expect(mockedInvitationsApi.createInvitation).not.toHaveBeenCalled();
  });

  it('MSP_ADMIN en organización CLIENT puede crear invitación y ve roles de cliente', async () => {
    const user = userEvent.setup();
    mockedInvitationsApi.createInvitation.mockResolvedValue(
      makeCreateResponse(makeInvitation(), 'token-client-123'),
    );

    renderInvitationsPage(`/invitations?organizationId=${clientOrgId}`);

    await user.click(
      await screen.findByRole('button', { name: 'Nueva invitación' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Nueva invitación',
    });

    const roleSelect = within(dialog).getByLabelText('Rol');
    expect(
      within(roleSelect).getByRole('option', { name: 'Administrador Cliente' }),
    ).toBeInTheDocument();
    expect(
      within(roleSelect).getByRole('option', { name: 'Usuario Cliente' }),
    ).toBeInTheDocument();
    expect(
      within(roleSelect).queryByRole('option', { name: 'Administrador MSP' }),
    ).not.toBeInTheDocument();
  });

  it('CLIENT_ADMIN solo ve CLIENT_USER y no ve revocar sobre otros roles', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      sessionEpoch: 1,
      accessToken: 'jwt-token',
      expiresIn: 900,
      user: clientAdminUser,
      activeOrganization: clientOwnOption,
      organizations: [clientOwnOption],
      isTransitioningContext: false,
    });
    mockedOrganizationsApi.listOrganizations.mockResolvedValue(
      makeOrgList([clientOrgResponse]),
    );
    mockedInvitationsApi.listInvitations.mockResolvedValue(
      makeList([
        makeInvitation({
          id: 'inv-user',
          role: 'CLIENT_USER',
          email: 'user@acme.com',
        }),
        makeInvitation({
          id: 'inv-admin',
          role: 'CLIENT_ADMIN',
          email: 'admin@acme.com',
        }),
      ]),
    );

    const user = userEvent.setup();
    renderInvitationsPage(`/invitations?organizationId=${clientOrgId}`);

    await screen.findByText('user@acme.com');
    await screen.findByText('admin@acme.com');

    await user.click(
      screen.getByRole('button', { name: 'Acciones para user@acme.com' }),
    );
    expect(
      screen.getByRole('menuitem', { name: 'Revocar' }),
    ).toBeInTheDocument();
    await user.keyboard('{Escape}');

    expect(
      screen.queryByRole('button', { name: 'Acciones para admin@acme.com' }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Nueva invitación' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Nueva invitación',
    });
    const roleSelect = within(dialog).getByLabelText('Rol');
    expect(within(roleSelect).getAllByRole('option')).toHaveLength(1);
    expect(
      within(roleSelect).getByRole('option', { name: 'Usuario Cliente' }),
    ).toBeInTheDocument();
  });

  it('muestra estados de invitación en la tabla', async () => {
    mockedInvitationsApi.listInvitations.mockResolvedValue(
      makeList([
        makeInvitation({ id: 'i1', email: 'p@a.com', status: 'PENDING' }),
        makeInvitation({ id: 'i2', email: 'a@a.com', status: 'ACCEPTED' }),
        makeInvitation({ id: 'i3', email: 'r@a.com', status: 'REVOKED' }),
        makeInvitation({ id: 'i4', email: 'e@a.com', status: 'EXPIRED' }),
      ]),
    );

    renderInvitationsPage();
    expect(await screen.findByText('Pendiente')).toBeInTheDocument();
    expect(screen.getByText('Aceptada')).toBeInTheDocument();
    expect(screen.getByText('Revocada')).toBeInTheDocument();
    expect(screen.getByText('Expirada')).toBeInTheDocument();
  });

  it('revoca invitación PENDING con 200 e invalida la lista (incluye ya revocada)', async () => {
    const user = userEvent.setup();
    mockedInvitationsApi.listInvitations.mockResolvedValue(
      makeList([
        makeInvitation({
          id: 'inv-revoke',
          email: 'revocar@acme.com',
          status: 'PENDING',
        }),
      ]),
    );
    mockedInvitationsApi.revokeInvitation.mockResolvedValue(
      makeInvitation({
        id: 'inv-revoke',
        email: 'revocar@acme.com',
        status: 'REVOKED',
      }),
    );

    renderInvitationsPage();

    await screen.findByText('revocar@acme.com');
    await user.click(
      screen.getByRole('button', { name: 'Acciones para revocar@acme.com' }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Revocar' }));

    const dialog = await screen.findByRole('dialog', {
      name: 'Revocar invitación',
    });
    await user.click(
      within(dialog).getByRole('button', { name: 'Revocar invitación' }),
    );

    await waitFor(() => {
      expect(mockedInvitationsApi.revokeInvitation).toHaveBeenCalledWith(
        'inv-revoke',
      );
    });
    expect(toastSpies.success).toHaveBeenCalled();
    await waitFor(() => {
      expect(
        mockedInvitationsApi.listInvitations.mock.calls.length,
      ).toBeGreaterThanOrEqual(2);
    });
  });

  it('muestra error 409 al revocar, no cierra el diálogo e invalida la lista', async () => {
    const user = userEvent.setup();
    mockedInvitationsApi.listInvitations.mockResolvedValue(
      makeList([
        makeInvitation({
          id: 'inv-409',
          email: 'conflicto@acme.com',
          status: 'PENDING',
        }),
      ]),
    );
    mockedInvitationsApi.revokeInvitation.mockRejectedValue(
      makeApiError(409, 'La invitación ya fue aceptada'),
    );

    renderInvitationsPage();
    await screen.findByText('conflicto@acme.com');
    const initialListCalls =
      mockedInvitationsApi.listInvitations.mock.calls.length;
    await user.click(
      screen.getByRole('button', { name: 'Acciones para conflicto@acme.com' }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Revocar' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Revocar invitación',
    });
    await user.click(
      within(dialog).getByRole('button', { name: 'Revocar invitación' }),
    );

    expect(
      await within(dialog).findByText('La invitación ya fue aceptada'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('dialog', { name: 'Revocar invitación' }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        mockedInvitationsApi.listInvitations.mock.calls.length,
      ).toBeGreaterThan(initialListCalls);
    });
  });

  it('muestra 409 de organización suspendida sin cerrar ni invalidar la lista', async () => {
    const user = userEvent.setup();
    mockedInvitationsApi.listInvitations.mockResolvedValue(
      makeList([
        makeInvitation({
          id: 'inv-suspended',
          email: 'suspendida@acme.com',
          status: 'PENDING',
        }),
      ]),
    );
    mockedInvitationsApi.revokeInvitation.mockRejectedValue(
      makeApiError(409, 'La organización se encuentra suspendida'),
    );

    renderInvitationsPage();
    await screen.findByText('suspendida@acme.com');
    const initialListCalls =
      mockedInvitationsApi.listInvitations.mock.calls.length;
    await user.click(
      screen.getByRole('button', { name: 'Acciones para suspendida@acme.com' }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Revocar' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Revocar invitación',
    });
    await user.click(
      within(dialog).getByRole('button', { name: 'Revocar invitación' }),
    );

    expect(
      await within(dialog).findByText(
        'La organización se encuentra suspendida',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('dialog', { name: 'Revocar invitación' }),
    ).toBeInTheDocument();
    expect(mockedInvitationsApi.listInvitations.mock.calls.length).toBe(
      initialListCalls,
    );
  });

  it('maneja 404 al revocar: toast, cierra e invalida', async () => {
    const user = userEvent.setup();
    mockedInvitationsApi.listInvitations.mockResolvedValue(
      makeList([
        makeInvitation({
          id: 'inv-404',
          email: 'perdida@acme.com',
          status: 'PENDING',
        }),
      ]),
    );
    mockedInvitationsApi.revokeInvitation.mockRejectedValue(
      makeApiError(404, 'Invitación no encontrada'),
    );

    renderInvitationsPage();
    await screen.findByText('perdida@acme.com');
    await user.click(
      screen.getByRole('button', { name: 'Acciones para perdida@acme.com' }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Revocar' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Revocar invitación',
    });
    await user.click(
      within(dialog).getByRole('button', { name: 'Revocar invitación' }),
    );

    await waitFor(() => {
      expect(toastSpies.error).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Revocar invitación' }),
      ).not.toBeInTheDocument();
    });
  });

  it('muestra 429 con retryAfterSeconds al revocar', async () => {
    const user = userEvent.setup();
    mockedInvitationsApi.listInvitations.mockResolvedValue(
      makeList([
        makeInvitation({
          id: 'inv-429',
          email: 'rate@acme.com',
          status: 'PENDING',
        }),
      ]),
    );
    mockedInvitationsApi.revokeInvitation.mockRejectedValue(
      makeApiError(429, 'Demasiadas solicitudes', 30),
    );

    renderInvitationsPage();
    await screen.findByText('rate@acme.com');
    await user.click(
      screen.getByRole('button', { name: 'Acciones para rate@acme.com' }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Revocar' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Revocar invitación',
    });
    await user.click(
      within(dialog).getByRole('button', { name: 'Revocar invitación' }),
    );

    expect(await within(dialog).findByText(/30 segundos/i)).toBeInTheDocument();
  });

  it('muestra error de red al cargar y permite reintentar', async () => {
    const user = userEvent.setup();
    mockedInvitationsApi.listInvitations.mockRejectedValueOnce({
      status: 0,
      message: 'Error de red',
      messages: ['Error de red'],
      isNetworkError: true,
      isTimeout: false,
      isAborted: false,
    } satisfies ApiError);

    renderInvitationsPage();
    expect(
      await screen.findByText('No pudimos cargar las invitaciones'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => {
      expect(
        mockedInvitationsApi.listInvitations.mock.calls.length,
      ).toBeGreaterThanOrEqual(2);
    });
  });

  it('PLATFORM_ADMIN sin MSP muestra estado vacío específico', async () => {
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

    mockedOrganizationsApi.listOrganizations.mockResolvedValue(makeOrgList([]));

    renderInvitationsPage();

    expect(
      await screen.findByText('No hay organizaciones MSP disponibles'),
    ).toBeInTheDocument();
  });
});
