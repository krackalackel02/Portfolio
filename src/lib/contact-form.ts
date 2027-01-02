/**
 * Progressive enhancement for the contact form (ContactForm.astro). Without JavaScript the form posts
 * straight to the Worker, which answers with a small HTML page. With it, this module preselects the
 * enquiry type from `?type=`, runs the character counter, loads Turnstile (only here, only with JS),
 * checks the fields, sends with fetch and shows the result inline. The rules live in ./contact.ts.
 *
 * Lifecycle: ContactForm.astro runs `initContactForms` through `onPage()` (src/lib/lifecycle.ts), so it
 * sets up once per page under the ClientRouter and tears down (removing the Turnstile widget) on swap.
 */
import {
  DEFAULT_INSTAGRAM,
  instagramFromUrl,
  linkParts,
  makeCopy,
  NETWORK_ERROR,
  TURNSTILE_SIZES,
  counter,
  counterAnnouncement,
  firstErrorField,
  resultFromResponse,
  turnstileSize,
  turnstileTheme,
  typeFromQuery,
  validateContact,
  type FieldErrors,
  type Instagram,
  type FieldName,
  type SubmitResult,
  type TurnstileSize,
} from './contact';

/** The subset of Cloudflare's Turnstile API the form uses. */
export interface TurnstileApi {
  render(container: HTMLElement, options: TurnstileOptions): string | null | undefined;
  reset(widgetId?: string): void;
  remove?(widgetId?: string): void;
}

export interface TurnstileOptions {
  sitekey: string;
  theme?: 'auto' | 'light' | 'dark';
  size?: TurnstileSize;
  callback?: (token: string) => void;
  'error-callback'?: () => void;
}

/** Explicit rendering, so the widget is created by `render()` below, not by scanning the page. */
export const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/** How long to wait for the Worker before showing the email link. */
export const SEND_TIMEOUT_MS = 15_000;

/** The hidden input Turnstile adds inside its container. */
const TOKEN_FIELD = 'cf-turnstile-response';

const loaders = new WeakMap<Document, Promise<TurnstileApi>>();

/**
 * Adds Cloudflare's Turnstile script once per document and resolves with its API. The promise is shared,
 * so coming back to /contact after a page swap doesn't add the script again. A failed load is forgotten,
 * so the next visit tries again.
 */
export function loadTurnstile(doc: Document = document): Promise<TurnstileApi> {
  const cached = loaders.get(doc);
  if (cached) return cached;
  const win = doc.defaultView as (Window & { turnstile?: TurnstileApi }) | null;
  const promise = win?.turnstile
    ? Promise.resolve(win.turnstile)
    : new Promise<TurnstileApi>((resolve, reject) => {
        const script = doc.createElement('script');
        script.src = TURNSTILE_SRC;
        script.async = true;
        script.addEventListener('load', () =>
          win?.turnstile ? resolve(win.turnstile) : reject(new Error('Turnstile loaded without its API')),
        );
        script.addEventListener('error', () => reject(new Error('Turnstile failed to load')));
        doc.head.append(script);
      });
  loaders.set(doc, promise);
  promise.catch(() => loaders.delete(doc));
  return promise;
}

export interface EnhanceOptions {
  fetch?: typeof fetch;
  loadTurnstile?: () => Promise<TurnstileApi>;
  /** The page's query string. Defaults to the current URL's. */
  search?: string;
  /** Defaults to SEND_TIMEOUT_MS. */
  timeoutMs?: number;
}

/** Puts the text in `el`, turning the email address and Instagram handle into links. */
function setTextWithLinks(el: HTMLElement, text: string, instagram: Instagram) {
  el.replaceChildren(
    ...linkParts(text, instagram).map((part) => {
      if (!part.href) return part.text;
      const link = el.ownerDocument.createElement('a');
      link.href = part.href;
      link.textContent = part.text;
      link.className = 'underline underline-offset-4';
      return link;
    }),
  );
}

