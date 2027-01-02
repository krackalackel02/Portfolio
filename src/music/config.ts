import { features } from '../../config/features';

/** Title shown while the base playlist (`features.music.base`) is loaded. */
export const BASE_PLAYLIST_LABEL = 'lofi beats';

/**
 * `music` is a settings group, not a boolean, so `isEnabled('music')` doesn't type-check.
 * This is the music equivalent: true when `features.music.enabled` is on.
 */
export function musicEnabled(source: { music: { enabled: boolean } } = features): boolean {
  return source.music.enabled === true;
}
