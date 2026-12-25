import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authClient } from '@/api/auth-client';
import type { OrganizationOption, SessionResponse } from '@/api/generated';
import { refreshSession } from '@/api/refresh-manager';
import {
  AUTH_BROADCAST_CHANNEL,
  getCoordinatorTabId,
  type AuthBroadcastEvent,
} from '@/api/session-coordinator';
import { ROUTE_PATHS } from '@/app/router/route-paths';
import * as bootstrapHookModule from '@/features/auth/hooks/use-bootstrap-session';
import { createAppQueryClient } from '@/lib/query-client';
import { useAuthStore } from '@/stores/auth.store';
import { useUiStore } from '@/stores/ui.store';
import { SessionBridge } from './session-bridge';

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
    if (!peers) {
      return;
    }

    for (const peer of peers) {
      if (peer === this) {
        continue;
      }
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

const mspOrg: OrganizationOption = {
  id: 'org-msp-1',
  name: 'NexoIT MSP',
  slug: 'nexoit-msp',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

const clientOrg: OrganizationOption = {
  id: 'org-client-1',
  name: 'Acme Corp',
  slug: 'acme-corp',
  type: 'CLIENT',
  mspId: 'org-msp-1',
  role: 'CLIENT_ADMIN',
};

const userMspSession: SessionResponse = {
  accessToken: 'msp-token',
  expiresIn: 900,
  tokenType: 'Bearer',
  requiresOrganizationSelection: false,
  user: {
    id: 'user-msp',
    email: 'msp@nexoit.local',
    fullName: 'Usuario MSP',
    platformRole: null,
  },
  activeOrganization: mspOrg,
  organizations: [mspOrg, clientOrg],
};

const userClientSession: SessionResponse = {
  accessToken: 'client-token',
  expiresIn: 900,
  tokenType: 'Bearer',
  requiresOrganizationSelection: false,
  user: {
    id: 'user-client',
    email: 'client@acme.local',
    fullName: 'Usuario Cliente',
    platformRole: null,
  },
  activeOrganization: clientOrg,
  organizations: [clientOrg],
};

const pendingSession: SessionResponse = {
  accessToken: null,
  expiresIn: null,
  tokenType: null,
  requiresOrganizationSelection: true,
  user: {
    id: 'user-multi',
    email: 'multi@nexoit.local',
    fullName: 'Usuario Multi',
    platformRole: null,
  },
  activeOrganization: null,
  organizations: [mspOrg, clientOrg],
};

function emitForeignAuthEvent(event: AuthBroadcastEvent) {
  const peer = new MockBroadcastChannel(AUTH_BROADCAST_CHANNEL);
  peer.postMessage(event);
  peer.close();
}

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="current-path">{location.pathname}</span>;
}

function makeAxiosHttpError(
  status: number,
  message: string,
  config: InternalAxiosRequestConfig,
) {
  return {
    isAxiosError: true,
    config,
    response: {
      status,
      statusText: 'Error',
      headers: {},
      config,
      data: { statusCode: status, message },
    },
  };
}

describe('SessionBridge', () => {
  let originalAdapter: typeof authClient.defaults.adapter;

  beforeEach(() => {
    originalAdapter = authClient.defaults.adapter;
    MockBroadcastChannel.reset();
    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);
    vi.stubGlobal('navigator', {
      locks: {
        request: async <T,>(
          _name: string,
          optionsOrCallback: LockOptions | (() => Promise<T>),
          maybeCallback?: () => Promise<T>,
        ): Promise<T> => {
          const callback =
            typeof optionsOrCallback === 'function'
              ? optionsOrCallback
              : maybeCallback!;
          return callback();
        },
      },
    });
    useAuthStore.getState().setSession(userMspSession);
    useUiStore.getState().setContextBanner({
      variant: 'info',
      title: 'Contexto activo',
    });
  });

  afterEach(() => {
    authClient.defaults.adapter = originalAdapter;
    MockBroadcastChannel.reset();
    useUiStore.getState().setContextBanner(null);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function renderBridge(initialPath: string) {
    const queryClient = createAppQueryClient();
    queryClient.setQueryData(['tenant-data'], { items: ['stale-item'] });

    const view = render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[initialPath]}>
          <SessionBridge />
          <Routes>
            <Route path="*" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    return { queryClient, ...view };
  }

  it.each(['LOGOUT', 'SESSION_INVALIDATED'] as const)(
    'limpia caché, contextBanner y redirige a /login cuando otra pestaña emite %s',
    async (eventType) => {
      const { queryClient } = renderBridge(ROUTE_PATHS.DASHBOARD);

      emitForeignAuthEvent({
        type: eventType,
        senderId: `${getCoordinatorTabId()}-tab-2`,
      });

      await waitFor(() => {
        expect(screen.getByTestId('current-path')).toHaveTextContent(
          ROUTE_PATHS.LOGIN,
        );
      });

      expect(useAuthStore.getState().status).toBe('unauthenticated');
      expect(useUiStore.getState().contextBanner).toBeNull();
      expect(queryClient.getQueryData(['tenant-data'])).toBeUndefined();
    },
  );

  it('reconcilia ORGANIZATION_CHANGED limpiando caché, refrescando sesión y redirigiendo si la ruta pierde permiso', async () => {
    authClient.defaults.adapter = async (config) => ({
      data: {
        ...userMspSession,
        accessToken: 'switched-client-token',
        activeOrganization: clientOrg,
      },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    });

    const { queryClient } = renderBridge(ROUTE_PATHS.ORGANIZATIONS);

    emitForeignAuthEvent({
      type: 'ORGANIZATION_CHANGED',
      senderId: `${getCoordinatorTabId()}-tab-2`,
      userId: userMspSession.user.id,
      organizationId: clientOrg.id,
    });

    await waitFor(() => {
      expect(screen.getByTestId('current-path')).toHaveTextContent(
        ROUTE_PATHS.DASHBOARD,
      );
    });

    expect(useAuthStore.getState().activeOrganization?.id).toBe(clientOrg.id);
    expect(useAuthStore.getState().accessToken).toBe('switched-client-token');
    expect(useUiStore.getState().contextBanner).toBeNull();
    expect(queryClient.getQueryData(['tenant-data'])).toBeUndefined();
  });

  it('reconcilia SESSION_ESTABLISHED cuando esta pestaña ya estaba autenticada (cambio de cuenta en otra pestaña)', async () => {
    let refreshCalls = 0;
    authClient.defaults.adapter = async (config) => {
      refreshCalls += 1;
      return {
        data: userClientSession,
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    const { queryClient } = renderBridge(ROUTE_PATHS.ORGANIZATIONS);

    expect(useAuthStore.getState().user?.id).toBe('user-msp');

    emitForeignAuthEvent({
      type: 'SESSION_ESTABLISHED',
      senderId: `${getCoordinatorTabId()}-tab-2`,
      userId: userClientSession.user.id,
      activeOrganizationId: clientOrg.id,
      requiresOrganizationSelection: false,
    });

    await waitFor(() => {
      expect(useAuthStore.getState().user?.id).toBe('user-client');
    });

    await waitFor(() => {
      expect(screen.getByTestId('current-path')).toHaveTextContent(
        ROUTE_PATHS.DASHBOARD,
      );
    });

    expect(refreshCalls).toBe(1);
    expect(useAuthStore.getState().accessToken).toBe('client-token');
    expect(useAuthStore.getState().activeOrganization?.id).toBe(clientOrg.id);
    expect(useUiStore.getState().contextBanner).toBeNull();
    expect(queryClient.getQueryData(['tenant-data'])).toBeUndefined();
  });

  it('reconcilia SESSION_ESTABLISHED hacia /select-organization si la nueva sesión en otra pestaña requiere elegir organización', async () => {
    authClient.defaults.adapter = async (config) => ({
      data: pendingSession,
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    });

    renderBridge(ROUTE_PATHS.TICKETS);

    emitForeignAuthEvent({
      type: 'SESSION_ESTABLISHED',
      senderId: `${getCoordinatorTabId()}-tab-2`,
      userId: pendingSession.user.id,
      activeOrganizationId: null,
      requiresOrganizationSelection: true,
    });

    await waitFor(() => {
      expect(useAuthStore.getState().status).toBe('pending_organization');
    });

    await waitFor(() => {
      expect(screen.getByTestId('current-path')).toHaveTextContent(
        ROUTE_PATHS.SELECT_ORGANIZATION,
      );
    });
  });

  it('sincroniza una pestaña unauthenticated en /login cuando otra pestaña emite SESSION_ESTABLISHED', async () => {
    useAuthStore.getState().clearSession();
    authClient.defaults.adapter = async (config) => ({
      data: userClientSession,
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    });

    renderBridge(ROUTE_PATHS.LOGIN);

    emitForeignAuthEvent({
      type: 'SESSION_ESTABLISHED',
      senderId: `${getCoordinatorTabId()}-tab-2`,
      userId: userClientSession.user.id,
      activeOrganizationId: clientOrg.id,
      requiresOrganizationSelection: false,
    });

    await waitFor(() => {
      expect(screen.getByTestId('current-path')).toHaveTextContent(
        ROUTE_PATHS.DASHBOARD,
      );
    });

    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it('preserva la sesión sin expulsar si la reconciliación de SESSION_ESTABLISHED falla con error transitorio', async () => {
    authClient.defaults.adapter = async (config) => {
      throw makeAxiosHttpError(
        503,
        'Servicio temporalmente no disponible',
        config,
      );
    };

    renderBridge(ROUTE_PATHS.TICKETS);

    emitForeignAuthEvent({
      type: 'SESSION_ESTABLISHED',
      senderId: `${getCoordinatorTabId()}-tab-2`,
      userId: userClientSession.user.id,
      activeOrganizationId: clientOrg.id,
      requiresOrganizationSelection: false,
    });

    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(useAuthStore.getState().user?.id).toBe('user-msp');
    expect(screen.getByTestId('current-path')).toHaveTextContent(
      ROUTE_PATHS.TICKETS,
    );
  });

  it('ignora eventos durante bootstrap en progreso para no duplicar refresh ni desviar la ruta inicial', async () => {
    vi.spyOn(bootstrapHookModule, 'isBootstrapInProgress').mockReturnValue(
      true,
    );
    const adapterSpy = vi.fn();
    authClient.defaults.adapter = adapterSpy;

    renderBridge(ROUTE_PATHS.TICKETS);

    emitForeignAuthEvent({
      type: 'SESSION_ESTABLISHED',
      senderId: `${getCoordinatorTabId()}-tab-2`,
      userId: userClientSession.user.id,
      activeOrganizationId: clientOrg.id,
      requiresOrganizationSelection: false,
    });

    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(adapterSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('current-path')).toHaveTextContent(
      ROUTE_PATHS.TICKETS,
    );
  });

  it.each([
    {
      path: ROUTE_PATHS.INVITATIONS_ACCEPT,
      eventType: 'LOGOUT' as const,
    },
    {
      path: `${ROUTE_PATHS.INVITATIONS_ACCEPT}/`,
      eventType: 'LOGOUT' as const,
    },
    {
      path: ROUTE_PATHS.INVITATIONS_ACCEPT,
      eventType: 'SESSION_INVALIDATED' as const,
    },
    {
      path: `${ROUTE_PATHS.INVITATIONS_ACCEPT}/`,
      eventType: 'SESSION_INVALIDATED' as const,
    },
  ])(
    'mantiene al usuario en $path cuando otra pestaña emite $eventType',
    async ({ path, eventType }) => {
      const { queryClient } = renderBridge(path);

      emitForeignAuthEvent({
        type: eventType,
        senderId: `${getCoordinatorTabId()}-tab-2`,
      });

      await waitFor(() => {
        expect(useAuthStore.getState().status).toBe('unauthenticated');
      });

      expect(useUiStore.getState().contextBanner).toBeNull();
      expect(queryClient.getQueryData(['tenant-data'])).toBeUndefined();
      expect(screen.getByTestId('current-path')).toHaveTextContent(path);
    },
  );

  it.each([
    ROUTE_PATHS.INVITATIONS_ACCEPT,
    `${ROUTE_PATHS.INVITATIONS_ACCEPT}/`,
  ])(
    'mantiene al usuario en %s cuando se dispara registerSessionInvalidatedHandler',
    async (path) => {
      vi.spyOn(bootstrapHookModule, 'isBootstrapInProgress').mockReturnValue(
        false,
      );
      authClient.defaults.adapter = async (config) => {
        throw makeAxiosHttpError(401, 'Refresh inválido', config);
      };

      renderBridge(path);

      await expect(refreshSession()).rejects.toMatchObject({ status: 401 });

      await waitFor(() => {
        expect(useAuthStore.getState().status).toBe('unauthenticated');
      });

      expect(useUiStore.getState().contextBanner).toBeNull();
      expect(screen.getByTestId('current-path')).toHaveTextContent(path);
    },
  );

  it.each([
    ROUTE_PATHS.INVITATIONS_ACCEPT,
    `${ROUTE_PATHS.INVITATIONS_ACCEPT}/`,
  ])(
    'actualiza a pending_organization sin redirigir desde %s',
    async (path) => {
      authClient.defaults.adapter = async (config) => ({
        data: pendingSession,
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      });

      renderBridge(path);

      emitForeignAuthEvent({
        type: 'SESSION_ESTABLISHED',
        senderId: `${getCoordinatorTabId()}-tab-2`,
        userId: pendingSession.user.id,
        activeOrganizationId: null,
        requiresOrganizationSelection: true,
      });

      await waitFor(() => {
        expect(useAuthStore.getState().status).toBe('pending_organization');
      });

      expect(screen.getByTestId('current-path')).toHaveTextContent(path);
    },
  );
});
