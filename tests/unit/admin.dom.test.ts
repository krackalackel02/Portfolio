import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { clerkAppearance, loadClerkUi, type ClerkLike } from '../../src/admin/clerk';
import { resetSession, whenSignedIn } from '../../src/admin/session';
import { initAdmin } from '../../src/admin/shell';

// Made-up values only.
const KEY = `pk_test_${btoa('example-instance.clerk.accounts.dev$')}`;
const API = 'https://admin-api.example.test';
const axeOptions = { rules: { 'color-contrast': { enabled: false } } };

function loadDocument(html: string): Document {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  document.replaceChild(document.importNode(parsed.documentElement, true), document.documentElement);
  return document;
}

async function renderAdminPage(): Promise<Document> {
  vi.stubEnv('TEST_ADMIN_ON', 'true');
  vi.stubEnv('PUBLIC_CLERK_PUBLISHABLE_KEY', KEY);
  vi.stubEnv('PUBLIC_ADMIN_API', `${API}/`);
  const { default: AdminPage } = await import('../../src/admin/AdminPage.astro');
  const container = await AstroContainer.create();
  return loadDocument(await container.renderToString(AdminPage));
}

/** A Clerk that starts signed in or out and can switch. */
function fakeClerk(user: { id: string; email: string } | null = null) {
  const listeners = new Set<(r: unknown) => void>();
  let current = user;
  const clerk = {
    get user() {
      return current ? { id: current.id, primaryEmailAddress: { emailAddress: current.email } } : null;
    },
    get session() {
      return current ? { getToken: async () => 'tok-abc' } : null;
    },
    mountSignIn: vi.fn((node: HTMLDivElement) => {
      node.innerHTML = '<p>clerk sign-in</p>';
    }),
    unmountSignIn: vi.fn((node: HTMLDivElement) => node.replaceChildren()),
    signOut: vi.fn(async () => {
      current = null;
      listeners.forEach((l) => l({}));
    }),
    addListener: vi.fn((l: (r: unknown) => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    }),
  } satisfies ClerkLike;
  const setUser = (u: typeof user) => {
    current = u;
    listeners.forEach((l) => l({}));
  };
  return { clerk, setUser, listeners };
}

const meFetch = (status = 200) =>
  vi.fn(async () =>
    status === 200
      ? Response.json({ userId: 'user_x', email: 'admin@example.com' })
      : Response.json({ error: 'x' }, { status }),
  );

const root = () => document.querySelector<HTMLElement>('[data-admin]')!;
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('AdminPage', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is noindex, has one h1, the config and the three sections', async () => {
    const doc = await renderAdminPage();
    expect(doc.title).toBe('Admin · Paul Kallarackel');
    expect(doc.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex');
    expect([...doc.querySelectorAll('h1')].map((h) => h.textContent)).toEqual(['admin']);
    expect(root().dataset.publishableKey).toBe(KEY);
    expect(root().dataset.apiBase).toBe(API);
    expect([...doc.querySelectorAll('[data-admin-section]')].map((s) => s.getAttribute('data-admin-section'))).toEqual([
      'library',
      'upload',
      'ratings',
    ]);
    expect(doc.querySelector('[data-admin-shell]')?.hasAttribute('hidden')).toBe(true);
    // Not in the header nav; the footer's admin link is the only one (DECISIONS.md).
    expect(doc.querySelector('header a[href^="/admin"]')).toBeNull();
    expect([...doc.querySelectorAll('a[href^="/admin"]')].map((a) => a.closest('footer') !== null)).toEqual([true]);
    expect(await axe(doc.documentElement, axeOptions)).toHaveNoViolations();
  });

  it('fails the build when the flag is on and a value is missing', async () => {
    vi.stubEnv('TEST_ADMIN_ON', 'true');
    vi.stubEnv('PUBLIC_CLERK_PUBLISHABLE_KEY', '');
    vi.stubEnv('PUBLIC_ADMIN_API', API);
    vi.resetModules();
    const { default: AdminPage } = await import('../../src/admin/AdminPage.astro');
    const container = await AstroContainer.create();
    await expect(container.renderToString(AdminPage)).rejects.toThrow(/PUBLIC_CLERK_PUBLISHABLE_KEY/);
  });
});

