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
  contactForm: true, // the form on /contact; off leaves the intro and the email link
  contactTypes: true, // the enquiry type select on the form
  // First-party, cookie-free analytics (analytics/ Worker, docs/ANALYTICS.md). No IP is stored.
  // Off until the Worker is deployed; switch it on after the setup steps in docs/ANALYTICS.md.
  analytics: {
    enabled: false,
    endpoint: 'https://stats.paulkallarackel.com/e',
  },
  versionLabel: true,
  contact: {
    // The contact Worker (docs/CONTACT.md). The form posts here with or without JavaScript.
    endpoint: 'https://contact.paulkallarackel.com/send',
    // Cloudflare's documented always-pass TEST site key. Swap in the real widget's site key at deploy
    // (docs/CONTACT.md, "Setting the secrets and deploying"). Site keys are public, so it lives here.
    turnstileSiteKey: '1x00000000000000000000AA',
  },
  music: {
    enabled: false, // on hold (owner, 2027-01-02): no Spotify, and so no cookies, until he decides
    alwaysVisible: true,
    defaultState: 'collapsed', // 'collapsed' | 'expanded'
    trigger: 'photo', // 'site' | 'event' | 'photo'
    base: {
      // 25 tracks from Spotify's "lofi beats" playlist, shuffled and auto-advanced by the player.
      tracks: [
        { uri: 'spotify:track:6lo9RZlnRcTkCRulpVcxdu', title: 'derby', artist: 'le gronk' },
        { uri: 'spotify:track:2iHa9HTZqVoLeGv19VJuz7', title: 'Fan Season', artist: 'Unmade Bed' },
        { uri: 'spotify:track:4tnAXenKDNbImiGBYLkyiU', title: 'the in between', artist: 'Lily of The Valley' },
        { uri: 'spotify:track:4lW2NmPVta3ou3M0o7DnMy', title: 'step by step', artist: 'morning stroll' },
        { uri: 'spotify:track:1LcmOGUr03cPyonGphp3pU', title: 'i think you think', artist: 'new vibe' },
        { uri: 'spotify:track:71hlWC4pY2LdVVqXZhAwwp', title: 'Retro Moments', artist: 'Yax Keyon' },
        { uri: 'spotify:track:66qNRDyVwrf7QiEcMf6q7B', title: 'old movies', artist: 'cloudhaze' },
        { uri: 'spotify:track:7nJDMcWZmF6KEgMwH9fLGh', title: 'tulips', artist: 'Skywhirl' },
        { uri: 'spotify:track:1ojWla29zKd5QeGysqd8Hd', title: 'Graceful', artist: 'eze east' },
        { uri: 'spotify:track:49636TkDwGy7E8lOFni5pn', title: 'Acorn', artist: 'TimberRidge' },
        { uri: 'spotify:track:0hXawbgaDuD2ANxbH6tsl2', title: 'Shelter', artist: 'Floating Basket' },
        { uri: 'spotify:track:0XXWjwdIT7rk4eaUIoxTRc', title: 'Tidals', artist: 'Big Baz' },
        { uri: 'spotify:track:3QcL5t2oQMlQwPAc79FHD5', title: 'Nightingale', artist: 'burdee' },
        { uri: 'spotify:track:3xP7lWTHXSqR7hSprSjlIi', title: "merrihew's", artist: 'le gronk' },
        { uri: 'spotify:track:0Txm2gWXeMUQ7pJDsNP4SP', title: 'hoodies on', artist: 'general groove' },
        { uri: 'spotify:track:1gDx6F3vChELxpNxAyj5iP', title: 'Mistral', artist: 'Billy Scarwet' },
        { uri: 'spotify:track:49jQBja44SHATWz77M9Res', title: 'My Secret Hideout', artist: 'Samuraj' },
        { uri: 'spotify:track:6pT81M71DNyBesly4Of5PD', title: 'flip phone', artist: 'mr. regular' },
        { uri: 'spotify:track:43O1WcRdE7wMnoSjEh1vAP', title: 'Before We Go', artist: 'Second Cup' },
        { uri: 'spotify:track:6pt6jPxEdbqLQAXVGMVBik', title: 'December Stories', artist: 'Ptr., b4dawn' },
        { uri: 'spotify:track:2zEbvOblPwsHVgO4SXniae', title: 'Reminisce', artist: 'Hoogway' },
        { uri: 'spotify:track:1eXkbnUF3eombWn9bylzdN', title: 'Everything', artist: 'tatsuo' },
        { uri: 'spotify:track:3pXmhEUitwrYfsbVjgQcPx', title: 'Kawa', artist: 'TimberRidge' },
        { uri: 'spotify:track:5f9AzKkdFz80bDE3bf4X36', title: 'small changes', artist: 'Lenny Loops, Notation' },
        { uri: 'spotify:track:4wdQqzOiebjJeg8dXczVlJ', title: 'cooked', artist: 'CradleBloom' },
      ],
      playlist: 'spotify:playlist:37i9dQZF1DWWQRwui0ExPn', // Spotify's "lofi beats"; used if tracks is empty
    },
    autostartOnFirstClick: true,
  },
  admin: {
    // The owner's private admin panel at /admin/ (docs/ADMIN.md). Off: the page isn't built at all.
    // On: PUBLIC_CLERK_PUBLISHABLE_KEY and PUBLIC_ADMIN_API must be set, or the build fails.
    enabled: false,
  },
} as const;

export type Features = typeof features;

/** Names of the top-level on/off flags (everything except the `analytics`, `contact`, `music` and `admin` groups). */
export type FlagName = {
  [K in keyof Features]: Features[K] extends boolean ? K : never;
}[keyof Features];

/** True when a top-level flag is on. Components use this to render nothing when it's off. */
export function isEnabled(flag: FlagName, source: Record<FlagName, boolean> = features): boolean {
  return source[flag] === true;
}
