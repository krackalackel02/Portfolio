/**
 * Shared admin state for the section scripts later PRs add. Astro bundles every script on the page against
 * the same module graph, so this module is one instance per page.
 *
 *   import { whenSignedIn } from '../admin/session';
 *   const { api, me } = await whenSignedIn();
 *   const res = await api('/photos');
 */
import type { AdminApi, Me } from './api';

export interface AdminContext {
  /** Authenticated fetch to the admin-api Worker. */
  api: AdminApi;
  /** The signed-in user, as the Worker confirmed it (`GET /me`). */
  me: Me;
}

let resolve: (ctx: AdminContext) => void;
let signedIn = new Promise<AdminContext>((r) => (resolve = r));

/** Resolves once the owner is signed in and the Worker has confirmed he's an admin. Never rejects. */
export function whenSignedIn(): Promise<AdminContext> {
  return signedIn;
}

/** Called by the shell only. */
export function markSignedIn(ctx: AdminContext): void {
  resolve(ctx);
}

/** Called by the shell on sign-out, so a later sign-in resolves a fresh promise. Also a test hook. */
export function resetSession(): void {
  signedIn = new Promise<AdminContext>((r) => (resolve = r));
}
