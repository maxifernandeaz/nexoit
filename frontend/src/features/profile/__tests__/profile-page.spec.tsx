import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiError } from '@/api/error-normalizer';
import type {
  OrganizationOption,
  Role,
  SessionResponse,
  UserSummary,
} from '@/api/generated';
import { organizationsApi } from '@/features/organizations/api/organizations-api';
import { useAuthStore } from '@/stores/auth.store';
import { profileApi } from '../api/profile-api';
import { ProfilePage } from '../pages/profile-page';

vi.mock('../api/profile-api', () => ({
  profileApi: {
    getProfileSession: vi.fn(),
    updateProfile: vi.fn(),
    changePassword: vi.fn(),
  },
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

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

const baseUser: UserSummary = {
  id: 'user-1',
  email: 'usuario@nexoit.local',
  fullName: 'Usuario Base',
  platformRole: null,
};

function makeOrganization(
  id: string,
  name: string,
  type: 'MSP' | 'CLIENT',
  role: Role,
): OrganizationOption {
  return {
    id,
    name,
    slug: id,
    type,
    mspId: type === 'CLIENT' ? 'org-1' : null,
    role,
  };
}

const mspOrg = makeOrganization('org-1', 'NexoIT MSP', 'MSP', 'MSP_ADMIN');
const clientOrg = makeOrganization(
  'org-2',
  'Cliente Demo',
  'CLIENT',
  'CLIENT_USER',
);

function makeSession(
  overrides: Partial<SessionResponse> = {},
): SessionResponse {
  return {
    accessToken: null,
    expiresIn: null,
    tokenType: null,
    requiresOrganizationSelection: false,
    user: baseUser,
    activeOrganization: mspOrg,
    organizations: [mspOrg, clientOrg],
    ...overrides,
  };
}

function setAuthenticatedSession(
  user: UserSummary,
  activeOrganization: OrganizationOption | null,
  organizations: OrganizationOption[],
) {
  useAuthStore.setState({
    status: 'authenticated',
    sessionEpoch: 1,
    accessToken: 'jwt-1',
    expiresIn: 900,
    user,
    activeOrganization,
    organizations,
    isTransitioningContext: false,
  });
}

function renderProfilePage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/profile']}>
        <ProfilePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function findPasswordErrorAlert(): Promise<HTMLElement> {
  let errorAlert: HTMLElement | undefined;

  await waitFor(() => {
    const alerts = screen.getAllByRole('alert');
    errorAlert = alerts.find(
      (alert) =>
        within(alert).queryByText('Se cerrarán todas tus sesiones activas') ===
        null,
    );
    expect(errorAlert).toBeDefined();
  });

  if (!errorAlert) {
    throw new Error('No se encontró el bloque de errores de contraseña.');
  }

  return errorAlert;
}

describe('ProfilePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setAuthenticatedSession(baseUser, mspOrg, [mspOrg, clientOrg]);
    vi.mocked(profileApi.getProfileSession).mockResolvedValue(makeSession());
  });

  it('muestra los datos del store de inmediato y sincroniza en segundo plano sin consultar /api/organizations/:id', async () => {
    let resolveSession: (value: SessionResponse) => void = () => {};
    const pendingSession = new Promise<SessionResponse>((resolve) => {
      resolveSession = resolve;
    });
    vi.mocked(profileApi.getProfileSession).mockReturnValue(pendingSession);

    renderProfilePage();

    expect(
      screen.getByRole('heading', { name: 'Mi perfil' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre completo')).toHaveValue(
      'Usuario Base',
    );
    expect(screen.getByText('usuario@nexoit.local')).toBeInTheDocument();

    const syncedSession = makeSession({
      user: { ...baseUser, fullName: 'Usuario Sincronizado' },
      organizations: [
        mspOrg,
        clientOrg,
        makeOrganization('org-3', 'Otro Cliente', 'CLIENT', 'CLIENT_ADMIN'),
      ],
    });
    await act(async () => {
      resolveSession(syncedSession);
    });

    await waitFor(() => {
      expect(screen.getByLabelText('Nombre completo')).toHaveValue(
        'Usuario Sincronizado',
      );
    });
    expect(useAuthStore.getState().organizations).toHaveLength(3);
    expect(useAuthStore.getState().accessToken).toBe('jwt-1');
    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(useAuthStore.getState().sessionEpoch).toBe(1);
    expect(useAuthStore.getState().activeOrganization?.id).toBe('org-1');
    expect(organizationsApi.getOrganization).not.toHaveBeenCalled();
    expect(organizationsApi.listOrganizations).not.toHaveBeenCalled();
  });

  it('muestra un banner recuperable con Reintentar sin perder la visualización base', async () => {
    const user = userEvent.setup();
    const serverError: ApiError = {
      status: 500,
      message: 'Error interno del servidor',
      messages: ['Error interno del servidor'],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    };
    vi.mocked(profileApi.getProfileSession)
      .mockRejectedValueOnce(serverError)
      .mockResolvedValueOnce(makeSession());

    renderProfilePage();

    expect(
      await screen.findByText('No pudimos actualizar tu perfil'),
    ).toBeInTheDocument();
    expect(screen.getByText('Error interno del servidor')).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre completo')).toHaveValue(
      'Usuario Base',
    );

    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => {
      expect(
        screen.queryByText('No pudimos actualizar tu perfil'),
      ).not.toBeInTheDocument();
    });
    expect(profileApi.getProfileSession).toHaveBeenCalledTimes(2);
  });

  it('muestra la vista de Plataforma sin organización activa ni listado para PLATFORM_ADMIN', async () => {
    const platformUser: UserSummary = {
      id: 'platform-1',
      email: 'platform@nexoit.local',
      fullName: 'Platform Admin',
      platformRole: 'PLATFORM_ADMIN',
    };
    setAuthenticatedSession(platformUser, null, []);
    vi.mocked(profileApi.getProfileSession).mockResolvedValue(
      makeSession({
        user: platformUser,
        activeOrganization: null,
        organizations: [],
      }),
    );

    renderProfilePage();

    expect(
      await screen.findAllByText('Administrador de Plataforma'),
    ).not.toHaveLength(0);
    expect(
      screen.getByText(
        'Tu cuenta opera a nivel de plataforma y no tiene una organización tenant asociada.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Organizaciones disponibles'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('NexoIT MSP')).not.toBeInTheDocument();
  });

  it('muestra la organización activa y el listado de solo lectura para usuarios CLIENT', async () => {
    const activeClient = makeOrganization(
      'client-1',
      'Acme Corp',
      'CLIENT',
      'CLIENT_USER',
    );
    const otherClient = makeOrganization(
      'client-2',
      'Acme Soporte',
      'CLIENT',
      'CLIENT_ADMIN',
    );
    setAuthenticatedSession(baseUser, activeClient, [
      activeClient,
      otherClient,
    ]);
    vi.mocked(profileApi.getProfileSession).mockResolvedValue(
      makeSession({
        activeOrganization: activeClient,
        organizations: [activeClient, otherClient],
      }),
    );

    renderProfilePage();

    expect(screen.getAllByText('Acme Corp').length).toBeGreaterThan(0);
    expect(screen.getByText('Acme Soporte')).toBeInTheDocument();
    expect(screen.getByText('Organizaciones disponibles')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Para cambiar de organización activa, usá el selector del encabezado.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /cambiar de organización/i }),
    ).not.toBeInTheDocument();
  });

  it('muestra correo, rol e identificador en solo lectura sin controles para editarlos ni eliminar la cuenta', async () => {
    renderProfilePage();

    expect(await screen.findByText('Correo electrónico')).toBeInTheDocument();
    expect(
      screen.getByText('El correo electrónico no se puede modificar.'),
    ).toBeInTheDocument();
    expect(screen.getByText('user-1')).toBeInTheDocument();
    expect(
      screen.queryByRole('textbox', { name: /correo electrónico/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /eliminar/i }),
    ).not.toBeInTheDocument();
  });

  it('actualiza el nombre completo desde el formulario y conserva la sesión activa', async () => {
    const user = userEvent.setup();
    vi.mocked(profileApi.updateProfile).mockResolvedValue({
      id: baseUser.id,
      email: baseUser.email,
      fullName: 'Nombre Editado',
      platformRole: null,
      updatedAt: '2026-12-19T12:00:00.000Z',
    });

    renderProfilePage();

    const input = screen.getByLabelText('Nombre completo');
    await user.clear(input);
    await user.type(input, 'Nombre Editado');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => {
      expect(profileApi.updateProfile).toHaveBeenCalledWith({
        fullName: 'Nombre Editado',
      });
    });
    expect(useAuthStore.getState().user?.fullName).toBe('Nombre Editado');
    expect(useAuthStore.getState().accessToken).toBe('jwt-1');
    expect(useAuthStore.getState().activeOrganization?.id).toBe('org-1');
  });

  it('advierte el cierre de sesiones y muestra los requisitos del formulario de contraseña', async () => {
    renderProfilePage();

    expect(
      await screen.findByText('Se cerrarán todas tus sesiones activas'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Contraseña actual')).toBeInTheDocument();
    expect(screen.getByLabelText('Nueva contraseña')).toBeInTheDocument();
    expect(
      screen.getByLabelText('Confirmar nueva contraseña'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Al menos 12 caracteres y un máximo de 72 bytes UTF-8/),
    ).toBeInTheDocument();
  });

  it('envía solo currentPassword y newPassword al cambiar la contraseña', async () => {
    const user = userEvent.setup();
    vi.mocked(profileApi.changePassword).mockRejectedValue({
      status: 401,
      message: 'La contraseña actual es incorrecta.',
      messages: ['La contraseña actual es incorrecta.'],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    } satisfies ApiError);

    renderProfilePage();

    await user.type(
      screen.getByLabelText('Contraseña actual'),
      'OldPassword123!',
    );
    await user.type(
      screen.getByLabelText('Nueva contraseña'),
      'NewPassword123!',
    );
    await user.type(
      screen.getByLabelText('Confirmar nueva contraseña'),
      'NewPassword123!',
    );
    await user.click(
      screen.getByRole('button', { name: 'Actualizar contraseña' }),
    );

    await waitFor(() => {
      expect(profileApi.changePassword).toHaveBeenCalledWith({
        currentPassword: 'OldPassword123!',
        newPassword: 'NewPassword123!',
      });
    });
  });

  it('muestra el texto genérico y la lista completa cuando el backend devuelve varios mensajes 400', async () => {
    const user = userEvent.setup();
    const messages = [
      'Debe tener al menos 12 caracteres.',
      'Debe incluir al menos 3 de 4 categorías.',
    ];
    vi.mocked(profileApi.changePassword).mockRejectedValue({
      status: 400,
      message: 'Error de validación',
      messages,
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    } satisfies ApiError);

    renderProfilePage();

    await user.type(
      screen.getByLabelText('Contraseña actual'),
      'OldPassword123!',
    );
    await user.type(
      screen.getByLabelText('Nueva contraseña'),
      'NewPassword123!',
    );
    await user.type(
      screen.getByLabelText('Confirmar nueva contraseña'),
      'NewPassword123!',
    );
    await user.click(
      screen.getByRole('button', { name: 'Actualizar contraseña' }),
    );

    const errorBlock = await findPasswordErrorAlert();
    expect(
      within(errorBlock).getByText(
        'La nueva contraseña no cumple los requisitos:',
      ),
    ).toBeInTheDocument();
    expect(
      within(errorBlock).getByText('Debe tener al menos 12 caracteres.'),
    ).toBeInTheDocument();
    expect(
      within(errorBlock).getByText('Debe incluir al menos 3 de 4 categorías.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Error de validación')).not.toBeInTheDocument();
  });

  it('muestra directamente el mensaje cuando el backend devuelve un solo mensaje 400', async () => {
    const user = userEvent.setup();
    const message =
      'La nueva contraseña debe ser distinta a la contraseña actual';
    vi.mocked(profileApi.changePassword).mockRejectedValue({
      status: 400,
      message,
      messages: [message],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    } satisfies ApiError);

    renderProfilePage();

    await user.type(
      screen.getByLabelText('Contraseña actual'),
      'OldPassword123!',
    );
    await user.type(
      screen.getByLabelText('Nueva contraseña'),
      'NewPassword123!',
    );
    await user.type(
      screen.getByLabelText('Confirmar nueva contraseña'),
      'NewPassword123!',
    );
    await user.click(
      screen.getByRole('button', { name: 'Actualizar contraseña' }),
    );

    const errorBlock = await findPasswordErrorAlert();
    expect(
      within(errorBlock).getByText(
        'La nueva contraseña debe ser distinta a la contraseña actual',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('La nueva contraseña no cumple los requisitos:'),
    ).not.toBeInTheDocument();
    expect(within(errorBlock).queryByRole('listitem')).not.toBeInTheDocument();
  });
});
