// Response builders. JSON for the enhanced form (fetch), a plain HTML page for the no-JS form post.
import type { FieldErrors } from './validate';

export type ErrorCode =
  | 'validation'
  | 'origin'
  | 'turnstile'
  | 'rate_limited'
  | 'daily_limit'
  | 'unavailable'
  | 'send_failed'
  | 'turnstile_unavailable'
  | 'misconfigured'
  | 'bad_request'
  | 'payload_too_large'
  | 'unsupported_media_type'
  | 'method_not_allowed'
  | 'not_found';

export type ContactResponse =
  { ok: true; message: string } | { ok: false; error: ErrorCode; message: string; fields?: FieldErrors };

export const SUCCESS_MESSAGE = 'Thanks, your message has been sent. I will reply by email.';

/** A browser form post without JavaScript asks for HTML. fetch() accepts anything by default. */
export function wantsHtml(request: Request): boolean {
  const accept = request.headers.get('Accept') ?? '';
  return accept.includes('text/html') && !accept.includes('application/json');
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );
}

export function renderHtml(body: ContactResponse, backUrl: string | null): string {
  const title = body.ok ? 'Message sent' : 'Message not sent';
  const items =
    !body.ok && body.fields
      ? `<ul>${Object.values(body.fields)
          .map((m) => `<li>${escapeHtml(m)}</li>`)
          .join('')}</ul>`
      : '';
  const back = backUrl ? `<p><a href="${escapeHtml(backUrl)}">Back to the contact page</a></p>` : '';
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>
<body>
<main>
<h1>${title}</h1>
<p role="${body.ok ? 'status' : 'alert'}">${escapeHtml(body.message)}</p>
${items}${back}
</main>
</body>
</html>
`;
}

export function respond(
  request: Request,
  status: number,
  body: ContactResponse,
  options: { headers?: Record<string, string>; backUrl?: string | null } = {},
): Response {
  const headers = new Headers(options.headers);
  headers.set('Cache-Control', 'no-store');
  if (wantsHtml(request)) {
    headers.set('Content-Type', 'text/html; charset=utf-8');
    return new Response(renderHtml(body, options.backUrl ?? null), { status, headers });
  }
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(body), { status, headers });
}
