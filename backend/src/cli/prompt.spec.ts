import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import {
  createMaskedOutput,
  isInteractiveTerminal,
  promptHidden,
  promptVisible,
} from './prompt.js';

function createOutput(isTTY = true) {
  let written = '';
  const output = new PassThrough() as PassThrough & { isTTY: boolean };
  output.isTTY = isTTY;
  const originalWrite = output.write.bind(output);
  output.write = ((
    chunk: Buffer | string,
    encoding?: BufferEncoding | ((error?: Error | null) => void),
    cb?: (error?: Error | null) => void,
  ) => {
    written += typeof chunk === 'string' ? chunk : chunk.toString();
    if (typeof encoding === 'function') {
      return originalWrite(chunk, encoding);
    }
    if (typeof cb === 'function') {
      return originalWrite(chunk, encoding as BufferEncoding, cb);
    }
    return originalWrite(chunk, encoding as BufferEncoding, () => undefined);
  }) as typeof output.write;
  return {
    output,
    read: () => written,
  };
}

function createInput(isTTY = true) {
  const input = new PassThrough() as PassThrough & {
    isTTY: boolean;
    isRaw: boolean;
    setRawMode: (mode: boolean) => void;
  };
  input.isTTY = isTTY;
  input.isRaw = false;
  input.setRawMode = vi.fn((mode: boolean) => {
    input.isRaw = mode;
  });
  return input;
}

describe('prompt (unit)', () => {
  it('detecta terminal interactiva solo cuando input y output son TTY', () => {
    expect(
      isInteractiveTerminal({
        input: createInput(true),
        output: createOutput(true).output,
      }),
    ).toBe(true);
    expect(
      isInteractiveTerminal({
        input: createInput(false),
        output: createOutput(true).output,
      }),
    ).toBe(false);
    expect(
      isInteractiveTerminal({
        input: createInput(true),
        output: createOutput(false).output,
      }),
    ).toBe(false);
  });

  it('createMaskedOutput oculta la escritura cuando está silenciado', () => {
    const base = createOutput(true);
    const masked = createMaskedOutput(base.output);
    masked.write('visible');
    masked.mute = true;
    masked.write('secreto');
    masked.mute = false;
    masked.write('final');
    expect(base.read()).toBe('visiblefinal');
  });

  it('promptVisible lee una línea visible', async () => {
    const input = createInput(true);
    const output = createOutput(true);
    const answerPromise = promptVisible('Email: ', {
      input,
      output: output.output,
    });
    input.write('admin@nexoit.test\n');

    await expect(answerPromise).resolves.toBe('admin@nexoit.test');
  });

  it('promptHidden no muestra el valor ingresado y restaura raw mode', async () => {
    const input = createInput(true);
    const output = createOutput(true);
    const answerPromise = promptHidden('Contraseña: ', {
      input,
      output: output.output,
    });
    input.write('ClaveSegura!2026\n');

    await expect(answerPromise).resolves.toBe('ClaveSegura!2026');
    expect(output.read()).toContain('Contraseña: ');
    expect(output.read()).not.toContain('ClaveSegura!2026');
    expect(input.setRawMode).toHaveBeenCalledWith(true);
    expect(input.setRawMode).toHaveBeenLastCalledWith(false);
    expect(input.isRaw).toBe(false);
  });
});
