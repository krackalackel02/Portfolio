/**
 * The admin page's client: loads Clerk, shows the sign-in form or the signed-in shell, and checks the session
 * with the Worker (`GET /me`). Clerk, fetch and the config are passed in, so jsdom tests use fakes.
 *
 * Markup contract (AdminPage.astro): `[data-admin]` holds `[data-admin-status]`, `[data-admin-signin]`
 * (Clerk mounts here) and `[data-admin-shell]` with `[data-admin-email]`, `[data-admin-me]`,
 * `[data-admin-signout]` and the `[data-admin-section]` placeholders.
 */
import { createAdminApi, describeMe, getMe } from './api';
import type { ClerkLike, LoadClerk } from './clerk';
import { markSignedIn, resetSession } from './session';

export type AdminState = 'loading' | 'signed-out' | 'signed-in' | 'error';

export interface AdminDeps {
  publishableKey: string;
  apiBase: string;
  loadClerk: LoadClerk;
  fetch?: typeof fetch;
}

function part<T extends HTMLElement>(root: HTMLElement, name: string): T {
  const el = root.querySelector<T>(`[data-admin-${name}]`);
  if (!el) throw new Error(`admin markup is missing [data-admin-${name}]`);
  return el;
}

/** Sets up the page and returns a cleanup. Resolves once the first state is shown. */
export async function initAdmin(root: HTMLElement, deps: AdminDeps): Promise<() => void> {
  const status = part(root, 'status');
  const signin = part<HTMLDivElement>(root, 'signin');
  const shell = part(root, 'shell');
  const email = part(root, 'email');
  const meLine = part(root, 'me');
  const signout = part<HTMLButtonElement>(root, 'signout');

  let state: AdminState = 'loading';
  let shownUser: string | null = null;
  let mounted = false;
  let clerk: ClerkLike;

  const show = (next: AdminState, message = '') => {
    state = next;
    root.dataset.adminState = next;
    status.textContent = message;
    status.hidden = message === '';
    signin.hidden = next !== 'signed-out';
    shell.hidden = next !== 'signed-in';
  };

  const render = async () => {
    const user = clerk.user;
    if (!user) {
      if (state === 'signed-in') resetSession();
      shownUser = null;
      show('signed-out');
      if (!mounted) {
        // No sign-up: the owner's account is invited in Clerk, and sign-ups are off there too.
        clerk.mountSignIn(signin, { withSignUp: false, routing: 'hash' });
        mounted = true;
      }
      return;
    }
    if (mounted) {
      clerk.unmountSignIn(signin);
      mounted = false;
    }
    if (shownUser === user.id && state === 'signed-in') return;
    shownUser = user.id;
    email.textContent = user.primaryEmailAddress?.emailAddress ?? '';
    meLine.textContent = 'api: checking…';
    show('signed-in');
    const api = createAdminApi(deps.apiBase, () => clerk.session?.getToken() ?? Promise.resolve(null), deps.fetch);
    const result = await getMe(api);
    if (shownUser !== user.id) return; // signed out (or switched) while waiting
    meLine.textContent = describeMe(result);
    root.dataset.adminApi = result.ok ? 'ok' : String(result.status);
    if (result.ok) markSignedIn({ api, me: result.me });
  };

  show('loading', 'loading…');
  try {
    clerk = await deps.loadClerk(deps.publishableKey);
  } catch {
    show('error', 'sign-in could not load. check your connection and reload.');
    return () => {};
  }

  const onSignOut = () => {
    signout.disabled = true;
    void clerk.signOut().finally(() => {
      signout.disabled = false;
    });
  };
  signout.addEventListener('click', onSignOut);
  const unsubscribe = clerk.addListener(() => void render());
  await render();

  return () => {
    signout.removeEventListener('click', onSignOut);
    unsubscribe();
    if (mounted) clerk.unmountSignIn(signin);
  };
}
