export const features = {
  hero: true,
  heroEntrance: true, // one-time GSAP entrance on first load
  events: true,
  gigs: true,
  galleryFilters: true,
  hoverSpecs: true, // camera settings panel on photos
  download: true, // download button in maximised view
  sharePhoto: true,
  shortcuts: true,
  placeholders: true, // blurred tiny preview while full image loads
  themeToggle: true,
  licensing: true,
  contactForm: true,
  contactTypes: true,
  analytics: true, // Cloudflare Web Analytics, cookie-free
  versionLabel: true,
  music: {
    enabled: true,
    alwaysVisible: true,
    defaultState: 'collapsed', // 'collapsed' | 'expanded'
    trigger: 'photo', // 'site' | 'event' | 'photo'
    base: 'spotify:playlist:37i9dQZF1DWWQRwui0ExPn', // Spotify's "lofi beats"
    autostartOnFirstClick: true,
  },
} as const;

export type Features = typeof features;

/** Names of the top-level on/off flags (everything except the `music` group). */
export type FlagName = {
  [K in keyof Features]: Features[K] extends boolean ? K : never;
}[keyof Features];

/** True when a top-level flag is on. Components use this to render nothing when it's off. */
export function isEnabled(flag: FlagName, source: Record<FlagName, boolean> = features): boolean {
  return source[flag] === true;
}
