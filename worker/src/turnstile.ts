// Turnstile Siteverify client. `fetch` is injected so tests never call Cloudflare.

export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export type TurnstileResult =
  { status: 'ok' } | { status: 'rejected'; errorCodes: string[] } | { status: 'unavailable' };

interface SiteverifyResponse {
  success?: boolean;
  'error-codes'?: string[];
  hostname?: string;
}

export async function verifyTurnstile(options: {
  token: string;
  secret: string;
  remoteIp?: string;
  /** Hostnames the widget may run on. A token minted anywhere else is rejected. */
  allowedHostnames: readonly string[];
  fetch: typeof fetch;
}): Promise<TurnstileResult> {
  const body = new FormData();
  body.append('secret', options.secret);
  body.append('response', options.token);
  if (options.remoteIp) body.append('remoteip', options.remoteIp);

  let data: SiteverifyResponse;
  try {
    const res = await options.fetch(SITEVERIFY_URL, { method: 'POST', body });
    if (!res.ok) return { status: 'unavailable' };
    data = (await res.json()) as SiteverifyResponse;
  } catch {
    return { status: 'unavailable' };
  }
  if (data.success === true) {
    if (data.hostname === undefined || !options.allowedHostnames.includes(data.hostname)) {
      return { status: 'rejected', errorCodes: ['hostname-mismatch'] };
    }
    return { status: 'ok' };
  }
  return { status: 'rejected', errorCodes: data['error-codes'] ?? [] };
}
