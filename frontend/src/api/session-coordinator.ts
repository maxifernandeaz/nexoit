export const AUTH_BROADCAST_CHANNEL = 'nexoit:auth:channel';
export const SESSION_LOCK_NAME = 'nexoit:auth:session-lock';
export const DEFAULT_SESSION_LOCK_TIMEOUT_MS = 10_000;

export type SessionLockErrorCode = 'LOCK_UNAVAILABLE' | 'LOCK_TIMEOUT';

const SESSION_LOCK_ERROR_MESSAGES: Record<SessionLockErrorCode, string> = {
  LOCK_UNAVAILABLE:
    'No es posible coordinar la sesión de forma segura porque Web Locks API no está disponible en este navegador.',
  LOCK_TIMEOUT:
    'Tiempo de espera agotado al coordinar la sesión. Intentá nuevamente.',
};

export class SessionLockError extends Error {
  readonly code: SessionLockErrorCode;

  constructor(code: SessionLockErrorCode, message?: string) {
    super(message ?? SESSION_LOCK_ERROR_MESSAGES[code]);
    this.name = 'SessionLockError';
    this.code = code;
  }
}

export type AuthBroadcastEvent =
  | {
      type: 'SESSION_ESTABLISHED';
      senderId: string;
      userId: string;
      activeOrganizationId: string | null;
      requiresOrganizationSelection: boolean;
    }
  | {
      type: 'ORGANIZATION_CHANGED';
      senderId: string;
      userId: string;
      organizationId: string;
    }
  | {
      type: 'LOGOUT';
      senderId: string;
    }
  | {
      type: 'SESSION_INVALIDATED';
      senderId: string;
    };

export type AuthBroadcastEventInput =
  | {
      type: 'SESSION_ESTABLISHED';
      userId: string;
      activeOrganizationId: string | null;
      requiresOrganizationSelection: boolean;
    }
  | {
      type: 'ORGANIZATION_CHANGED';
      userId: string;
      organizationId: string;
    }
  | {
      type: 'LOGOUT';
    }
  | {
      type: 'SESSION_INVALIDATED';
    };

export interface SessionLockOptions {
  timeoutMs?: number;
}

function createTabId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }

  return `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const coordinatorTabId = createTabId();

export function getCoordinatorTabId(): string {
  return coordinatorTabId;
}

export async function runWithSessionLock<T>(
  fn: () => Promise<T>,
  options: SessionLockOptions = {},
): Promise<T> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.locks ||
    typeof navigator.locks.request !== 'function'
  ) {
    throw new SessionLockError('LOCK_UNAVAILABLE');
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_SESSION_LOCK_TIMEOUT_MS;
  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let lockAcquired = false;

  if (controller !== null && timeoutMs > 0) {
    timerId = setTimeout(() => {
      controller.abort(new SessionLockError('LOCK_TIMEOUT'));
    }, timeoutMs);
  }

  try {
    const lockOptions: LockOptions =
      controller !== null ? { signal: controller.signal } : {};

    return await navigator.locks.request(
      SESSION_LOCK_NAME,
      lockOptions,
      async () => {
        lockAcquired = true;
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        return await fn();
      },
    );
  } catch (error: unknown) {
    if (!lockAcquired) {
      if (error instanceof SessionLockError) {
        throw error;
      }
      if (controller?.signal.aborted) {
        throw new SessionLockError('LOCK_TIMEOUT');
      }
    }
    throw error;
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
}

function isAuthBroadcastEvent(value: unknown): value is AuthBroadcastEvent {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.senderId !== 'string' ||
    typeof candidate.type !== 'string'
  ) {
    return false;
  }

  switch (candidate.type) {
    case 'SESSION_ESTABLISHED':
      return (
        typeof candidate.userId === 'string' &&
        (candidate.activeOrganizationId === null ||
          typeof candidate.activeOrganizationId === 'string') &&
        typeof candidate.requiresOrganizationSelection === 'boolean'
      );
    case 'ORGANIZATION_CHANGED':
      return (
        typeof candidate.userId === 'string' &&
        typeof candidate.organizationId === 'string'
      );
    case 'LOGOUT':
    case 'SESSION_INVALIDATED':
      return true;
    default:
      return false;
  }
}

export function publishAuthEvent(event: AuthBroadcastEventInput): void {
  if (typeof BroadcastChannel === 'undefined') {
    return;
  }

  const payload: AuthBroadcastEvent = {
    ...event,
    senderId: coordinatorTabId,
  };

  const channel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
  try {
    channel.postMessage(payload);
  } finally {
    channel.close();
  }
}

export function subscribeAuthEvents(
  listener: (event: AuthBroadcastEvent) => void,
): () => void {
  if (typeof BroadcastChannel === 'undefined') {
    return () => {};
  }

  const channel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
  const handleMessage = (messageEvent: MessageEvent<unknown>) => {
    if (!isAuthBroadcastEvent(messageEvent.data)) {
      return;
    }
    if (messageEvent.data.senderId === coordinatorTabId) {
      return;
    }
    listener(messageEvent.data);
  };

  channel.addEventListener('message', handleMessage);

  return () => {
    channel.removeEventListener('message', handleMessage);
    channel.close();
  };
}
