/** Site name used in every `<title>`. */
export const SITE_NAME = 'Paul Kallarackel';

/**
 * Fallback copyright line, used only if content/site.yaml can't be read (for example before the content
 * store has synced in a test run). title.test.ts keeps it equal to site.yaml's `copyright`.
 */
export const DEFAULT_COPYRIGHT = '© 2027 Paul Kallarackel. All rights reserved.';

/** The home page's `<title>`. */
export const HOME_TITLE = `${SITE_NAME} · Concert photography`;

/** `<Page> · Paul Kallarackel`, or the home title when no page name is given. */
export function pageTitle(page?: string): string {
  const name = page?.trim();
  return name ? `${name} · ${SITE_NAME}` : HOME_TITLE;
}
