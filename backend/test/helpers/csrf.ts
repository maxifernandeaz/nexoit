export const CSRF_ORIGIN = 'http://localhost:5173';

export const CSRF_HEADERS: Record<string, string> = {
  Origin: CSRF_ORIGIN,
  'X-CSRF-Protection': '1',
};