describe('initAdmin', () => {
  beforeEach(async () => {
    vi.resetModules();
    await renderAdminPage();
    resetSession();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('signed out: mounts sign-in without sign-up and hides the shell', async () => {
    const { clerk } = fakeClerk();
    await initAdmin(root(), { publishableKey: KEY, apiBase: API, loadClerk: async () => clerk, fetch: meFetch() });
    expect(root().dataset.adminState).toBe('signed-out');
    expect(clerk.mountSignIn).toHaveBeenCalledWith(
      document.querySelector('[data-admin-signin]'),
      expect.objectContaining({ withSignUp: false }),
    );
    expect(document.querySelector('[data-admin-signin]')?.hasAttribute('hidden')).toBe(false);
    expect(document.querySelector('[data-admin-shell]')?.hasAttribute('hidden')).toBe(true);
  });

  it('signed in: shows the email, calls /me with the token and resolves whenSignedIn', async () => {
    const { clerk } = fakeClerk({ id: 'user_x', email: 'admin@example.com' });
    const f = meFetch();
    await initAdmin(root(), { publishableKey: KEY, apiBase: API, loadClerk: async () => clerk, fetch: f });
    expect(root().dataset.adminState).toBe('signed-in');
    expect(document.querySelector('[data-admin-email]')?.textContent).toBe('admin@example.com');
    expect(document.querySelector('[data-admin-me]')?.textContent).toBe('api: ok, admin@example.com');
    expect(f).toHaveBeenCalledWith(`${API}/me`, expect.objectContaining({ credentials: 'omit' }));
    const headers = new Headers((f.mock.calls[0] as unknown as [string, RequestInit])[1].headers);
    expect(headers.get('Authorization')).toBe('Bearer tok-abc');
    const ctx = await whenSignedIn();
    expect(ctx.me).toEqual({ userId: 'user_x', email: 'admin@example.com' });
    expect(clerk.mountSignIn).not.toHaveBeenCalled();
    expect(await axe(document.documentElement, axeOptions)).toHaveNoViolations();
  });

  it('shows a 403 from the API and does not resolve whenSignedIn', async () => {
    const { clerk } = fakeClerk({ id: 'user_other', email: 'someone@example.com' });
    await initAdmin(root(), { publishableKey: KEY, apiBase: API, loadClerk: async () => clerk, fetch: meFetch(403) });
    expect(document.querySelector('[data-admin-me]')?.textContent).toBe('api: this account is not an admin.');
    expect(root().dataset.adminApi).toBe('403');
    const race = await Promise.race([whenSignedIn().then(() => 'resolved'), flush().then(() => 'pending')]);
    expect(race).toBe('pending');
  });

  it('switches on sign-in and sign-out, and cleans up', async () => {
    const { clerk, setUser, listeners } = fakeClerk();
    const cleanup = await initAdmin(root(), {
      publishableKey: KEY,
      apiBase: API,
      loadClerk: async () => clerk,
      fetch: meFetch(),
    });
    setUser({ id: 'user_x', email: 'admin@example.com' });
    await flush();
    expect(root().dataset.adminState).toBe('signed-in');
    expect(clerk.unmountSignIn).toHaveBeenCalledTimes(1);

    document.querySelector<HTMLButtonElement>('[data-admin-signout]')!.click();
    await flush();
    expect(clerk.signOut).toHaveBeenCalled();
    expect(root().dataset.adminState).toBe('signed-out');
    expect(clerk.mountSignIn).toHaveBeenCalledTimes(2);

    cleanup();
    expect(listeners.size).toBe(0);
    expect(clerk.unmountSignIn).toHaveBeenCalledTimes(2);
  });

  it('shows an error when Clerk cannot load', async () => {
    await initAdmin(root(), {
      publishableKey: KEY,
      apiBase: API,
      loadClerk: async () => {
        throw new Error('offline');
      },
    });
    expect(root().dataset.adminState).toBe('error');
    const status = document.querySelector('[data-admin-status]')!;
    expect(status.hasAttribute('hidden')).toBe(false);
    expect(status.textContent).toMatch(/could not load/);
  });
});

describe('loadClerkUi', () => {
  it('adds one script and resolves with the constructor it registers', async () => {
    const ctor = function ClerkUI() {};
    const url = 'https://example-instance.clerk.accounts.dev/npm/@clerk/ui@1.48.0/dist/ui.browser.js';
    const promise = loadClerkUi(url);
    const script = document.head.querySelector<HTMLScriptElement>(`script[src="${url}"]`)!;
    expect(script.crossOrigin).toBe('anonymous');
    (window as unknown as { __internal_ClerkUICtor?: unknown }).__internal_ClerkUICtor = ctor;
    script.dispatchEvent(new Event('load'));
    await expect(promise).resolves.toBe(ctor);
    await expect(loadClerkUi(url)).resolves.toBe(ctor);
    delete (window as unknown as { __internal_ClerkUICtor?: unknown }).__internal_ClerkUICtor;
  });

  it('rejects when the script fails', async () => {
    const promise = loadClerkUi('https://example.test/ui.js');
    document.head.querySelector('script[src="https://example.test/ui.js"]')!.dispatchEvent(new Event('error'));
    await expect(promise).rejects.toThrow(/failed/);
  });
});

describe('clerkAppearance', () => {
  it('uses square corners, the mono font and hides the sign-up footer', () => {
    const a = clerkAppearance() as { variables: Record<string, string>; elements: Record<string, unknown> };
    expect(a.variables.borderRadius).toBe('0');
    expect(a.elements.footerAction).toEqual({ display: 'none' });
    expect(a.variables.fontFamily).toBeTruthy();
  });
});
