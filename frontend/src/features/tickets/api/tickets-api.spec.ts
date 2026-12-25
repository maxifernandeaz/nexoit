import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/api/client';
import { ticketsApi } from './tickets-api';

vi.mock('@/api/client', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

describe('ticketsApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('listTickets envía filtros válidos y nunca combina assignedToId con unassigned', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({
      data: {
        items: [],
        meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      },
    });

    const controller = new AbortController();
    await ticketsApi.listTickets(
      {
        page: 2,
        limit: 20,
        status: 'OPEN',
        priority: 'HIGH',
        assignedToId: '11111111-1111-4111-8111-111111111111',
        unassigned: true,
        search: '  TKT-0001  ',
      },
      controller.signal,
    );

    expect(apiClient.get).toHaveBeenCalledWith('/tickets', {
      params: {
        page: 2,
        limit: 20,
        status: 'OPEN',
        priority: 'HIGH',
        assignedToId: '11111111-1111-4111-8111-111111111111',
        search: 'TKT-0001',
      },
      signal: controller.signal,
    });
  });

  it('ejecuta getTicket, createTicket, updateTicket, deleteTicket y endpoints de comentarios', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: { id: 't-1' } });
    vi.mocked(apiClient.post).mockResolvedValue({ data: { id: 't-1' } });
    vi.mocked(apiClient.patch).mockResolvedValue({ data: { id: 't-1' } });
    vi.mocked(apiClient.delete).mockResolvedValue({ data: undefined });

    await ticketsApi.getTicket('t-1');
    expect(apiClient.get).toHaveBeenCalledWith('/tickets/t-1', {
      signal: undefined,
    });

    await ticketsApi.createTicket({
      title: 'Sin internet',
      description: 'No hay enlace',
      category: 'NETWORK',
      priority: 'HIGH',
    });
    expect(apiClient.post).toHaveBeenCalledWith('/tickets', {
      title: 'Sin internet',
      description: 'No hay enlace',
      category: 'NETWORK',
      priority: 'HIGH',
    });

    await ticketsApi.updateTicket('t-1', { status: 'IN_PROGRESS' });
    expect(apiClient.patch).toHaveBeenCalledWith('/tickets/t-1', {
      status: 'IN_PROGRESS',
    });

    await ticketsApi.deleteTicket('t-1');
    expect(apiClient.delete).toHaveBeenCalledWith('/tickets/t-1');

    await ticketsApi.listTicketComments('t-1', { page: 1, limit: 20 });
    expect(apiClient.get).toHaveBeenCalledWith('/tickets/t-1/comments', {
      params: { page: 1, limit: 20 },
      signal: undefined,
    });

    await ticketsApi.addTicketComment('t-1', {
      body: 'Revisando router',
      isInternal: true,
    });
    expect(apiClient.post).toHaveBeenCalledWith('/tickets/t-1/comments', {
      body: 'Revisando router',
      isInternal: true,
    });
  });
});
