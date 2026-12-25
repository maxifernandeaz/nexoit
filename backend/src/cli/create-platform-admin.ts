import { NestFactory } from '@nestjs/core';
import {
  ACTIVE_PLATFORM_ADMIN_EXISTS_MESSAGE,
  EMAIL_ALREADY_REGISTERED_MESSAGE,
  PlatformBootstrapService,
} from '../modules/platform/platform-bootstrap.service.js';
import { PlatformCliModule } from './platform-cli.module.js';
import {
  isInteractiveTerminal,
  promptHidden,
  promptVisible,
} from './prompt.js';

const NOT_INTERACTIVE_MESSAGE =
  'Este comando requiere una terminal interactiva.';
const PASSWORD_MISMATCH_MESSAGE = 'Las contraseñas no coinciden.';
const SUCCESS_MESSAGE = 'Administrador de plataforma creado.';

class CliAbortError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliAbortError';
  }
}

async function main(): Promise<void> {
  if (!isInteractiveTerminal()) {
    console.error(NOT_INTERACTIVE_MESSAGE);
    process.exit(1);
  }

  let app: Awaited<
    ReturnType<typeof NestFactory.createApplicationContext>
  > | null = null;
  const restoreTty = installTtyRestore();

  try {
    app = await NestFactory.createApplicationContext(PlatformCliModule, {
      logger: false,
    });
    app.enableShutdownHooks();
    const service = app.get(PlatformBootstrapService);

    if (await service.hasActivePlatformAdmin()) {
      console.error(ACTIVE_PLATFORM_ADMIN_EXISTS_MESSAGE);
      process.exitCode = 1;
      return;
    }

    const email = await askEmail(service);
    const fullName = await askFullName(service);
    const password = await askPassword(service, email, fullName);

    await service.createFirstPlatformAdmin({ email, fullName, password });
    console.log(SUCCESS_MESSAGE);
    process.exitCode = 0;
  } catch (error: unknown) {
    if (error instanceof CliAbortError) {
      console.error(error.message);
      process.exitCode = 1;
      return;
    }
    const knownLines = getKnownCliErrorLines(error);
    if (knownLines) {
      printErrorLines(knownLines);
      process.exitCode = 1;
      return;
    }
    console.error(
      'No se pudo crear el administrador de plataforma. Revisá la configuración y la conexión a la base de datos.',
    );
    process.exitCode = 1;
  } finally {
    restoreTty();
    if (app) {
      await app.close();
    }
  }
}

async function askEmail(service: PlatformBootstrapService): Promise<string> {
  while (true) {
    const raw = await promptVisible('Correo electrónico: ');
    let email: string;
    try {
      email = service.validateEmail(raw);
    } catch (error: unknown) {
      const lines = getKnownCliErrorLines(error);
      if (lines) {
        printErrorLines(lines);
        continue;
      }
      throw error;
    }

    if (await service.isEmailRegistered(email)) {
      throw new CliAbortError(EMAIL_ALREADY_REGISTERED_MESSAGE);
    }
    return email;
  }
}

async function askFullName(service: PlatformBootstrapService): Promise<string> {
  while (true) {
    const raw = await promptVisible('Nombre completo: ');
    try {
      return service.validateFullName(raw);
    } catch (error: unknown) {
      const lines = getKnownCliErrorLines(error);
      if (lines) {
        printErrorLines(lines);
        continue;
      }
      throw error;
    }
  }
}

async function askPassword(
  service: PlatformBootstrapService,
  email: string,
  fullName: string,
): Promise<string> {
  while (true) {
    const password = await promptHidden('Contraseña: ');
    try {
      service.validatePassword(password, { email, fullName });
    } catch (error: unknown) {
      const lines = getKnownCliErrorLines(error);
      if (lines) {
        printErrorLines(lines);
        continue;
      }
      throw error;
    }

    const confirmation = await promptHidden('Confirmar contraseña: ');
    if (password !== confirmation) {
      console.error(PASSWORD_MISMATCH_MESSAGE);
      continue;
    }
    return password;
  }
}

function printErrorLines(lines: string[]): void {
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length > 0) {
      console.error(trimmed);
    }
  }
}

function getKnownCliErrorLines(error: unknown): string[] | null {
  if (!error || typeof error !== 'object') {
    return null;
  }
  const maybeGetStatus = (error as { getStatus?: unknown }).getStatus;
  if (typeof maybeGetStatus !== 'function') {
    return null;
  }
  const status = (maybeGetStatus as () => unknown).call(error);
  if (status !== 400 && status !== 409) {
    return null;
  }

  const maybeGetResponse = (error as { getResponse?: unknown }).getResponse;
  if (typeof maybeGetResponse === 'function') {
    const response = (maybeGetResponse as () => unknown).call(error);
    if (typeof response === 'string' && response.trim().length > 0) {
      return [response];
    }
    if (response && typeof response === 'object' && 'message' in response) {
      const message = (response as { message?: unknown }).message;
      if (Array.isArray(message)) {
        const lines = message.filter(
          (item): item is string => typeof item === 'string',
        );
        if (lines.length > 0) {
          return lines;
        }
      }
      if (typeof message === 'string' && message.trim().length > 0) {
        return [message];
      }
    }
  }

  const message = (error as { message?: unknown }).message;
  if (typeof message === 'string' && message.trim().length > 0) {
    return [message];
  }
  return null;
}

function installTtyRestore(): () => void {
  const stdin = process.stdin as NodeJS.ReadStream & {
    isTTY?: boolean;
    isRaw?: boolean;
    setRawMode?: (mode: boolean) => void;
  };
  const initialRaw = Boolean(stdin.isRaw);

  const restore = (): void => {
    if (stdin.isTTY && typeof stdin.setRawMode === 'function' && stdin.isRaw) {
      try {
        stdin.setRawMode(initialRaw);
      } catch {
        // ignore restore errors on exit
      }
    }
  };

  process.once('exit', restore);
  process.once('SIGINT', () => {
    restore();
    process.exit(130);
  });
  process.once('SIGTERM', () => {
    restore();
    process.exit(143);
  });

  return restore;
}

void main();
