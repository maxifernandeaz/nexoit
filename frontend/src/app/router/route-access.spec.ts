import { describe, expect, it } from 'vitest';
import { getResourceForPath } from './route-access';
import { ROUTE_PATHS } from './route-paths';

describe('getResourceForPath', () => {
  it('resuelve el recurso invitations para /invitations y subrutas propias', () => {
    expect(getResourceForPath(ROUTE_PATHS.INVITATIONS)).toBe('invitations');
    expect(getResourceForPath(`${ROUTE_PATHS.INVITATIONS}/123`)).toBe(
      'invitations',
    );
  });

  it.each([
    ROUTE_PATHS.INVITATIONS_ACCEPT,
    `${ROUTE_PATHS.INVITATIONS_ACCEPT}/`,
  ])('devuelve null para la ruta pública %s', (pathname) => {
    expect(getResourceForPath(pathname)).toBeNull();
  });
});
