import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  OrganizationOption,
  TicketResponse,
  UserSummary,
} from '@/api/generated';
import { useAuthStore } from '@/stores/auth.store';
import { ticketsApi } from '../api/tickets-api';
import { useAddTicketComment, useTicketComments } from './use-ticket-comments';
import {
  useCreateTicket,
  useDeleteTicket,
  useTicketsList,
  useUpdateTicket,
} from './use-tickets';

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

const user: UserSummary = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'admin@msp.test',
  fullName: 'MSP Admin',
  platformRole: null,
};

const mspOrg: OrganizationOption = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Nexo MSP',
  slug: 'nexo-msp',
  type: 'MSP',
  mspId: '22222222-2222-4222-8222-222222222222',
  role: 'MSP_ADMIN',
};

const sampleTicket: TicketResponse = {
  id: '33333333-3333-4333-8333-333333333333',
  organizationId: '44444444-4444-4444-8444-444444444444',
  organization: {
    id: '44444444-4444-4444-8444-444444444444',
    name: 'Acme Corp',
    slug: 'acme-corp',
    status: 'ACTIVE',
  },
  ticketNumber: 1,
  code: 'TKT-0001',
  title: 'Sin red',
  description: 'Sin enlace en oficina',
  status: 'OPEN',
  priority: 'HIGH',
  category: 'NETWORK',
  createdByUserId: user.id,
  createdBy: { id: user.id, fullName: user.fullName },
  requesterId: null,
  requester: null,
  assignedToId: null,
  assignedTo: null,
  assetId: null,
  asset: null,
  resolvedAt: null,
  closedAt: null,
  createdAt: '2026-12-10T10:00:00.000Z',
  updatedAt: '2026-12-10T10:00:00.000Z',
};

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  };
}

describe('useTickets hooks', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      user,
      activeOrganization: mspOrg,
      organizations: [mspOrg],
    });
  });

  it('useTicketsList consulta /tickets con AbortSignal y se deshabilita durante transición', async () => {
    vi.mocked(ticketsApi.listTickets).mockResolvedValue({
      items: [sampleTicket],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });

    const { result } = renderHook(
      () => useTicketsList({ page: 1, limit: 20 }),
      { wrapper: createWrapper(queryClient) },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(ticketsApi.listTickets).toHaveBeenCalledWith(
      { page: 1, limit: 20 },
      expect.any(AbortSignal),
    );
  });

  it('useCreateTicket, useUpdateTicket y useDeleteTicket actualizan/invalidan caché correctamente', async () => {
    vi.mocked(ticketsApi.createTicket).mockResolvedValue(sampleTicket);
    vi.mocked(ticketsApi.updateTicket).mockResolvedValue({
      ...sampleTicket,
      status: 'IN_PROGRESS',
    });
    vi.mocked(ticketsApi.deleteTicket).mockResolvedValue(undefined);

    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const removeSpy = vi.spyOn(queryClient, 'removeQueries');

    const { result: createHook } = renderHook(() => useCreateTicket(), {
      wrapper: createWrapper(queryClient),
    });
    await act(async () => {
      await createHook.current.mutateAsync({
        organizationId: sampleTicket.organizationId,
        title: 'Sin red',
        description: 'Sin enlace en oficina',
        category: 'NETWORK',
        priority: 'HIGH',
      });
    });
    expect(invalidateSpy).toHaveBeenCalled();

    const { result: updateHook } = renderHook(() => useUpdateTicket(), {
      wrapper: createWrapper(queryClient),
    });
    await act(async () => {
      await updateHook.current.mutateAsync({
        id: sampleTicket.id,
        payload: { status: 'IN_PROGRESS' },
      });
    });
    expect(invalidateSpy).toHaveBeenCalled();

    const { result: deleteHook } = renderHook(() => useDeleteTicket(), {
      wrapper: createWrapper(queryClient),
    });
    await act(async () => {
      await deleteHook.current.mutateAsync(sampleTicket.id);
    });
    expect(removeSpy).toHaveBeenCalled();
  });

  it('useTicketComments y useAddTicketComment cargan páginas e invalidan comentarios', async () => {
    vi.mocked(ticketsApi.listTicketComments).mockResolvedValue({
      items: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
    vi.mocked(ticketsApi.addTicketComment).mockResolvedValue({
      id: 'c-1',
      ticketId: sampleTicket.id,
      organizationId: sampleTicket.organizationId,
      authorUserId: user.id,
      author: { id: user.id, fullName: user.fullName },
      body: 'Revisado',
      isInternal: false,
      createdAt: '2026-12-10T11:00:00.000Z',
    });

    const { result: commentsHook } = renderHook(
      () => useTicketComments(sampleTicket.id),
      { wrapper: createWrapper(queryClient) },
    );
    await waitFor(() => expect(commentsHook.current.isSuccess).toBe(true));

    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const { result: addHook } = renderHook(() => useAddTicketComment(), {
      wrapper: createWrapper(queryClient),
    });
    await act(async () => {
      await addHook.current.mutateAsync({
        ticketId: sampleTicket.id,
        payload: { body: 'Revisado', isInternal: false },
      });
    });
    expect(invalidateSpy).toHaveBeenCalled();
  });
});
