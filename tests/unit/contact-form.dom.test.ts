import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import ContactForm from '../../src/components/ContactForm.astro';
import { COPY } from '../../src/lib/contact';
import { onPage } from '../../src/lib/lifecycle';
import {
  enhanceContactForm,
  loadTurnstile,
  initContactForms,
  TURNSTILE_SRC,
  type TurnstileApi,
  type TurnstileOptions,
} from '../../src/lib/contact-form';

let container: AstroContainer;
let formHtml: string;

beforeAll(async () => {
  container = await AstroContainer.create();
  // Markup only: the component's <script> is bundled by Astro, so tests call enhanceContactForm directly.
  formHtml = (
    await container.renderToString(ContactForm, {
      props: { endpoint: 'https://worker.example/send', siteKey: 'test-site-key', types: true },
    })
  ).replace(/<script[\s\S]*?<\/script>/g, '');
});

/** A stand-in for Cloudflare's widget: adds the hidden token input like the real one. */
function fakeTurnstile(token = 'fake-token') {
  const api = {
    options: undefined as TurnstileOptions | undefined,
    render: vi.fn((el: HTMLElement, options: TurnstileOptions) => {
      api.options = options;
      el.innerHTML = `<input type="hidden" name="cf-turnstile-response" value="${token}">`;
      return 'widget-1';
    }),
    reset: vi.fn(),
    remove: vi.fn(),
  };
  return api;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let form: HTMLFormElement;
let cleanup: () => void = () => {};
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const status = () => $('[data-status]');
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(
  fetch: typeof globalThis.fetch,
  options: { search?: string; turnstile?: TurnstileApi | null; timeoutMs?: number; beforeEnhance?: () => void } = {},
) {
  document.body.innerHTML = `<main>${formHtml}</main>`;
  form = $<HTMLFormElement>('form');
  options.beforeEnhance?.();
  const api = options.turnstile === undefined ? fakeTurnstile() : options.turnstile;
  cleanup = enhanceContactForm(form, {
    fetch,
    search: options.search ?? '',
    timeoutMs: options.timeoutMs,
    loadTurnstile: () => (api ? Promise.resolve(api) : Promise.reject(new Error('blocked'))),
  });
  return api;
}

function fill(values: { name?: string; email?: string; message?: string } = {}) {
  $<HTMLInputElement>('#contact-name').value = values.name ?? 'Alex Example';
  $<HTMLInputElement>('#contact-email').value = values.email ?? 'alex@example.com';
  const message = $<HTMLTextAreaElement>('#contact-message');
  message.value = values.message ?? 'Could I buy a print?';
  message.dispatchEvent(new Event('input'));
}

async function submit() {
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  await flush();
  await flush();
}

beforeEach(() => {
  cleanup();
  cleanup = () => {};
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('data-theme');
});

describe('ContactForm markup', () => {
  it('posts to the Worker without JavaScript, with labelled fields and a hidden honeypot', () => {
    document.body.innerHTML = `<main>${formHtml}</main>`;
    const f = $<HTMLFormElement>('form');
    expect(f.getAttribute('action')).toBe('https://worker.example/send');
    expect(f.getAttribute('method')).toBe('post');
    for (const id of ['contact-name', 'contact-email', 'contact-type', 'contact-message']) {
      expect(document.querySelector(`label[for="${id}"]`), id).not.toBeNull();
    }
    expect($('#contact-email').hasAttribute('required')).toBe(true);
    expect($('#contact-message').getAttribute('maxlength')).toBe('500');
    expect($('#contact-message').getAttribute('aria-describedby')).toBe('contact-message-help contact-message-error');
    const honeypot = $<HTMLInputElement>('input[name="website"]');
    expect(honeypot.getAttribute('tabindex')).toBe('-1');
    expect(honeypot.getAttribute('autocomplete')).toBe('off');
    expect(honeypot.closest('[aria-hidden="true"]')).not.toBeNull();
    expect([...$<HTMLSelectElement>('#contact-type').options].map((o) => o.value)).toEqual([
      'Commission',
      'Print sale',
      'Licence',
      'Press',
      'Other',
    ]);
    expect($<HTMLSelectElement>('#contact-type').value).toBe('Other');
    expect($('[data-turnstile-block]').hidden).toBe(true);
    expect($('[data-status]').getAttribute('role')).toBe('status');
  });

  it('puts each error between its label and its control, so the phone keyboard never covers it', () => {
    document.body.innerHTML = `<main>${formHtml}</main>`;
    for (const field of ['name', 'email', 'message']) {
      const control = $(`[name="${field}"]`);
      const error = $(`[data-error-for="${field}"]`);
      const label = $(`label[for="${control.id}"]`);
      expect(label.compareDocumentPosition(error) & Node.DOCUMENT_POSITION_FOLLOWING, field).toBeTruthy();
      expect(error.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING, field).toBeTruthy();
      expect(control.getAttribute('aria-describedby'), field).toContain(error.id);
    }
    expect($('#contact-name').getAttribute('autocapitalize')).toBe('words');
    expect($('#contact-name').getAttribute('enterkeyhint')).toBe('next');
    expect($('#contact-email').getAttribute('enterkeyhint')).toBe('next');
  });

  it('uses the Instagram account it is given, in the markup and in messages', async () => {
    const instagram = { url: 'https://www.instagram.com/example.user/', handle: '@example.user' };
    const html = (
      await container.renderToString(ContactForm, { props: { endpoint: 'https://worker.example/send', instagram } })
    ).replace(/<script[\s\S]*?<\/script>/g, '');
    document.body.innerHTML = `<main>${html}</main>`;
    form = $<HTMLFormElement>('form');
    expect(form.dataset.instagram).toBe(instagram.url);
    expect($('[data-nojs-note] a[href="https://www.instagram.com/example.user/"]').textContent).toBe('@example.user');
    cleanup = enhanceContactForm(form, {
      fetch: vi.fn().mockResolvedValue(json(500, { ok: false })),
      loadTurnstile: () => Promise.resolve(fakeTurnstile()),
    });
    await flush();
    fill();
    await submit();
    expect(status().textContent).toContain('DM me on Instagram @example.user');
    expect(status().querySelector('a[href="https://www.instagram.com/example.user/"]')).not.toBeNull();
  });

  it('marks invalid fields with the error colour and a thicker border', () => {
    document.body.innerHTML = `<main>${formHtml}</main>`;
    const classes = $('#contact-email').className;
    expect(classes).toContain('aria-[invalid=true]:border-2');
    expect(classes).toContain('aria-[invalid=true]:border-error');
    expect($('#contact-email-error').className).toContain('text-error');
  });

  it('leaves out the type select when contactTypes is off', async () => {
    const html = await container.renderToString(ContactForm, { props: { types: false } });
    expect(html).not.toContain('name="type"');
  });

  it('has no axe violations', async () => {
    setup(vi.fn());
    await flush();
    expect(await axe(document.body, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
  });
});

describe('enhanceContactForm', () => {
  it('preselects the type from ?type=', () => {
    setup(vi.fn(), { search: '?type=licence' });
    expect($<HTMLSelectElement>('#contact-type').value).toBe('Licence');
    setup(vi.fn(), { search: '?type=print' });
    expect($<HTMLSelectElement>('#contact-type').value).toBe('Print sale');
  });

  it('shows the Turnstile widget with the site key', async () => {
    const api = setup(vi.fn()) as ReturnType<typeof fakeTurnstile>;
    await flush();
    expect($('[data-turnstile-block]').hidden).toBe(false);
    expect(api.render).toHaveBeenCalledOnce();
    expect(api.options?.sitekey).toBe('test-site-key');
    expect($('[data-nojs-note]').hidden).toBe(true);
  });

  it('counts characters and announces only near the limit', () => {
    setup(vi.fn());
    const live = $('[data-counter-live]');
    fill({ message: 'hello' });
    expect($('[data-counter]').textContent).toBe('5 / 500');
    expect(live.textContent).toBe('');
    fill({ message: 'x'.repeat(460) });
    expect(live.textContent).toBe('40 characters left');
  });

  it('checks fields before sending and focuses the first error', async () => {
    const fetch = vi.fn();
    setup(fetch);
    await flush();
    fill({ email: 'not-an-email', message: '' });
    await submit();
    expect(fetch).not.toHaveBeenCalled();
    expect($('#contact-email-error').textContent).toBe('Enter a valid email address, like name@example.com.');
    expect($('#contact-email').getAttribute('aria-invalid')).toBe('true');
    expect($('#contact-message-error').textContent).toBe('Enter a message.');
    expect(document.activeElement).toBe($('#contact-email'));
    expect(status().textContent).toBe(COPY.fixFields);
  });

  it('sends the form with fetch and shows success', async () => {
    const fetch = vi.fn().mockResolvedValue(json(200, { ok: true, message: 'x' }));
    const api = setup(fetch, { search: '?type=print' }) as ReturnType<typeof fakeTurnstile>;
    await flush();
    fill();
    $<HTMLInputElement>('#contact-website').value = '';
    await submit();
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://worker.example/send');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Accept).toBe('application/json');
    const body = init.body as FormData;
    expect(body.get('email')).toBe('alex@example.com');
    expect(body.get('type')).toBe('Print sale');
    expect(body.get('website')).toBe('');
    expect(body.get('cf-turnstile-response')).toBe('fake-token');

    expect(status().textContent).toBe(COPY.success);
    // Announced by the live region, not by moving focus (that would announce it twice).
    expect(document.activeElement).not.toBe(status());
    expect(status().hasAttribute('tabindex')).toBe(false);
    expect($<HTMLInputElement>('#contact-email').value).toBe('');
    expect($<HTMLSelectElement>('#contact-type').value).toBe('Print sale');
    expect(api.reset).toHaveBeenCalledWith('widget-1');
  });

  it('maps the Worker’s field errors', async () => {
    setup(vi.fn().mockResolvedValue(json(400, { ok: false, error: 'validation', fields: { message: 'Too long.' } })));
    await flush();
    fill();
    await submit();
    expect($('#contact-message-error').textContent).toBe('Too long.');
    expect(document.activeElement).toBe($('#contact-message'));
  });

  it('shows the rate-limit message on 429', async () => {
    setup(vi.fn().mockResolvedValue(json(429, { ok: false, error: 'rate_limited' })));
    await flush();
    fill();
    await submit();
    expect(status().textContent).toBe('Too many messages. Please try again in a minute.');
    expect(document.activeElement).not.toBe(status());
  });

  it('shows the daily-limit message with an email link on 429 daily_limit', async () => {
    setup(
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ok: false, error: 'daily_limit' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '43200' },
        }),
      ),
    );
    await flush();
    fill();
    await submit();
    expect(status().textContent).toBe(COPY.dailyLimit);
    expect([...status().querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      'mailto:hello@paulkallarackel.com',
      'https://www.instagram.com/kalla.snaps/',
    ]);
  });

  it('resets the widget when Turnstile rejects the token', async () => {
    const api = setup(
      vi.fn().mockResolvedValue(json(403, { ok: false, error: 'turnstile', fields: { turnstile: 'x' } })),
    ) as ReturnType<typeof fakeTurnstile>;
    await flush();
    fill();
    await submit();
    expect(api.reset).toHaveBeenCalled();
    expect($('#contact-turnstile-error').textContent).toBe(COPY.turnstileFailed);
    expect(document.activeElement).toBe($('[data-turnstile-block]'));
  });

  it.each([
    ['a 500', () => Promise.resolve(json(500, { ok: false, error: 'misconfigured' }))],
    ['a 403 origin error', () => Promise.resolve(json(403, { ok: false, error: 'origin' }))],
    ['a 413', () => Promise.resolve(json(413, { ok: false, error: 'payload_too_large' }))],
    ['a 503 unavailable', () => Promise.resolve(json(503, { ok: false, error: 'unavailable' }))],
    ['a network TypeError', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('falls back to the email link on %s', async (_, impl) => {
    setup(vi.fn().mockImplementation(impl));
    await flush();
    fill();
    await submit();
    expect(status().textContent).toBe(COPY.failed);
    expect(status().querySelector('a')?.getAttribute('href')).toBe('mailto:hello@paulkallarackel.com');
    expect(status().querySelector('a[href="https://www.instagram.com/kalla.snaps/"]')?.textContent).toBe(
      '@kalla.snaps',
    );
    expect(status().dataset.kind).toBe('failed');
  });

  it('ignores a second submit while sending', async () => {
    let resolve: (r: Response) => void = () => {};
    const fetch = vi.fn().mockReturnValue(new Promise<Response>((r) => (resolve = r)));
    setup(fetch);
    await flush();
    fill();
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(fetch).toHaveBeenCalledOnce();
    expect($('button[type="submit"]').getAttribute('aria-disabled')).toBe('true');
    expect(status().textContent).toBe(COPY.sending);
    resolve(json(200, { ok: true }));
    await flush();
    await flush();
    expect($('button[type="submit"]').getAttribute('aria-disabled')).toBe('false');
  });

  it('gives up after the timeout and points to email', async () => {
    const fetch = vi.fn(
      (_: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) =>
          init.signal?.addEventListener('abort', () => reject(init.signal?.reason)),
        ),
    );
    setup(fetch as unknown as typeof globalThis.fetch, { timeoutMs: 20 });
    await flush();
    fill();
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(status().textContent).toBe(COPY.failed));
    expect(status().querySelector('a')?.getAttribute('href')).toBe('mailto:hello@paulkallarackel.com');
    expect($('button[type="submit"]').getAttribute('aria-disabled')).toBe('false');
  });

  it('closes the keyboard once the fields pass', async () => {
    setup(vi.fn().mockResolvedValue(json(200, { ok: true })));
    await flush();
    fill();
    $<HTMLTextAreaElement>('#contact-message').focus();
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(document.activeElement).toBe(document.body);
  });

  it('uses the compact widget, with its height reserved, when the box is narrower than 300px', async () => {
    const api = setup(vi.fn(), {
      beforeEnhance: () => Object.defineProperty($('[data-turnstile]'), 'clientWidth', { value: 280 }),
    }) as ReturnType<typeof fakeTurnstile>;
    // Reserved before the script has loaded, so the layout doesn't jump.
    expect($('[data-turnstile]').style.minHeight).toBe('140px');
    await flush();
    expect(api.options?.size).toBe('compact');
  });

  it('uses the normal widget when it fits', async () => {
    const api = setup(vi.fn(), {
      beforeEnhance: () => Object.defineProperty($('[data-turnstile]'), 'clientWidth', { value: 361 }),
    }) as ReturnType<typeof fakeTurnstile>;
    expect($('[data-turnstile]').style.minHeight).toBe('65px');
    await flush();
    expect(api.options?.size).toBe('normal');
  });

  it.each([
    ['dark', 'dark'],
    ['light', 'light'],
    [null, 'auto'],
  ])('matches the widget theme to data-theme=%s', async (theme, expected) => {
    if (theme) document.documentElement.setAttribute('data-theme', theme);
    const api = setup(vi.fn()) as ReturnType<typeof fakeTurnstile>;
    await flush();
    expect(api.options?.theme).toBe(expected);
  });

  it('keeps the email fallback on submit when Turnstile failed to load', async () => {
    const fetch = vi.fn();
    setup(fetch, { turnstile: null });
    await flush();
    fill();
    await submit();
    expect(fetch).not.toHaveBeenCalled();
    expect($('#contact-turnstile-error').textContent).toBe(COPY.turnstileUnavailable);
    expect($('#contact-turnstile-error').textContent).not.toContain('Complete the spam check');
    expect(status().textContent).toBe(COPY.turnstileUnavailable);
    expect(status().querySelector('a')?.getAttribute('href')).toBe('mailto:hello@paulkallarackel.com');
    expect(document.activeElement).toBe($('[data-turnstile-block]'));
  });

  it('keeps the email fallback when the widget reports an error', async () => {
    const api = setup(vi.fn()) as ReturnType<typeof fakeTurnstile>;
    await flush();
    api.options?.['error-callback']?.();
    $('input[name="cf-turnstile-response"]').remove();
    fill();
    await submit();
    expect(status().textContent).toBe(COPY.turnstileUnavailable);
  });

  it('removes the widget and its listeners on cleanup (before a page swap)', async () => {
    const fetch = vi.fn();
    const api = setup(fetch) as ReturnType<typeof fakeTurnstile>;
    await flush();
    cleanup();
    expect(api.remove).toHaveBeenCalledWith('widget-1');
    fill();
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(fetch).not.toHaveBeenCalled();
    expect(form.dataset.enhanced).toBeUndefined();
  });

  it('does not render the widget if the page went away while the script loaded', async () => {
    const api = fakeTurnstile();
    let resolve: (api: TurnstileApi) => void = () => {};
    document.body.innerHTML = `<main>${formHtml}</main>`;
    form = $<HTMLFormElement>('form');
    const dispose = enhanceContactForm(form, {
      fetch: vi.fn(),
      loadTurnstile: () => new Promise((r) => (resolve = r)),
    });
    dispose();
    resolve(api);
    await flush();
    expect(api.render).not.toHaveBeenCalled();
  });

  it('points to email when Turnstile fails to load', async () => {
    setup(vi.fn(), { turnstile: null });
    await flush();
    expect($('#contact-turnstile-error').textContent).toBe(COPY.turnstileUnavailable);
    expect($('#contact-turnstile-error a')?.getAttribute('href')).toBe('mailto:hello@paulkallarackel.com');
  });

  it('does nothing the second time', () => {
    const fetch = vi.fn();
    const api = setup(fetch) as ReturnType<typeof fakeTurnstile>;
    const load = vi.fn(() => Promise.resolve(api as TurnstileApi));
    enhanceContactForm(form, { fetch, loadTurnstile: load });
    expect(load).not.toHaveBeenCalled();
    expect(form.dataset.enhanced).toBe('true');
  });

  it('fails with a named error when the markup is missing a part', () => {
    document.body.innerHTML = '<form data-contact-form action="/x"></form>';
    expect(() => enhanceContactForm($<HTMLFormElement>('form'))).toThrow('Contact form: missing [data-status]');
  });
});

