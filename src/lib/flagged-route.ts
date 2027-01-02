/**
 * Pages behind a feature flag (spec §4: off means it isn't there). A flagged page is a one-path dynamic
 * route, `src/pages/[events].astro`, whose getStaticPaths returns its one path only when the flag is on.
 * When it's off the page isn't built, so the URL falls through to the 404 page.
 */
import { isEnabled, type FlagName } from '../../config/features';

export function flaggedPaths<P extends string>(
  param: P,
  flag: FlagName,
  source?: Record<FlagName, boolean>,
): { params: Record<P, string> }[] {
  return isEnabled(flag, source) ? [{ params: { [param]: param as string } as Record<P, string> }] : [];
}
