import { describe, expect, it, vi } from 'vitest';
import { handleRequest, MAX_BODY_BYTES } from '../src/handler';
import worker from '../src/index';
import { fakeEmail, makeEnv, OWNER, post, PROD_ORIGIN, siteverify, validBody } from './helpers';

const ok = (hostname = 'portfolio.paulkallarackel.com') => ({ fetch: siteverify({ success: true, hostname }) });
const noLog = () => {};

async function json(res: Response) {
  return (await res.json()) as Record<string, unknown>;
}

describe('handleRequest: success', () => {
  it('verifies Turnstile, sends one email and returns 200 JSON with CORS', async () => {
    const { env, email } = makeEnv();
    const deps = ok();
    const res = await handleRequest(post(validBody), env, deps, noLog);
    expect(res.status).toBe(200);
    expect(await json(res)).toEqual({ ok: true, message: expect.stringContaining('sent') });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(PROD_ORIGIN);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(deps.fetch).toHaveBeenCalledOnce();
    expect(email.sent).toHaveLength(1);
    expect(email.sent[0]).toMatchObject({
      to: OWNER,
      from: { email: 'no-reply@paulkallarackel.com' },
      replyTo: { email: 'visitor@example.com', name: 'Ada Example' },
      subject: '[Commission] from Ada Example',
    });
  });

  it('accepts urlencoded and multipart form posts', async () => {
    const { env, email } = makeEnv();
    const urlencoded = post(new URLSearchParams(validBody).toString(), {
      contentType: 'application/x-www-form-urlencoded',
    });
    expect((await handleRequest(urlencoded, env, ok(), noLog)).status).toBe(200);

    const form = new FormData();
    for (const [k, v] of Object.entries(validBody)) form.append(k, v);
    const multipart = new Request('https://contact.paulkallarackel.com/send', {
      method: 'POST',
      headers: { Origin: PROD_ORIGIN, 'CF-Connecting-IP': '198.51.100.1' },
      body: form,
    });
    expect((await handleRequest(multipart, env, ok(), noLog)).status).toBe(200);
    expect(email.sent).toHaveLength(2);
  });

  it('returns an HTML confirmation page for a no-JS form post', async () => {
    const { env } = makeEnv();
    const req = post(new URLSearchParams(validBody).toString(), {
      contentType: 'application/x-www-form-urlencoded',
      accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
    });
    const res = await handleRequest(req, env, ok(), noLog);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toMatch(/text\/html/);
    const html = await res.text();
    expect(html).toContain('<h1>Message sent</h1>');
    expect(html).toContain(`href="${PROD_ORIGIN}/contact"`);
  });
});

describe('handleRequest: honeypot', () => {
  it('reports success but sends nothing and skips Turnstile', async () => {
    const { env, email } = makeEnv();
    const deps = ok();
    const log = vi.fn();
    const res = await handleRequest(post({ ...validBody, website: 'http://spam.example' }), env, deps, log);
    expect(res.status).toBe(200);
    expect((await json(res)).ok).toBe(true);
    expect(email.send).not.toHaveBeenCalled();
    expect(deps.fetch).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('honeypot');
  });
});

