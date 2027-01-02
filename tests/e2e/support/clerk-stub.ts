/**
 * Stand-in for `@clerk/clerk-js` in the admin test build (TEST_ADMIN_ON=true TEST_CLERK_STUB=true, aliased in astro.config.ts).
 * It implements only what src/admin/shell.ts uses. The signed-in user lives in localStorage under
 * STUB_USER_KEY, so a test signs in with `addInitScript` or through the fake form. Never in a real build.
 */
export const STUB_USER_KEY = 'clerk-stub-user';
export const STUB_TOKEN = 'stub-session-token';

interface StubUser {
  id: string;
  email: string;
}

type Listener = (resources: unknown) => void;

function readUser(): StubUser | null {
  try {
    const raw = localStorage.getItem(STUB_USER_KEY);
    return raw ? (JSON.parse(raw) as StubUser) : null;
  } catch {
    return null;
  }
}

export class Clerk {
  private listeners = new Set<Listener>();
  private current: StubUser | null = null;

  constructor(readonly publishableKey: string) {}

  async load(options: { ui?: { ClerkUI?: unknown } } = {}): Promise<void> {
    // Waits for the UI script like the real SDK; Playwright serves a fake one.
    await options.ui?.ClerkUI;
    (window as unknown as { __clerkStubLoadOptions?: unknown }).__clerkStubLoadOptions = options;
    this.current = readUser();
  }

  get user() {
    const u = this.current;
    return u ? { id: u.id, primaryEmailAddress: { emailAddress: u.email } } : null;
  }

  get session() {
    return this.current ? { getToken: async () => STUB_TOKEN } : null;
  }

  private emit() {
    for (const l of this.listeners) l({ user: this.user });
  }

  addListener(listener: Listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async signOut() {
    localStorage.removeItem(STUB_USER_KEY);
    this.current = null;
    this.emit();
  }

  mountSignIn(node: HTMLDivElement, props: Record<string, unknown> = {}) {
    node.dataset.stubSignInProps = JSON.stringify(props);
    node.innerHTML = `
      <form class="border border-line p-6" data-stub-signin>
        <p class="text-base">sign in (stub)</p>
        <label class="mt-4 block" for="stub-email">email address</label>
        <input id="stub-email" name="email" type="email" autocomplete="email" required
          class="mt-2 block min-h-11 w-full border border-line bg-paper px-3 text-ink" />
        <button type="submit" class="mt-4 min-h-11 bg-ink px-4 text-paper">continue</button>
      </form>`;
    node.querySelector('form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const email = (node.querySelector('input') as HTMLInputElement).value;
      this.current = { id: 'user_stub000admin', email };
      localStorage.setItem(STUB_USER_KEY, JSON.stringify(this.current));
      this.emit();
    });
  }

  unmountSignIn(node: HTMLDivElement) {
    node.replaceChildren();
  }
}
