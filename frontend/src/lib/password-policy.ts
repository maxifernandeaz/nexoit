export const FULL_NAME_MIN = 2;
export const FULL_NAME_MAX = 120;
export const CONTROL_CHARS_RE = /^[^\p{Cc}]+$/u;

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_BYTES = 72;
export const PASSWORD_MIN_CLASSES = 3;

const NAME_TOKEN_SPLIT_RE = /[\s,.-]+/;

export function codePointLength(value: string): number {
  return Array.from(value).length;
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export function countPasswordClasses(value: string): number {
  let count = 0;
  if (/\p{Lu}/u.test(value)) count += 1;
  if (/\p{Ll}/u.test(value)) count += 1;
  if (/\p{Nd}/u.test(value)) count += 1;
  if (/[^\p{L}\p{N}]/u.test(value)) count += 1;
  return count;
}

function normalizeForContains(value: string): string {
  return value.toLowerCase();
}

export function containsInsensitive(haystack: string, needle: string): boolean {
  if (needle.length === 0) return false;
  return normalizeForContains(haystack).includes(normalizeForContains(needle));
}

export function getNameTokens(fullName: string): string[] {
  return fullName
    .trim()
    .split(NAME_TOKEN_SPLIT_RE)
    .map((token) => token.trim())
    .filter((token) => token.length >= 3);
}

export function hasMinPasswordLength(password: string): boolean {
  return codePointLength(password) >= PASSWORD_MIN_LENGTH;
}

export function isWithinPasswordMaxBytes(password: string): boolean {
  return utf8ByteLength(password) <= PASSWORD_MAX_BYTES;
}

export function hasMinPasswordClasses(password: string): boolean {
  return countPasswordClasses(password) >= PASSWORD_MIN_CLASSES;
}

export function passwordContainsEmail(
  password: string,
  rawEmail: string,
): boolean {
  const email = rawEmail.trim();
  const localPart = email.split('@')[0] ?? '';

  const containsEmail =
    email.length > 0 && containsInsensitive(password, email);
  const containsLocalPart =
    localPart.length >= 3 && containsInsensitive(password, localPart);

  return containsEmail || containsLocalPart;
}

export function passwordContainsName(
  password: string,
  fullName: string,
): boolean {
  return getNameTokens(fullName).some((token) =>
    containsInsensitive(password, token),
  );
}
