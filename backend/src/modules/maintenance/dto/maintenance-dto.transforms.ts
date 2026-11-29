/**
 * Recorta espacios laterales cuando el valor recibido es una cadena de texto.
 */
export function trimIfString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/**
 * Recorta espacios laterales cuando es una cadena y normaliza cadenas vacías a `null`.
 */
export function trimToNullOrValue(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * Recorta espacios laterales en búsquedas y convierte cadenas vacías en `undefined`.
 */
export function trimSearchToUndefined(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

/**
 * Transformación booleana estricta para query params sin conversión implícita.
 */
export function parseStrictBoolean(value: unknown): unknown {
  if (value === 'true' || value === true) {
    return true;
  }
  if (value === 'false' || value === false) {
    return false;
  }
  if (value === undefined) {
    return undefined;
  }
  return value;
}
