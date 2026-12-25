import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_BROADCAST_CHANNEL,
  getCoordinatorTabId,
  publishAuthEvent,
  runWithSessionLock,
  SESSION_LOCK_NAME,
  SessionLockError,
  subscribeAuthEvents,
  type AuthBroadcastEvent,
} from './session-coordinator';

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

function createQueuedLockManager() {
  const queues = new Map<string, Promise<void>>();

  return {
    request: vi.fn(
      async <T>(
        name: string,
        optionsOrCallback: LockOptions | (() => Promise<T>),
        maybeCallback?: () => Promise<T>,
      ): Promise<T> => {
        const options =
          typeof optionsOrCallback === 'function' ? {} : optionsOrCallback;
        const callback =
          typeof optionsOrCallback === 'function'
            ? optionsOrCallback
            : maybeCallback!;

        const previous = queues.get(name) ?? Promise.resolve();
        let release!: () => void;
        const next = new Promise<void>((resolve) => {
          release = resolve;
        });
        queues.set(
          name,
          previous.then(() => next),
        );

        await new Promise<void>((resolve, reject) => {
          const signal = options.signal;
          if (signal?.aborted) {
            release();
            reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
            return;
          }

          const onAbort = () => {
            release();
            reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
          };

          signal?.addEventListener('abort', onAbort, { once: true });

          void previous.then(() => {
            signal?.removeEventListener('abort', onAbort);
            if (!signal?.aborted) {
              resolve();
            }
          });
        });

        try {
          return await callback();
        } finally {
          release();
        }
      },
    ),
  };
}

describe('session-coordinator', () => {
  afterEach(() => {
    MockBroadcastChannel.reset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('serializa operaciones concurrentes bajo el Web Lock compartido sin solapamiento', async () => {
    const lockManager = createQueuedLockManager();
    vi.stubGlobal('navigator', { locks: lockManager });

    const trace: string[] = [];

    await Promise.all([
      runWithSessionLock(async () => {
        trace.push('op1:start');
        await new Promise((resolve) => setTimeout(resolve, 25));
        trace.push('op1:end');
      }),
      runWithSessionLock(async () => {
        trace.push('op2:start');
        await new Promise((resolve) => setTimeout(resolve, 10));
        trace.push('op2:end');
      }),
    ]);

    expect(lockManager.request).toHaveBeenCalledTimes(2);
    expect(lockManager.request.mock.calls[0]?.[0]).toBe(SESSION_LOCK_NAME);
    expect(trace).toEqual(['op1:start', 'op1:end', 'op2:start', 'op2:end']);
  });

  it('permite llamadas secuenciales sin deadlock tras liberar el lock', async () => {
    const lockManager = createQueuedLockManager();
    vi.stubGlobal('navigator', { locks: lockManager });

    const first = await runWithSessionLock(async () => 'login-ok');
    const second = await runWithSessionLock(async () => 'select-ok');

    expect(first).toBe('login-ok');
    expect(second).toBe('select-ok');
  });

  it('aborta la espera del lock con SessionLockError(LOCK_TIMEOUT) sin ejecutar fn si supera timeoutMs', async () => {
    const lockManager = createQueuedLockManager();
    vi.stubGlobal('navigator', { locks: lockManager });

    let releaseFirst!: () => void;
    const blocking = runWithSessionLock(
      () =>
        new Promise<void>((resolve) => {
          releaseFirst = resolve;
        }),
    );

    const timedOutFn = vi.fn(async () => 'should-timeout');

    await expect(
      runWithSessionLock(timedOutFn, { timeoutMs: 25 }),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof SessionLockError && error.code === 'LOCK_TIMEOUT',
    );
    expect(timedOutFn).not.toHaveBeenCalled();

    releaseFirst();
    await blocking;
  });

  it('rechaza en modo fail-closed con SessionLockError(LOCK_UNAVAILABLE) y nunca ejecuta fn cuando navigator.locks no está disponible', async () => {
    vi.stubGlobal('navigator', {});

    const unexecutedFn = vi.fn(async () => 'must-not-run');

    await expect(runWithSessionLock(unexecutedFn)).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof SessionLockError && error.code === 'LOCK_UNAVAILABLE',
    );
    expect(unexecutedFn).not.toHaveBeenCalled();
  });

  it('filtra eventos propios por senderId y recibe eventos válidos de otras pestañas sin tokens ni secretos', () => {
    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);

    const received: AuthBroadcastEvent[] = [];
    const unsubscribe = subscribeAuthEvents((event) => {
      received.push(event);
    });

    // Evento propio: debe ser ignorado por el listener local
    publishAuthEvent({
      type: 'LOGOUT',
    });
    expect(received).toHaveLength(0);

    // Evento emitido por otra pestaña
    const foreignChannel = new MockBroadcastChannel(AUTH_BROADCAST_CHANNEL);
    const foreignPayload: AuthBroadcastEvent = {
      type: 'ORGANIZATION_CHANGED',
      senderId: `${getCoordinatorTabId()}-other`,
      userId: 'user-1',
      organizationId: 'org-2',
    };
    foreignChannel.postMessage(foreignPayload);
    foreignChannel.close();

    expect(received).toEqual([foreignPayload]);
    expect(JSON.stringify(received[0])).not.toContain('accessToken');
    expect(JSON.stringify(received[0])).not.toContain('nexo_rt');

    unsubscribe();
  });

  it('degrada a no-op cuando BroadcastChannel no existe', () => {
    vi.stubGlobal('BroadcastChannel', undefined);

    const unsubscribe = subscribeAuthEvents(() => {});
    expect(() => publishAuthEvent({ type: 'LOGOUT' })).not.toThrow();
    expect(() => unsubscribe()).not.toThrow();
  });
});
