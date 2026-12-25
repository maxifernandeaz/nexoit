import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AuditLogListResponse,
  AuditLogResponse,
  OrganizationListResponse,
  OrganizationOption,
  OrganizationResponse,
  UserSummary,
} from '@/api/generated';
import { useAuthStore } from '@/stores/auth.store';
import { organizationsApi } from '@/features/organizations/api/organizations-api';
import { auditApi } from '../api/audit-api';
import { AuditLogsPage } from '../pages/audit-logs-page';

const toastSpies = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: toastSpies }));

vi.mock('../api/audit-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/audit-api')>();
  return {
    ...actual,
    auditApi: {
      listAuditLogs: vi.fn(),
      getAuditLog: vi.fn(),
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

const MSP_ID = '11111111-1111-4111-8111-111111111111';
const CLIENT_ID = '22222222-2222-4222-8222-222222222222';
const USER_MSP_ID = '44444444-4444-4444-8444-444444444444';
const USER_CLIENT_ID = '55555555-5555-4555-8555-555555555555';
const LOG_1_ID = '66666666-6666-4666-8666-666666666666';

const mspUser: UserSummary = {
  id: USER_MSP_ID,
  email: 'admin@msp.test',
  fullName: 'Ana MSP',
  platformRole: null,
};
const clientUser: UserSummary = {
  id: USER_CLIENT_ID,
  email: 'admin@acme.test',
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
const clientAdminOrg: OrganizationOption = {
  id: CLIENT_ID,
  name: 'Acme Corp',
  slug: 'acme-corp',
  type: 'CLIENT',
  mspId: MSP_ID,
  role: 'CLIENT_ADMIN',
};

function makeLog(overrides: Partial<AuditLogResponse> = {}): AuditLogResponse {
  return {
    id: LOG_1_ID,
    organizationId: CLIENT_ID,
    organization: {
      id: CLIENT_ID,
      name: 'Acme Corp',
      slug: 'acme-corp',
      type: 'CLIENT',
      status: 'ACTIVE',
      isDeleted: false,
    },
    actorUserId: USER_MSP_ID,
    actor: { id: USER_MSP_ID, fullName: 'Ana MSP', isDeleted: false },
    action: 'ticket.created',
    entityType: 'Ticket',
    entityId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    ipAddress: '10.0.0.1',
    userAgent: 'Mozilla/5.0',
    metadata: { ticketCode: 'TKT-0001' },
    createdAt: '2026-12-10T10:00:00.000Z',
    ...overrides,
  };
}

function makeList(
  items: AuditLogResponse[],
  page = 1,
  limit = 20,
  total = items.length,
): AuditLogListResponse {
  return {
    items,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

function LocationSearchProbe() {
  const location = useLocation();
  return <div data-testid="location-search">{location.search}</div>;
}

function renderAuditPage(initialEntry = '/audit-logs') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route
            path="/audit-logs"
            element={
              <>
                <AuditLogsPage />
                <LocationSearchProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function mockMspAdminSession() {
  useAuthStore.setState({
    status: 'authenticated',
    sessionEpoch: 0,
    accessToken: 'token',
    expiresIn: 900,
    user: mspUser,
    activeOrganization: mspAdminOrg,
    organizations: [mspAdminOrg],
    isTransitioningContext: false,
  });
}

function mockClientAdminSession() {
  useAuthStore.setState({
    status: 'authenticated',
    sessionEpoch: 0,
    accessToken: 'token',
    expiresIn: 900,
    user: clientUser,
    activeOrganization: clientAdminOrg,
    organizations: [clientAdminOrg],
    isTransitioningContext: false,
  });
}

const clientOrgDetail: OrganizationResponse = {
  id: CLIENT_ID,
  name: 'Acme Corp',
  slug: 'acme-corp',
  type: 'CLIENT',
  status: 'ACTIVE',
  mspId: MSP_ID,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const orgList: OrganizationListResponse = {
  items: [clientOrgDetail],
  meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
};

describe('AuditLogsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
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

  it('MSP_ADMIN carga vista agregada sin organizationId y muestra selector de organización', async () => {
    mockMspAdminSession();
    vi.mocked(auditApi.listAuditLogs).mockResolvedValue(makeList([makeLog()]));
    vi.mocked(organizationsApi.listOrganizations).mockResolvedValue(orgList);
    vi.mocked(organizationsApi.getOrganization).mockResolvedValue(
      clientOrgDetail,
    );

    renderAuditPage('/audit-logs');

    expect(
      screen.getByRole('heading', { name: 'Auditoría' }),
    ).toBeInTheDocument();
    const organizationSelector = screen.getByRole('button', {
      name: /todas las organizaciones/i,
    });
    expect(organizationSelector).toHaveAttribute('aria-haspopup', 'dialog');

    await waitFor(() => expect(auditApi.listAuditLogs).toHaveBeenCalled());
    const firstCall = vi.mocked(auditApi.listAuditLogs).mock.calls[0]?.[0];
    expect(firstCall).toMatchObject({ page: 1, limit: 20 });
    expect(firstCall?.organizationId).toBeUndefined();
    await waitFor(() =>
      expect(
        within(screen.getByRole('table')).getByText('Ticket creado'),
      ).toBeInTheDocument(),
    );
  });

  it('sincroniza filtros en URL (action, entityType, entityId) y reinicia page', async () => {
    mockMspAdminSession();
    vi.mocked(auditApi.listAuditLogs).mockResolvedValue(makeList([makeLog()]));
    vi.mocked(organizationsApi.listOrganizations).mockResolvedValue(orgList);

    const user = userEvent.setup();
    renderAuditPage('/audit-logs?page=3');
    await waitFor(() => expect(auditApi.listAuditLogs).toHaveBeenCalled());

    await user.selectOptions(screen.getByLabelText('Acción'), 'ticket.created');
    await waitFor(() => {
      expect(screen.getByTestId('location-search').textContent).toContain(
        'action=ticket.created',
      );
      expect(screen.getByTestId('location-search').textContent).not.toContain(
        'page=',
      );
    });

    await user.selectOptions(
      screen.getByLabelText('Tipo de entidad'),
      'Ticket',
    );
    await waitFor(() => {
      expect(screen.getByTestId('location-search').textContent).toContain(
        'entityType=Ticket',
      );
    });

    const entityInput = screen.getByLabelText('ID de entidad');
    await user.clear(entityInput);
    await user.type(entityInput, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    await user.tab();
    await waitFor(() => {
      expect(screen.getByTestId('location-search').textContent).toContain(
        'entityId=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      );
    });
  });

  it('en sesión CLIENT oculta selector de organización e ignora organizationId de la URL', async () => {
    mockClientAdminSession();
    vi.mocked(auditApi.listAuditLogs).mockResolvedValue(makeList([makeLog()]));

    renderAuditPage(`/audit-logs?organizationId=${CLIENT_ID}`);

    expect(
      screen.queryByRole('button', { name: /todas las organizaciones/i }),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(auditApi.listAuditLogs).toHaveBeenCalled());
    const firstCall = vi.mocked(auditApi.listAuditLogs).mock.calls[0]?.[0];
    expect(firstCall?.organizationId).toBeUndefined();
    await waitFor(() => {
      expect(screen.getByTestId('location-search').textContent).not.toContain(
        'organizationId=',
      );
    });
  });

  it('CLIENT_ADMIN no ve columna IP ni sección de red en el detalle', async () => {
    mockClientAdminSession();
    const log = makeLog({ ipAddress: null, userAgent: null });
    vi.mocked(auditApi.listAuditLogs).mockResolvedValue(makeList([log]));
    vi.mocked(auditApi.getAuditLog).mockResolvedValue(log);

    const user = userEvent.setup();
    renderAuditPage('/audit-logs');

    await waitFor(() =>
      expect(
        within(screen.getByRole('table')).getByText('Ticket creado'),
      ).toBeInTheDocument(),
    );
    expect(
      screen.queryByRole('columnheader', { name: 'IP' }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /ver detalle/i }));
    await waitFor(() =>
      expect(auditApi.getAuditLog).toHaveBeenCalledWith(
        LOG_1_ID,
        expect.anything(),
      ),
    );
    expect(screen.getByText('Metadatos del evento')).toBeInTheDocument();
    expect(screen.queryByText('Dirección IP')).not.toBeInTheDocument();
    expect(screen.queryByText('User-Agent')).not.toBeInTheDocument();
  });

  it('MSP_ADMIN ve IP y puede aplicar filtro rápido por actor desde el drawer', async () => {
    mockMspAdminSession();
    const log = makeLog();
    vi.mocked(auditApi.listAuditLogs).mockResolvedValue(makeList([log]));
    vi.mocked(auditApi.getAuditLog).mockResolvedValue(log);
    vi.mocked(organizationsApi.listOrganizations).mockResolvedValue(orgList);

    const user = userEvent.setup();
    renderAuditPage('/audit-logs');

    await waitFor(() =>
      expect(
        within(screen.getByRole('table')).getByText('Ticket creado'),
      ).toBeInTheDocument(),
    );
    expect(
      screen.getByRole('columnheader', { name: 'IP' }),
    ).toBeInTheDocument();
    expect(screen.getByText('10.0.0.1')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /ver detalle/i }));
    await waitFor(() =>
      expect(screen.getByText('Dirección IP')).toBeInTheDocument(),
    );
    expect(screen.getByText('Mozilla/5.0')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Filtrar por este actor' }),
    );
    await waitFor(() => {
      expect(screen.getByTestId('location-search').textContent).toContain(
        `actorUserId=${USER_MSP_ID}`,
      );
    });
  });

  it('limpia organizationId inválido de la URL y muestra aviso', async () => {
    mockMspAdminSession();
    vi.mocked(auditApi.listAuditLogs).mockResolvedValue(makeList([makeLog()]));
    vi.mocked(organizationsApi.listOrganizations).mockResolvedValue(orgList);

    renderAuditPage('/audit-logs?organizationId=no-es-uuid');

    await waitFor(() => {
      expect(screen.getByTestId('location-search').textContent).not.toContain(
        'organizationId=',
      );
    });
    expect(toastSpies.info).toHaveBeenCalled();
  });

  it('muestra estado vacío cuando no hay registros', async () => {
    mockClientAdminSession();
    vi.mocked(auditApi.listAuditLogs).mockResolvedValue(makeList([]));

    renderAuditPage('/audit-logs');
    await waitFor(() => {
      expect(
        screen.getByText('Todavía no hay registros de auditoría'),
      ).toBeInTheDocument();
    });
  });

  it('aplica un rango válido: actualiza URL con ISO UTC y consulta con from/to', async () => {
    mockMspAdminSession();
    vi.mocked(auditApi.listAuditLogs).mockResolvedValue(makeList([makeLog()]));
    vi.mocked(organizationsApi.listOrganizations).mockResolvedValue(orgList);

    renderAuditPage('/audit-logs');
    await waitFor(() => expect(auditApi.listAuditLogs).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText('Desde'), {
      target: { value: '2026-12-01T10:00' },
    });
    fireEvent.change(screen.getByLabelText('Hasta'), {
      target: { value: '2026-12-10T10:30' },
    });

    await waitFor(() => {
      expect(screen.getByTestId('location-search').textContent).toContain(
        'from=',
      );
      expect(screen.getByTestId('location-search').textContent).toContain(
        'to=',
      );
    });

    const search = screen.getByTestId('location-search').textContent ?? '';
    const params = new URLSearchParams(search);
    const from = params.get('from');
    const to = params.get('to');
    expect(from).toMatch(/Z$/);
    expect(to).toMatch(/Z$/);
    expect(new Date(from ?? '').getTime()).toBeLessThanOrEqual(
      new Date(to ?? '').getTime(),
    );

    await waitFor(() => {
      const lastCall = vi.mocked(auditApi.listAuditLogs).mock.calls.at(-1)?.[0];
      expect(lastCall).toMatchObject({ from, to, page: 1, limit: 20 });
    });
  });

  it('rango invertido: muestra error y no aplica el rango inválido', async () => {
    mockMspAdminSession();
    vi.mocked(auditApi.listAuditLogs).mockResolvedValue(makeList([makeLog()]));
    vi.mocked(organizationsApi.listOrganizations).mockResolvedValue(orgList);

    renderAuditPage('/audit-logs');
    await waitFor(() => expect(auditApi.listAuditLogs).toHaveBeenCalled());
    vi.mocked(auditApi.listAuditLogs).mockClear();

    fireEvent.change(screen.getByLabelText('Desde'), {
      target: { value: '2026-12-10T10:00' },
    });
    fireEvent.change(screen.getByLabelText('Hasta'), {
      target: { value: '2026-12-01T10:00' },
    });

    expect(
      screen.getByText(/La fecha "Desde" no puede ser posterior a "Hasta"\./),
    ).toBeInTheDocument();
    expect(screen.getByTestId('location-search').textContent).not.toContain(
      'from=',
    );
    expect(screen.getByTestId('location-search').textContent).not.toContain(
      'to=',
    );
    expect(auditApi.listAuditLogs).not.toHaveBeenCalled();
  });

  it('rango superior a 90 días: muestra error y no envía el rango inválido', async () => {
    mockMspAdminSession();
    vi.mocked(auditApi.listAuditLogs).mockResolvedValue(makeList([makeLog()]));
    vi.mocked(organizationsApi.listOrganizations).mockResolvedValue(orgList);

    renderAuditPage('/audit-logs');
    await waitFor(() => expect(auditApi.listAuditLogs).toHaveBeenCalled());
    vi.mocked(auditApi.listAuditLogs).mockClear();

    fireEvent.change(screen.getByLabelText('Desde'), {
      target: { value: '2026-01-01T00:00' },
    });
    fireEvent.change(screen.getByLabelText('Hasta'), {
      target: { value: '2026-06-01T00:00' },
    });

    expect(
      screen.getByText(/El rango de fechas no puede superar los 90 días\./),
    ).toBeInTheDocument();
    expect(screen.getByTestId('location-search').textContent).not.toContain(
      'from=',
    );
    expect(screen.getByTestId('location-search').textContent).not.toContain(
      'to=',
    );
    expect(auditApi.listAuditLogs).not.toHaveBeenCalled();
  });

  it('rango incompleto: no envía parámetros parciales', async () => {
    mockMspAdminSession();
    vi.mocked(auditApi.listAuditLogs).mockResolvedValue(makeList([makeLog()]));
    vi.mocked(organizationsApi.listOrganizations).mockResolvedValue(orgList);

    renderAuditPage('/audit-logs');
    await waitFor(() => expect(auditApi.listAuditLogs).toHaveBeenCalled());
    vi.mocked(auditApi.listAuditLogs).mockClear();

    fireEvent.change(screen.getByLabelText('Desde'), {
      target: { value: '2026-12-01T10:00' },
    });

    expect(
      screen.getByText(
        /Seleccioná ambas fechas \(Desde y Hasta\) para filtrar por rango\./,
      ),
    ).toBeInTheDocument();
    expect(screen.getByTestId('location-search').textContent).not.toContain(
      'from=',
    );
    expect(screen.getByTestId('location-search').textContent).not.toContain(
      'to=',
    );
    expect(auditApi.listAuditLogs).not.toHaveBeenCalled();
  });

  it('de rango válido a inválido: mantiene la consulta aplicada y comunica el estado', async () => {
    mockMspAdminSession();
    vi.mocked(auditApi.listAuditLogs).mockResolvedValue(makeList([makeLog()]));
    vi.mocked(organizationsApi.listOrganizations).mockResolvedValue(orgList);

    renderAuditPage('/audit-logs');
    await waitFor(() => expect(auditApi.listAuditLogs).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText('Desde'), {
      target: { value: '2026-12-01T10:00' },
    });
    fireEvent.change(screen.getByLabelText('Hasta'), {
      target: { value: '2026-12-10T10:30' },
    });

    await waitFor(() => {
      expect(screen.getByTestId('location-search').textContent).toContain(
        'from=',
      );
      expect(screen.getByTestId('location-search').textContent).toContain(
        'to=',
      );
    });

    const appliedSearch =
      screen.getByTestId('location-search').textContent ?? '';
    const appliedParams = new URLSearchParams(appliedSearch);
    const appliedFrom = appliedParams.get('from');
    const appliedTo = appliedParams.get('to');

    vi.mocked(auditApi.listAuditLogs).mockClear();

    fireEvent.change(screen.getByLabelText('Hasta'), {
      target: { value: '2026-11-30T10:30' },
    });

    expect(
      screen.getByText(/Se mantiene el rango aplicado anteriormente\./),
    ).toBeInTheDocument();
    expect(screen.getByText(/Rango aplicado:/)).toBeInTheDocument();
    expect(screen.queryByText(/sin rango aplicado/)).not.toBeInTheDocument();

    const retainedParams = new URLSearchParams(
      screen.getByTestId('location-search').textContent ?? '',
    );
    expect(retainedParams.get('from')).toBe(appliedFrom);
    expect(retainedParams.get('to')).toBe(appliedTo);
    expect(auditApi.listAuditLogs).not.toHaveBeenCalled();
  });

  it('carga un rango ISO UTC válido desde la URL y lo envía en la consulta', async () => {
    mockMspAdminSession();
    vi.mocked(auditApi.listAuditLogs).mockResolvedValue(makeList([makeLog()]));
    vi.mocked(organizationsApi.listOrganizations).mockResolvedValue(orgList);

    const urlFrom = '2026-12-01T13:00:00.000Z';
    const urlTo = '2026-12-10T13:30:00.000Z';

    renderAuditPage(
      `/audit-logs?from=${encodeURIComponent(urlFrom)}&to=${encodeURIComponent(urlTo)}`,
    );

    await waitFor(() => expect(auditApi.listAuditLogs).toHaveBeenCalled());
    const firstCall = vi.mocked(auditApi.listAuditLogs).mock.calls[0]?.[0];
    expect(firstCall).toMatchObject({
      from: urlFrom,
      to: urlTo,
      page: 1,
      limit: 20,
    });
    expect(
      screen.queryByText(/Las fechas ingresadas no son válidas/),
    ).not.toBeInTheDocument();
    expect((screen.getByLabelText('Desde') as HTMLInputElement).value).not.toBe(
      '',
    );
    expect((screen.getByLabelText('Hasta') as HTMLInputElement).value).not.toBe(
      '',
    );
  });

  it('limpia de la URL un rango de fechas inválido o incompleto sin enviarlo', async () => {
    mockMspAdminSession();
    vi.mocked(auditApi.listAuditLogs).mockResolvedValue(makeList([makeLog()]));
    vi.mocked(organizationsApi.listOrganizations).mockResolvedValue(orgList);

    renderAuditPage(
      '/audit-logs?from=2026-12-10T13%3A30%3A00.000Z&to=2026-12-01T13%3A00%3A00.000Z',
    );

    await waitFor(() => {
      const search = screen.getByTestId('location-search').textContent ?? '';
      expect(search).not.toContain('from=');
      expect(search).not.toContain('to=');
    });
    await waitFor(() => expect(auditApi.listAuditLogs).toHaveBeenCalled());
    const call = vi.mocked(auditApi.listAuditLogs).mock.calls[0]?.[0];
    expect(call?.from).toBeUndefined();
    expect(call?.to).toBeUndefined();
  });
});
