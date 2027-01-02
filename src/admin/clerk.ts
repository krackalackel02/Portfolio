/**
 * Loads Clerk in the browser. `@clerk/clerk-js` is pinned in package.json and bundled (only the admin page
 * imports it, lazily). Since v6 its prebuilt UI (the sign-in form) is a separate script, `@clerk/ui`, which
 * needs React; rather than bundling React, the UI comes from the Clerk instance's own Frontend API host,
 * pinned to the version this clerk-js release expects.
 */
import { frontendApiFromKey } from './config';

/** The `@clerk/ui` version @clerk/clerk-js 6.50.6 loads by default. Bump both together. */
export const CLERK_UI_VERSION = '1.48.0';

/** The subset of Clerk the shell uses, so tests and the e2e stub can implement it. */
export interface ClerkLike {
  user: { id: string; primaryEmailAddress?: { emailAddress: string } | null } | null | undefined;
  session: { getToken: () => Promise<string | null> } | null | undefined;
  mountSignIn: (node: HTMLDivElement, props?: Record<string, unknown>) => void;
  unmountSignIn: (node: HTMLDivElement) => void;
  signOut: () => Promise<unknown>;
  addListener: (callback: (resources: unknown) => void) => () => void;
}

export type LoadClerk = (publishableKey: string) => Promise<ClerkLike>;

export function clerkUiUrl(publishableKey: string): string {
  const host = frontendApiFromKey(publishableKey);
  if (!host) throw new Error('Not a Clerk publishable key');
  return `https://${host}/npm/@clerk/ui@${CLERK_UI_VERSION}/dist/ui.browser.js`;
}

type UiCtor = unknown;

/** Adds the UI script once and resolves with the constructor it registers on window. */
export function loadClerkUi(url: string, doc: Document = document): Promise<UiCtor> {
  const win = doc.defaultView as (Window & { __internal_ClerkUICtor?: UiCtor }) | null;
  return new Promise((resolve, reject) => {
    if (win?.__internal_ClerkUICtor) return resolve(win.__internal_ClerkUICtor);
    const script = doc.createElement('script');
    script.src = url;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.addEventListener('load', () =>
      win?.__internal_ClerkUICtor ? resolve(win.__internal_ClerkUICtor) : reject(new Error('Clerk UI missing')),
    );
    script.addEventListener('error', () => reject(new Error('Clerk UI failed to load')));
    doc.head.append(script);
  });
}

/** Clerk styled with the site's tokens: Geist Mono, square corners, the current theme's ink and paper. */
export function clerkAppearance(doc: Document = document): Record<string, unknown> {
  const css = doc.defaultView?.getComputedStyle(doc.documentElement);
  const token = (name: string, fallback: string) => css?.getPropertyValue(name).trim() || fallback;
  return {
    variables: {
      fontFamily: token('--font-mono', 'monospace'),
      colorPrimary: token('--color-ink', '#111111'),
      colorBackground: token('--color-paper', '#ffffff'),
      colorForeground: token('--color-ink', '#111111'),
      colorMutedForeground: token('--color-muted', '#666666'),
      colorInput: token('--color-paper', '#ffffff'),
      colorInputForeground: token('--color-ink', '#111111'),
      colorPrimaryForeground: token('--color-paper', '#ffffff'),
      borderRadius: '0',
    },
    elements: {
      // Sign-ups are off in Clerk too; this just keeps the "Sign up" link from showing.
      footerAction: { display: 'none' },
      // Flat, like the rest of the site: a hairline box, no shadows or gradients.
      cardBox: { boxShadow: 'none', border: `1px solid ${token('--color-line', '#e6e6e6')}` },
      card: { boxShadow: 'none' },
      formButtonPrimary: { backgroundImage: 'none', boxShadow: 'none' },
    },
  };
}

export const loadClerk: LoadClerk = async (publishableKey) => {
  const { Clerk } = await import('@clerk/clerk-js');
  const clerk = new Clerk(publishableKey);
  const ui = loadClerkUi(clerkUiUrl(publishableKey));
  await clerk.load({ ui: { ClerkUI: ui as never }, appearance: clerkAppearance() });
  return clerk as unknown as ClerkLike;
};
