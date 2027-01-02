import { features } from '../../config/features';

/**
 * `music` is a settings group, not a boolean, so `isEnabled('music')` doesn't type-check.
 * This is the music equivalent: true when `features.music.enabled` is on.
 */
export function musicEnabled(source: { music: { enabled: boolean } } = features): boolean {
  return source.music.enabled === true;
}