/** Wires one form and returns a function that unwires it. Calling it on a wired form does nothing. */
export function enhanceContactForm(form: HTMLFormElement, options: EnhanceOptions = {}): () => void {
  if (form.dataset.enhanced === 'true') return () => {};

  const doc = form.ownerDocument;
  const win = doc.defaultView;
  if (!win) throw new Error('Contact form: the document has no window');

  const q = <T extends Element>(selector: string) => form.querySelector<T>(selector);
  const need = <T extends Element>(selector: string): T => {
    const el = q<T>(selector);
    if (!el) throw new Error(`Contact form: missing ${selector}`);
    return el;
  };
  const status = need<HTMLElement>('[data-status]');
  const button = need<HTMLButtonElement>('button[type="submit"]');
  const message = need<HTMLTextAreaElement>('textarea[name="message"]');
  const counterVisible = q<HTMLElement>('[data-counter]');
  const counterLive = q<HTMLElement>('[data-counter-live]');
  const typeSelect = q<HTMLSelectElement>('select[name="type"]');
  const turnstileBlock = q<HTMLElement>('[data-turnstile-block]');
  const turnstileBox = q<HTMLElement>('[data-turnstile]');
  const noJsNote = q<HTMLElement>('[data-nojs-note]');

  form.dataset.enhanced = 'true';
  const send = options.fetch ?? win.fetch.bind(win);
  const load = options.loadTurnstile ?? (() => loadTurnstile(doc));
  const timeoutMs = options.timeoutMs ?? SEND_TIMEOUT_MS;
  // getAttribute, not form.action: a control named "action" would shadow the property (DOM clobbering).
  const endpoint = form.getAttribute('action') ?? '';
  const buttonLabel = button.textContent ?? '';
  // Instagram from content/site.yaml, passed in by ContactForm.astro.
  const instagram = instagramFromUrl(form.dataset.instagram ?? '') ?? DEFAULT_INSTAGRAM;
  const copy = makeCopy(instagram);

  // Our own messages replace the browser's bubbles; the required/type/maxlength attributes stay for no-JS.
  form.noValidate = true;
  if (noJsNote) noJsNote.hidden = true;

  if (typeSelect) {
    const type = typeFromQuery(options.search ?? win.location.search);
    typeSelect.value = type;
    // form.reset() goes back to the default option, so make the preselected one the default.
    for (const option of typeSelect.options) option.defaultSelected = option.value === type;
  }

  let previousLeft = counter(message.value).left;
  const updateCounter = () => {
    const c = counter(message.value);
    if (counterVisible) counterVisible.textContent = c.visible;
    const announce = counterAnnouncement(previousLeft, c.left);
    if (counterLive && announce) counterLive.textContent = announce;
    if (counterLive && c.left > 50) counterLive.textContent = '';
    previousLeft = c.left;
  };
  message.addEventListener('input', updateCounter);
  updateCounter();

  // Turnstile
  let turnstile: TurnstileApi | undefined;
  let widgetId: string | undefined;
  let disposed = false;
  /** Set when the script or the widget failed: the form can't be sent, so point to email instead. */
  let turnstileDown = false;
  const turnstileError = (text: string) => {
    const el = q<HTMLElement>('[data-error-for="turnstile"]');
    if (el) setTextWithLinks(el, text, instagram);
  };
  const markDown = () => {
    turnstileDown = true;
    turnstileError(copy.turnstileUnavailable);
  };
  if (turnstileBlock && turnstileBox) {
    turnstileBlock.hidden = false;
    // Reserve the widget's height before it loads, so nothing below it jumps (140px for compact).
    const size = turnstileSize(turnstileBox.clientWidth);
    turnstileBox.style.minHeight = `${TURNSTILE_SIZES[size].height}px`;
    load()
      .then((api) => {
        if (disposed || !turnstileBox.isConnected) return;
        turnstile = api;
        widgetId =
          api.render(turnstileBox, {
            sitekey: turnstileBox.dataset.sitekey ?? '',
            theme: turnstileTheme(doc.documentElement.getAttribute('data-theme')),
            size,
            callback: () => {
              turnstileDown = false;
              turnstileError('');
            },
            'error-callback': markDown,
          }) ?? undefined;
      })
      .catch(() => {
        if (!disposed) markDown();
      });
  }
  const resetTurnstile = () => {
    try {
      turnstile?.reset(widgetId);
    } catch {
      // A widget that never rendered has nothing to reset.
    }
  };

  const fieldControl = (field: FieldName): HTMLElement | null =>
    field === 'turnstile' ? turnstileBlock : q<HTMLElement>(`[name="${field}"]`);

  const showErrors = (errors: FieldErrors) => {
    for (const el of form.querySelectorAll<HTMLElement>('[data-error-for]')) {
      const field = el.dataset.errorFor as FieldName;
      const text = errors[field] ?? '';
      if (field === 'turnstile') setTextWithLinks(el, text, instagram);
      else el.textContent = text;
      const control = field === 'turnstile' ? null : fieldControl(field);
      if (text) control?.setAttribute('aria-invalid', 'true');
      else control?.removeAttribute('aria-invalid');
    }
  };

  /**
   * The status is a live region, so it's announced without moving focus (focusing it too would announce it
   * twice). It's scrolled into view so people who can see it notice it.
   */
  const showStatus = (kind: SubmitResult['kind'] | 'sending', text: string, reveal = false) => {
    status.dataset.kind = kind;
    setTextWithLinks(status, text, instagram);
    if (reveal) status.scrollIntoView?.({ block: 'nearest' });
  };

  let sending = false;
  const setSending = (on: boolean) => {
    sending = on;
    button.setAttribute('aria-disabled', String(on));
    button.textContent = on ? 'Sending…' : buttonLabel;
  };

  const onSubmit = async (event: Event) => {
    event.preventDefault();
    if (sending) return;

    const data = new FormData(form);
    const value = (name: string) => String(data.get(name) ?? '');
    const errors = validateContact({
      name: value('name'),
      email: value('email'),
      message: value('message'),
      turnstile: turnstileBlock ? value(TOKEN_FIELD) : 'not-used',
    });
    if (turnstileDown && errors.turnstile) errors.turnstile = copy.turnstileUnavailable;
    showErrors(errors);
    const first = firstErrorField(errors);
    if (first) {
      const onlyTurnstileDown = first === 'turnstile' && turnstileDown;
      showStatus('fields', onlyTurnstileDown ? copy.turnstileUnavailable : copy.fixFields);
      fieldControl(first)?.focus();
      return;
    }

    // Closes the phone keyboard, so the status below the button is visible.
    (doc.activeElement as HTMLElement | null)?.blur?.();
    setSending(true);
    showStatus('sending', copy.sending);
    let result: SubmitResult;
    try {
      const response = await send(endpoint, {
        method: 'POST',
        body: data,
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body: unknown = await response.json().catch(() => undefined);
      result = resultFromResponse(response.status, body, copy);
    } catch {
      // Offline, blocked, or timed out.
      result = resultFromResponse(NETWORK_ERROR, undefined, copy);
    }
    if (disposed) return;
    setSending(false);
    // A Turnstile token works once, so every answer from the Worker needs a fresh one.
    resetTurnstile();

    switch (result.kind) {
      case 'success':
        form.reset();
        updateCounter();
        showErrors({});
        showStatus('success', result.message, true);
        break;
      case 'fields':
      case 'turnstile': {
        showErrors(result.fields);
        showStatus(result.kind, result.message);
        const field = firstErrorField(result.fields);
        if (field) fieldControl(field)?.focus();
        break;
      }
      default:
        showStatus(result.kind, result.message, true);
    }
  };
  form.addEventListener('submit', onSubmit);

  return () => {
    disposed = true;
    form.removeEventListener('submit', onSubmit);
    message.removeEventListener('input', updateCounter);
    try {
      if (widgetId !== undefined) turnstile?.remove?.(widgetId);
    } catch {
      // Already gone.
    }
    delete form.dataset.enhanced;
  };
}

/**
 * A page init for `onPage()` (src/lib/lifecycle.ts): enhances every contact form under `root` (or `root`
 * itself when it's the form) and returns the cleanup, which removes the Turnstile widget before a swap.
 */
export function initContactForms(root: ParentNode = document, options: EnhanceOptions = {}): () => void {
  const forms =
    root instanceof Element && root.matches('form[data-contact-form]')
      ? [root as HTMLFormElement]
      : [...root.querySelectorAll<HTMLFormElement>('form[data-contact-form]')];
  const cleanups = forms.map((form) => enhanceContactForm(form, options));
  return () => cleanups.forEach((cleanup) => cleanup());
}