describe('loadTurnstile', () => {
  it('adds the script once and shares the promise', () => {
    const doc = document.implementation.createHTMLDocument('x');
    const first = loadTurnstile(doc);
    const second = loadTurnstile(doc);
    expect(second).toBe(first);
    const scripts = doc.head.querySelectorAll('script');
    expect(scripts).toHaveLength(1);
    expect(scripts[0].src).toBe(TURNSTILE_SRC);
    first.catch(() => {});
  });
});

describe('initContactForms under onPage', () => {
  it('sets up once on first load, tears down on astro:before-swap and again after the next page-load', async () => {
    document.body.innerHTML = `<main>${formHtml}</main>`;
    form = $<HTMLFormElement>('form');
    const api = fakeTurnstile();
    (window as unknown as { turnstile: TurnstileApi }).turnstile = api;
    const stop = onPage<HTMLFormElement>('form[data-contact-form]', (root) => initContactForms(root));
    expect(form.dataset.enhanced).toBe('true');
    // Astro's first page-load (on window load) must not set it up twice.
    document.dispatchEvent(new Event('astro:page-load'));
    await flush();
    expect(api.render).toHaveBeenCalledOnce();
    document.dispatchEvent(new Event('astro:before-swap'));
    expect(form.dataset.enhanced).toBeUndefined();
    expect(api.remove).toHaveBeenCalledWith('widget-1');
    document.dispatchEvent(new Event('astro:page-load'));
    expect(form.dataset.enhanced).toBe('true');
    stop();
    expect(form.dataset.enhanced).toBeUndefined();
    delete (window as unknown as { turnstile?: TurnstileApi }).turnstile;
  });

  it('finds forms under a document or container too', () => {
    document.body.innerHTML = `<main>${formHtml}</main>`;
    const dispose = initContactForms(document, { fetch: vi.fn(), loadTurnstile: () => new Promise(() => {}) });
    expect($<HTMLFormElement>('form').dataset.enhanced).toBe('true');
    dispose();
  });
});
