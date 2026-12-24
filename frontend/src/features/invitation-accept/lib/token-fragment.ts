export function extractTokenFromHash(hash: string): string | null {
  if (!hash || hash === '#') {
    return null;
  }

  const rawFragment = hash.startsWith('#') ? hash.slice(1) : hash;
  const params = new URLSearchParams(rawFragment);

  if (!params.has('token')) {
    return null;
  }

  return params.get('token') ?? '';
}
