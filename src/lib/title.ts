/** Site name used in every `<title>`. */
export const SITE_NAME = 'Paul Kallarackel';

/** The home page's `<title>`. */
export const HOME_TITLE = `${SITE_NAME} · Concert photography`;

/** `<Page> · Paul Kallarackel`, or the home title when no page name is given. */
export function pageTitle(page?: string): string {
  const name = page?.trim();
  return name ? `${name} · ${SITE_NAME}` : HOME_TITLE;
}
