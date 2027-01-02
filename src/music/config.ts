import { features } from '../../config/features';

/** Title shown while the base playlist (`features.music.base`) is loaded. */
export const BASE_PLAYLIST_LABEL = 'lofi beats';

/**
 * Build-time switch for the Playwright music suite only: `TEST_MUSIC_ON=true astro build` turns the
 * player on in a separate test build while `features.music.enabled` is off. Never set in production.
 */
export const TEST_MUSIC_ENV = 'TEST_MUSIC_ON';

type Env = Record<string, string | undefined> | undefined;
const buildEnv = (): Env => (globalThis as { process?: { env?: Env } }).process?.env;

/**
 * `music` is a settings group, not a boolean, so `isEnabled('music')` doesn't type-check.
 * This is the music equivalent: true when `features.music.enabled` is on, or in the music test build.
 */
export function musicEnabled(source: { music: { enabled: boolean } } = features, env: Env = buildEnv()): boolean {
  return source.music.enabled === true || env?.[TEST_MUSIC_ENV] === 'true';
}
