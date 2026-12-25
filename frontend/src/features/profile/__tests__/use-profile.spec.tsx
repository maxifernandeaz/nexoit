import type { ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionResponse } from '@/api/generated';
import { authApi } from '@/features/auth/api/auth-api';
import * as sessionCoordinator from '@/api/session-coordinator';
import { SessionBridge } from '@/app/providers/session-bridge';
import { ROUTE_PATHS } from '@/app/router/route-paths';
import { createAppQueryClient } from '@/lib/query-client';
import { queryKeys } from '@/lib/query-keys';
import { useAuthStore } from '@/stores/auth.store';
import { useUiStore } from '@/stores/ui.store';
import { profileApi } from '../api/profile-api';
import {
  useChangePassword,
  useProfileSession,
  useUpdateProfile,
} from '../hooks/use-profile';
import { screen } from '@testing-library/react';

const toastSuccess = vi.fn();
const toastError = vi.fn();

vi.mock('sonner', () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: (...args: unknown[]) => toastError(...args),
  },
}));

vi.mock('@/features/auth/api/auth-api', () => ({
  authApi: {
    logout: vi.fn(),
    getMe: vi.fn(),
  },
}));

vi.mock('../api/profile-api', () => ({
  profileApi: {
    getProfileSession: vi.fn(),
    updateProfile: vi.fn(),
    changePassword: vi.fn(),
  },
}));

class MockBroadcastChannel {
  static channels = new Map<string, Set<MockBroadcastChannel>>();

  private readonly listeners = new Set<
    (event: MessageEvent<unknown>) => void
  >();

  readonly name: string;

  constructor(name: string) {
    this.name = name;
    const set = MockBroadcastChannel.channels.get(name) ?? new Set();
    set.add(this);
    MockBroadcastChannel.channels.set(name, set);
  }

  addEventListener(
    type: string,
    listener: (event: MessageEvent<unknown>) => void,
  ) {
    if (type === 'message') {
      this.listeners.add(listener);
    }
  }

  removeEventListener(
    type: string,
    listener: (event: MessageEvent<unknown>) => void,
  ) {
    if (type === 'message') {
      this.listeners.delete(listener);
    }
  }

  postMessage(data: unknown) {
    const peers = MockBroadcastChannel.channels.get(this.name);
    if (!peers) return;
    for (const peer of peers) {
      if (peer === this) continue;
      const event = new MessageEvent('message', { data });
      for (const listener of peer.listeners) {
        listener(event);
      }
    }
  }

  close() {
    MockBroadcastChannel.channels.get(this.name)?.delete(this);
    this.listeners.clear();
  }

  static reset() {
    MockBroadcastChannel.channels.clear();
  }
}

const session: SessionResponse = {
  accessToken: 'token-1',
  expiresIn: 900,
  tokenType: 'Bearer',
  requiresOrganizationSelection: false,
  user: {
    id: 'user-1',
    email: 'admin@nexoit.local',
    fullName: 'Admin NexoIT',
    platformRole: null,
  },
  activeOrganization: {
    id: 'org-1',
    name: 'NexoIT MSP',
    slug: 'nexoit-msp',
    type: 'MSP',
    mspId: null,
    role: 'MSP_ADMIN',
  },
  organizations: [
    {
      id: 'org-1',
      name: 'NexoIT MSP',
      slug: 'nexoit-msp',
      type: 'MSP',
      mspId: null,
      role: 'MSP_ADMIN',
    },
  ],
};

function LocationProbe({ testId }: { testId: string }) {
  const location = useLocation();
  return <span data-testid={testId}>{location.pathname}</span>;
}

