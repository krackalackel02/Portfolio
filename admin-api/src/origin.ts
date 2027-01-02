// Origin allow-list and CORS headers. Pure functions over strings.

/** Parses a comma-separated list, trimming spaces and trailing slashes. */
export function parseList(value: string | undefined, trimSlash = false): string[] {
  return (value ?? '')
    .split(',')
    .map((v) => (trimSlash ? v.trim().replace(/\/+$/, '') : v.trim()))
    .filter((v) => v !== '');
}

export const parseAllowedOrigins = (value: string | undefined): string[] => parseList(value, true);

export function isAllowedOrigin(origin: string | null, allowed: readonly string[]): origin is string {
  return origin !== null && allowed.includes(origin);
}

/** Methods the API answers. Later PRs add POST/PUT/DELETE here when they add routes. */
export const ALLOWED_METHODS = 'GET, OPTIONS';

/** CORS headers for an allowed origin. Never `*`, and never for an origin off the list. */
export function corsHeaders(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': ALLOWED_METHODS,
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
