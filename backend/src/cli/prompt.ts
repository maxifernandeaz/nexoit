import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

type PromptIo = {
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream & { isTTY?: boolean };
};

type MaskedOutput = NodeJS.WritableStream & {
  isTTY?: boolean;
  mute: boolean;
};

export function isInteractiveTerminal(io: PromptIo = {}): boolean {
  const input = io.input ?? process.stdin;
  const output = io.output ?? process.stdout;
  return Boolean(
    (input as NodeJS.ReadableStream & { isTTY?: boolean }).isTTY &&
      (output as NodeJS.WritableStream & { isTTY?: boolean }).isTTY,
  );
}


export function createMaskedOutput(
  output: NodeJS.WritableStream = process.stdout,
): MaskedOutput {
  const base = output as NodeJS.WritableStream & { isTTY?: boolean };
  const masked = new Writable({
    write(
      _chunk: Buffer | string,
      _encoding: BufferEncoding,
      callback: (error?: Error | null) => void,
    ): void {
      callback();
    },
  }) as unknown as MaskedOutput;

  masked.isTTY = base.isTTY;
  masked.mute = false;

  masked.write = ((
    chunk: Buffer | string,
    encodingOrCallback?: BufferEncoding | ((error?: Error | null) => void),
    callback?: (error?: Error | null) => void,
  ): boolean => {
    if (masked.mute) {
      if (typeof encodingOrCallback === 'function') {
        encodingOrCallback();
      } else {
        callback?.();
      }
      return true;
    }

    const writable = base as NodeJS.WriteStream;

    if (typeof encodingOrCallback === 'function') {
      return writable.write(chunk, encodingOrCallback);
    }

    if (encodingOrCallback === undefined) {
      return writable.write(chunk);
    }

    if (callback === undefined) {
      return writable.write(chunk, encodingOrCallback);
    }

    return writable.write(chunk, encodingOrCallback, callback);
  }) as typeof masked.write;

  return masked;
}


export async function promptVisible(
  question: string,
  io: PromptIo = {},
): Promise<string> {
  const input = io.input ?? process.stdin;
  const output = (io.output ?? process.stdout) as NodeJS.WritableStream;
  const rl = createInterface({ input, output, terminal: true });
  try {
    output.write(question);
    return await rl.question('');
  } finally {
    rl.close();
  }
}

export async function promptHidden(
  question: string,
  io: PromptIo = {},
): Promise<string> {
  const input = io.input ?? process.stdin;
  const baseOutput = (io.output ?? process.stdout) as NodeJS.WritableStream;
  const output = createMaskedOutput(baseOutput);
  const rl = createInterface({ input, output, terminal: true });
  const wasRaw = setRawMode(input, true);

  let settled = false;
  const restore = (): void => {
    if (settled) {
      return;
    }
    settled = true;
    output.mute = false;
    setRawMode(input, wasRaw);
  };

  const onSigint = (): void => {
    restore();
    rl.close();
    baseOutput.write('\n');
    process.kill(process.pid, 'SIGINT');
  };

  process.once('SIGINT', onSigint);

  try {
    baseOutput.write(question);
    output.mute = true;
    const answer = await rl.question('');
    restore();
    baseOutput.write('\n');
    return answer;
  } catch (error: unknown) {
    restore();
    baseOutput.write('\n');
    throw error;
  } finally {
    process.removeListener('SIGINT', onSigint);
    if (!settled) {
      restore();
    }
    rl.close();
  }
}

function setRawMode(input: NodeJS.ReadableStream, raw: boolean): boolean {
  const stream = input as NodeJS.ReadableStream & {
    isTTY?: boolean;
    isRaw?: boolean;
    setRawMode?: (mode: boolean) => void;
  };
  if (!stream.isTTY || typeof stream.setRawMode !== 'function') {
    return false;
  }
  const previous = Boolean(stream.isRaw);
  if (previous === raw) {
    return previous;
  }
  stream.setRawMode(raw);
  return previous;
}

export type { PromptIo };