describe('use-profile hooks', () => {
  let queryClient: ReturnType<typeof createAppQueryClient>;

  beforeEach(() => {
    vi.clearAllMocks();
    MockBroadcastChannel.reset();
    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);
    queryClient = createAppQueryClient();
    useAuthStore.setState({
      status: 'authenticated',
      sessionEpoch: 1,
      accessToken: 'token-1',
      expiresIn: 900,
      user: session.user,
      activeOrganization: session.activeOrganization,
      organizations: session.organizations,
      isTransitioningContext: false,
    });
    useUiStore.getState().setContextBanner(null);
  });

  afterEach(() => {
    queryClient.clear();
    MockBroadcastChannel.reset();
    vi.unstubAllGlobals();
  });

  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  }

  it('useProfileSession consulta /auth/me con queryKey profile.detail(scopeKey) y sincroniza el store preservando token/contexto', async () => {
    const syncedSession: SessionResponse = {
      ...session,
      accessToken: null,
      expiresIn: null,
      tokenType: null,
      user: { ...session.user, fullName: 'Nombre Actualizado' },
      organizations: [
        ...session.organizations,
        {
          id: 'org-2',
          name: 'Cliente Uno',
          slug: 'cliente-uno',
          type: 'CLIENT',
          mspId: 'org-1',
          role: 'CLIENT_ADMIN',
        },
      ],
    };
    vi.mocked(profileApi.getProfileSession).mockResolvedValue(syncedSession);

    const { result } = renderHook(() => useProfileSession(), { wrapper });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(profileApi.getProfileSession).toHaveBeenCalledTimes(1);
    const state = useAuthStore.getState();
    expect(state.user?.fullName).toBe('Nombre Actualizado');
    expect(state.accessToken).toBe('token-1');
    expect(state.activeOrganization?.id).toBe('org-1');
    expect(state.status).toBe('authenticated');
    expect(state.organizations).toHaveLength(2);

    const cached = queryClient.getQueryData(
      queryKeys.profile.detail(result.current.scopeKey),
    );
    expect(cached).toEqual(syncedSession);
  });

  it('useUpdateProfile actualiza authStore, cache de profile.detail y muestra toast de éxito', async () => {
    const scopeKey = 'user-1:MSP_ADMIN:org-1';
    queryClient.setQueryData(queryKeys.profile.detail(scopeKey), session);
    vi.mocked(profileApi.updateProfile).mockResolvedValue({
      id: session.user.id,
      email: session.user.email,
      fullName: 'Nombre Editado',
      platformRole: session.user.platformRole,
      updatedAt: '2026-12-19T10:00:00.000Z',
    });

    const { result } = renderHook(() => useUpdateProfile(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ fullName: 'Nombre Editado' });
    });

    expect(useAuthStore.getState().user?.fullName).toBe('Nombre Editado');
    const cached = queryClient.getQueryData<SessionResponse>(
      queryKeys.profile.detail(scopeKey),
    );
    expect(cached?.user.fullName).toBe('Nombre Editado');
    expect(cached?.activeOrganization?.id).toBe('org-1');
    expect(toastSuccess).toHaveBeenCalledWith(
      'Perfil actualizado correctamente.',
    );
  });

  it('useChangePassword muestra toast y reutiliza useLogout (una sola limpieza/evento) cerrando sesión', async () => {
    vi.mocked(profileApi.changePassword).mockResolvedValue({
      message: 'Contraseña actualizada correctamente',
    });
    vi.mocked(authApi.logout).mockResolvedValue(undefined);
    const publishSpy = vi.spyOn(sessionCoordinator, 'publishAuthEvent');
    queryClient.setQueryData(
      queryKeys.profile.detail('user-1:MSP_ADMIN:org-1'),
      session,
    );
    useUiStore.getState().setContextBanner({ variant: 'info', title: 'ctx' });

    const { result } = renderHook(() => useChangePassword(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[ROUTE_PATHS.PROFILE]}>
            <SessionBridge />
            <Routes>
              <Route
                path="*"
                element={
                  <>
                    <LocationProbe testId="path-main" />
                    {children}
                  </>
                }
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      ),
    });

    await act(async () => {
      await result.current.mutateAsync({
        currentPassword: 'ActualSegura!123',
        newPassword: 'NuevaSegura!456',
      });
    });

    expect(toastSuccess).toHaveBeenCalledTimes(1);
    expect(toastSuccess).toHaveBeenCalledWith(
      'Contraseña actualizada correctamente. Se cerrará tu sesión activa.',
    );
    expect(authApi.logout).toHaveBeenCalledTimes(1);
    expect(publishSpy).toHaveBeenCalledTimes(1);
    expect(publishSpy).toHaveBeenCalledWith({ type: 'LOGOUT' });
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useUiStore.getState().contextBanner).toBeNull();
    expect(
      queryClient.getQueryData(
        queryKeys.profile.detail('user-1:MSP_ADMIN:org-1'),
      ),
    ).toBeUndefined();

    await waitFor(() => {
      expect(screen.getByTestId('path-main')).toHaveTextContent(
        ROUTE_PATHS.LOGIN,
      );
    });
  });
});