describe('handleRequest: validation (400)', () => {
  it('returns field errors and does not count against the rate limit', async () => {
    const { env, rate, email } = makeEnv();
    const res = await handleRequest(post({ ...validBody, email: 'nope', message: 'a'.repeat(501) }), env, ok(), noLog);
    expect(res.status).toBe(400);
    const body = await json(res);
    expect(body.error).toBe('validation');
    expect(Object.keys(body.fields as object).sort()).toEqual(['email', 'message']);
    expect(rate.limit).not.toHaveBeenCalled();
    expect(email.send).not.toHaveBeenCalled();
  });

  it('lists field errors on the HTML error page', async () => {
    const { env } = makeEnv();
    const res = await handleRequest(
      post(new URLSearchParams({ ...validBody, email: '' }).toString(), {
        contentType: 'application/x-www-form-urlencoded',
        accept: 'text/html',
      }),
      env,
      ok(),
      noLog,
    );
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain('Message not sent');
    expect(html).toContain('<li>Enter your email address.</li>');
  });

  it('rejects malformed JSON and non-object JSON with 400', async () => {
    const { env } = makeEnv();
    expect((await handleRequest(post('{not json'), env, ok(), noLog)).status).toBe(400);
    const arr = await handleRequest(post('[1,2]'), env, ok(), noLog);
    expect(arr.status).toBe(400);
    expect((await json(arr)).error).toBe('bad_request');
  });

  it('rejects unsupported content types with 415', async () => {
    const { env } = makeEnv();
    const res = await handleRequest(post('hello', { contentType: 'text/plain' }), env, ok(), noLog);
    expect(res.status).toBe(415);
  });

  it('stops reading a chunked body with no Content-Length once it passes the cap', async () => {
    const { env } = makeEnv();
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new Uint8Array(4096).fill(97));
        if (pulled > 1000) controller.close();
      },
    });
    const req = new Request('https://contact.paulkallarackel.com/send', {
      method: 'POST',
      headers: { Origin: PROD_ORIGIN, 'Content-Type': 'application/json' },
      body: stream,
      duplex: 'half',
    } as RequestInit);
    expect(req.headers.get('Content-Length')).toBeNull();
    expect((await handleRequest(req, env, ok(), noLog)).status).toBe(413);
    expect(pulled).toBeLessThan(10);
  });

  it('rejects a non-numeric Content-Length with 400', async () => {
    const { env } = makeEnv();
    const req = new Request('https://contact.paulkallarackel.com/send', {
      method: 'POST',
      headers: { Origin: PROD_ORIGIN, 'Content-Type': 'application/json', 'Content-Length': 'abc' },
      body: '{}',
    });
    expect((await handleRequest(req, env, ok(), noLog)).status).toBe(400);
  });

  it('reads an empty body as a validation error', async () => {
    const { env } = makeEnv();
    const req = new Request('https://contact.paulkallarackel.com/send', {
      method: 'POST',
      headers: { Origin: PROD_ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    expect((await handleRequest(req, env, ok(), noLog)).status).toBe(400);
  });

  it('rejects oversized bodies with 413, by header or by actual size', async () => {
    const { env } = makeEnv();
    const big = post({ ...validBody, message: 'a'.repeat(MAX_BODY_BYTES) });
    expect((await handleRequest(big, env, ok(), noLog)).status).toBe(413);
    const lying = new Request('https://contact.paulkallarackel.com/send', {
      method: 'POST',
      headers: { Origin: PROD_ORIGIN, 'Content-Type': 'application/json', 'Content-Length': '999999' },
      body: '{}',
    });
    expect((await handleRequest(lying, env, ok(), noLog)).status).toBe(413);
  });
});

describe('handleRequest: origin (403) and CORS', () => {
  it('rejects a POST from an origin not on the list, without CORS headers', async () => {
    const { env, email } = makeEnv();
    const res = await handleRequest(post(validBody, { origin: 'https://evil.example' }), env, ok(), noLog);
    expect(res.status).toBe(403);
    expect((await json(res)).error).toBe('origin');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(email.send).not.toHaveBeenCalled();
  });

  it('rejects a POST with no Origin header', async () => {
    const { env } = makeEnv();
    expect((await handleRequest(post(validBody, { origin: null }), env, ok(), noLog)).status).toBe(403);
  });

  it('accepts localhost only when ALLOWED_ORIGINS includes it (dev)', async () => {
    const local = post(validBody, { origin: 'http://localhost:4321' });
    expect((await handleRequest(local, makeEnv().env, ok(), noLog)).status).toBe(403);
    const dev = makeEnv({ ALLOWED_ORIGINS: 'http://localhost:4321' }).env;
    const res = await handleRequest(post(validBody, { origin: 'http://localhost:4321' }), dev, ok('localhost'), noLog);
    expect(res.status).toBe(200);
  });

  it('answers the preflight with 204 and CORS for an allowed origin', async () => {
    const { env } = makeEnv();
    const req = new Request('https://contact.paulkallarackel.com/send', {
      method: 'OPTIONS',
      headers: { Origin: 'https://dev.portfolio.paulkallarackel.com' },
    });
    const res = await handleRequest(req, env, ok(), noLog);
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://dev.portfolio.paulkallarackel.com');
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('Content-Type');
  });

  it('refuses the preflight for other origins', async () => {
    const { env } = makeEnv();
    const req = new Request('https://contact.paulkallarackel.com/send', {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example' },
    });
    expect((await handleRequest(req, env, ok(), noLog)).status).toBe(403);
  });
});

describe('handleRequest: rate limit (429)', () => {
  it('returns 429 with Retry-After on the fourth message from one IP', async () => {
    const { env, email } = makeEnv();
    for (let i = 0; i < 3; i++) {
      expect((await handleRequest(post(validBody), env, ok(), noLog)).status).toBe(200);
    }
    const res = await handleRequest(post(validBody), env, ok(), noLog);
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
    expect((await json(res)).error).toBe('rate_limited');
    expect(email.sent).toHaveLength(3);
    // Another visitor is unaffected.
    expect((await handleRequest(post(validBody, { ip: '198.51.100.2' }), env, ok(), noLog)).status).toBe(200);
  });

  it('keys the limit on the visitor IP', async () => {
    const { env, rate } = makeEnv();
    await handleRequest(post(validBody, { ip: '192.0.2.9' }), env, ok(), noLog);
    expect(rate.limit).toHaveBeenCalledWith({ key: 'ip:192.0.2.9' });
  });

  it('groups IPv6 visitors by /64', async () => {
    const { env } = makeEnv();
    for (let i = 1; i <= 3; i++) {
      expect((await handleRequest(post(validBody, { ip: `2001:db8:1:2::${i}` }), env, ok(), noLog)).status).toBe(200);
    }
    expect((await handleRequest(post(validBody, { ip: '2001:db8:1:2::99' }), env, ok(), noLog)).status).toBe(429);
  });
});

describe('handleRequest: Turnstile', () => {
  it('returns 403 with a turnstile field error when Siteverify rejects the token', async () => {
    const { env, email } = makeEnv();
    const log = vi.fn();
    const res = await handleRequest(
      post(validBody),
      env,
      { fetch: siteverify({ success: false, 'error-codes': ['invalid-input-response'] }) },
      log,
    );
    expect(res.status).toBe(403);
    const body = await json(res);
    expect(body.error).toBe('turnstile');
    expect(body.fields).toHaveProperty('turnstile');
    expect(email.send).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('turnstile_rejected', { codes: 'invalid-input-response' });
  });

  it('returns 502 when Siteverify is unreachable', async () => {
    const { env } = makeEnv();
    const res = await handleRequest(post(validBody), env, { fetch: siteverify({}, 503) }, noLog);
    expect(res.status).toBe(502);
    expect((await json(res)).error).toBe('turnstile_unavailable');
  });

  it('sends no remoteip when the IP header is missing', async () => {
    const { env } = makeEnv();
    const deps = ok();
    const req = new Request('https://contact.paulkallarackel.com/send', {
      method: 'POST',
      headers: { Origin: PROD_ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    });
    expect((await handleRequest(req, env, deps, noLog)).status).toBe(200);
    const init = (deps.fetch.mock.calls[0] as [string, RequestInit])[1];
    expect((init.body as FormData).has('remoteip')).toBe(false);
  });
});

describe('handleRequest: Turnstile hostname', () => {
  it('rejects a token minted on another hostname', async () => {
    const { env, email } = makeEnv();
    const res = await handleRequest(post(validBody), env, ok('evil.example'), noLog);
    expect(res.status).toBe(403);
    expect(email.send).not.toHaveBeenCalled();
  });

  it('uses TURNSTILE_HOSTNAMES when set', async () => {
    const { env } = makeEnv({ TURNSTILE_HOSTNAMES: ' example.com , localhost ' });
    expect((await handleRequest(post(validBody), env, ok('example.com'), noLog)).status).toBe(200);
    expect((await handleRequest(post(validBody, { ip: '192.0.2.50' }), env, ok(), noLog)).status).toBe(403);
  });
});

describe('handleRequest: send failure (502)', () => {
  it('returns 502 and logs only the error code, never the content', async () => {
    const failing = fakeEmail(async () => {
      throw Object.assign(new Error('owner@example.com is not verified'), { code: 'E_RECIPIENT_NOT_ALLOWED' });
    });
    const { env } = makeEnv({ EMAIL: failing as unknown as SendEmail });
    const log = vi.fn();
    const res = await handleRequest(post(validBody), env, ok(), log);
    expect(res.status).toBe(502);
    expect((await json(res)).error).toBe('send_failed');
    expect(log).toHaveBeenCalledWith('send_failed', { code: 'E_RECIPIENT_NOT_ALLOWED' });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/example\.com|Ada|shoot/);
  });

  it('logs "unknown" for errors without a code', async () => {
    const failing = fakeEmail(async () => {
      throw new Error('boom');
    });
    const log = vi.fn();
    const res = await handleRequest(
      post(validBody),
      makeEnv({ EMAIL: failing as unknown as SendEmail }).env,
      ok(),
      log,
    );
    expect(res.status).toBe(502);
    expect(log).toHaveBeenCalledWith('send_failed', { code: 'unknown' });
  });
});

describe('handleRequest: routing and configuration', () => {
  it('returns 404 for other paths', async () => {
    const { env } = makeEnv();
    expect((await handleRequest(post(validBody, { path: '/' }), env, ok(), noLog)).status).toBe(404);
  });

  it('returns 405 with Allow for other methods', async () => {
    const { env } = makeEnv();
    const res = await handleRequest(new Request('https://contact.paulkallarackel.com/send'), env, ok(), noLog);
    expect(res.status).toBe(405);
    expect(res.headers.get('Allow')).toBe('POST, OPTIONS');
  });

  it('returns 500 when a secret is missing, before sending anything', async () => {
    const { env, email } = makeEnv({ CONTACT_TO_EMAIL: '' });
    const log = vi.fn();
    const res = await handleRequest(post(validBody), env, ok(), log);
    expect(res.status).toBe(500);
    expect((await json(res)).error).toBe('misconfigured');
    expect(email.send).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('misconfigured');
  });

  it('logs JSON with the default logger', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await handleRequest(post(validBody), makeEnv({ TURNSTILE_SECRET: '' }).env, ok());
    expect(warn).toHaveBeenCalledWith('{"event":"misconfigured"}');
    warn.mockRestore();
  });
});

describe('worker entry point', () => {
  it('wires the handler to the global fetch', async () => {
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ success: true, hostname: 'portfolio.paulkallarackel.com' })));
    const { env, email } = makeEnv();
    const res = await worker.fetch(post(validBody) as Parameters<typeof worker.fetch>[0], env);
    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledOnce();
    expect(email.sent).toHaveLength(1);
    spy.mockRestore();
  });
});
