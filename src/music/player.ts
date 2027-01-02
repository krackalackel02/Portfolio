/**
 * Wires the music modules to the MusicPlayer.astro markup. All side effects (storage, the
 * Spotify API, randomness, the document) are injected, so the DOM tests run it with fakes.
 *
 * Integration contract for the rest of the site:
 * - Gig and artist pages embed the artist's music as `<script type="application/json" data-music>`
 *   holding `{ "artist": "<slug>", "title": "<artist name>", "music": { tracks, playlist } }`
 *   (`gig` is accepted in place of `artist`). It's read on start and on every `astro:page-load`,
 *   so it works with `transition:persist` and the ClientRouter.
 * - The maximised view calls `dispatchMusicEvent(document, { type: 'photo-open', artist, title, music })`
 *   with the photo's artist's music when it opens a photo.
 * Both inputs are validated (`parseMusic`), so malformed data falls back to the base music.
 */
import { armAutostart, shouldAutostart, startPlayback, type StartOptions } from './autostart';
import { isTrackEnd, shuffleOrder, trackAfter } from './rotation';
import {
  decide,
  parseMusic,
  validTracks,
  type MusicSource,
  type MusicEvent,
  type Rng,
  type Selection,
  type Trigger,
} from './select';
import {
  createPlayerController,
  loadIframeApi,
  type PlaybackState,
  type PlayerController,
  type SpotifyIframeApi,
} from './spotify';
import { getStorage, loadState, saveState, type PlayerState, type StorageLike, type ViewState } from './state';
import { toSpotifyOpenUrl } from './uri';
import { DARK_QUERY } from '../lib/theme';

export const MUSIC_EVENT = 'music:event';
export const PAGE_MUSIC_SELECTOR = 'script[type="application/json"][data-music]';

/** Accessible names and visible strings (build spec §8). */
export const STRINGS = {
  toggleCollapsed: 'Music: show player',
  toggleExpanded: 'Music player',
  play: 'Play',
  pause: 'Pause',
  next: 'Next track',
  collapse: 'Hide player',
  openInSpotify: 'Open in Spotify',
  previewNote: "Full tracks play when you're signed in to Spotify; otherwise you'll hear a 30-second preview.",
  fallback: 'Listen on Spotify',
  playlistTitle: 'Playlist',
  artistPlaylist: (artist: string) => `${artist} playlist`,
  untitledTrack: 'Untitled track',
  iframeTitle: (label: string) => `Spotify player: ${label}`,
  nowPlaying: (title: string, artist: string) =>
    artist ? `Now playing: ${title} by ${artist}` : `Now playing: ${title}`,
} as const;

/** Input types that don't bring up a keyboard, so they don't hide the player. */
const NON_TEXT_INPUTS = new Set([
  'checkbox',
  'radio',
  'submit',
  'button',
  'reset',
  'image',
  'range',
  'color',
  'file',
  'hidden',
]);

/** True for a field that takes typing (and on phones brings up the keyboard): text inputs, textarea, select. */
export function isTextEntry(target: EventTarget | null): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return false;
  if (target.matches('textarea, select')) return true;
  return target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type);
}

/** Sends a music event (a page with an artist's music opened, a photo opened) to the player. */
export function dispatchMusicEvent(target: EventTarget, event: Exclude<MusicEvent, { type: 'visit' }>): void {
  target.dispatchEvent(new CustomEvent(MUSIC_EVENT, { detail: event }));
}

export interface PlayerConfig {
  base: MusicSource;
  baseLabel: string;
  defaultView: ViewState;
  trigger: Trigger;
  autostartOnFirstClick: boolean;
}

export interface PlayerDeps {
  doc: Document;
  storage: StorageLike | null;
  loadApi: () => Promise<SpotifyIframeApi>;
  rng: Rng;
  start?: StartOptions;
  /** Minimum gap between position saves, in ms. */
  saveIntervalMs?: number;
  now?: () => number;
  /**
   * Whether the browser has `Element.prototype.moveBefore()`. With it, `transition:persist` moves
   * the player without reloading the iframe; without it, Astro falls back to `replaceWith()`,
   * which reloads the iframe and drops playback.
   */
  supportsMoveBefore?: () => boolean;
  /** Whether the site is in dark mode, for Spotify's dark embed theme. Defaults to `embedIsDark(doc)`. */
  isDark?: () => boolean;
}

/** Dark when `data-theme="dark"`, or when no theme is set and the system prefers dark. */
export function embedIsDark(doc: Document): boolean {
  const theme = doc.documentElement.getAttribute('data-theme');
  if (theme) return theme === 'dark';
  return doc.defaultView?.matchMedia?.(DARK_QUERY).matches ?? false;
}

export interface MusicPlayer {
  handle(event: MusicEvent): void;
  expand(): void;
  collapse(): void;
  togglePlay(): Promise<void>;
  next(): void;
  /** Loads the API and starts playback (what autostart calls). */
  start(): Promise<void>;
  getState(): Readonly<PlayerState & { playing: boolean; apiFailed: boolean }>;
  destroy(): void;
}

/** Reads the player's config from its data attributes. */
export function readConfig(root: HTMLElement): PlayerConfig {
  const d = root.dataset;
  return {
    base: (() => {
      try {
        return parseMusic(JSON.parse(d.base ?? '')) ?? {};
      } catch {
        return {};
      }
    })(),
    baseLabel: d.baseLabel ?? STRINGS.playlistTitle,
    defaultView: d.defaultView === 'expanded' ? 'expanded' : 'collapsed',
    trigger: d.trigger === 'site' || d.trigger === 'event' ? d.trigger : 'photo',
    autostartOnFirstClick: d.autostart !== 'false',
  };
}

export interface ArtistMusic {
  artist: string;
  title?: string;
  music?: MusicSource;
}

/** Validates an artist's music from untrusted input (page JSON, event detail). `gig` works as an alias. */
export function parseArtistMusic(value: unknown): ArtistMusic | null {
  if (typeof value !== 'object' || value === null) return null;
  const { artist, gig, title, music } = value as Record<string, unknown>;
  const key = typeof artist === 'string' ? artist : gig;
  if (typeof key !== 'string' || !key) return null;
  return { artist: key, ...(typeof title === 'string' ? { title } : {}), music: parseMusic(music) };
}

/** Parses the artist music JSON on the current page, if any. */
export function readPageMusic(doc: Document): ArtistMusic | null {
  const el = doc.querySelector(PAGE_MUSIC_SELECTOR);
  if (!el?.textContent) return null;
  try {
    return parseArtistMusic(JSON.parse(el.textContent));
  } catch {
    return null;
  }
}

function defaultSupportsMoveBefore(doc: Document): boolean {
  return typeof (doc.documentElement as Element & { moveBefore?: unknown }).moveBefore === 'function';
}

export function createMusicPlayer(root: HTMLElement, config: PlayerConfig, deps: PlayerDeps): MusicPlayer {
  const { doc, storage, rng } = deps;
  const now = deps.now ?? (() => Date.now());
  const q = <T extends Element>(name: string) => root.querySelector<T>(`[data-music-${name}]`);
  const el = {
    toggle: q<HTMLButtonElement>('toggle'),
    panel: q<HTMLElement>('panel'),
    frame: q<HTMLElement>('frame'),
    play: q<HTMLButtonElement>('play'),
    next: q<HTMLButtonElement>('next'),
    collapse: q<HTMLButtonElement>('collapse'),
    title: q<HTMLElement>('title'),
    artist: q<HTMLElement>('artist'),
    link: q<HTMLAnchorElement>('link'),
    status: q<HTMLElement>('status'),
    fallback: q<HTMLAnchorElement>('fallback'),
  };

  const state: PlayerState = loadState(storage, config.defaultView);
  const musicByArtist = new Map<string, MusicSource | undefined>();
  const titleByArtist = new Map<string, string>();
  /** Shuffled play order of the current list (an artist's, or the base music), shared by auto-advance and Next. */
  let rotation: { key: string | null; order: string[] } | null = null;
  let lastUpdate: PlaybackState | null = null;
  let controller: PlayerController | null = null;
  let controllerPromise: Promise<PlayerController | null> | null = null;
  let playing = false;
  let apiFailed = false;
  let lastSave = 0;
  let destroyed = false;
  const supportsMoveBefore = deps.supportsMoveBefore ?? (() => defaultSupportsMoveBefore(doc));
  const isDark = deps.isDark ?? (() => embedIsDark(doc));
  const cleanups: Array<() => void> = [];

  const persist = () => {
    saveState(storage, state);
    lastSave = now();
  };

  const artistName = (sel: Selection) => (sel.artist ? (titleByArtist.get(sel.artist) ?? sel.artist) : null);
  const label = (sel: Selection | null) => {
    if (!sel) return config.baseLabel;
    const name = artistName(sel);
    // A track with no title in the YAML shows the track's artist, or the page's artist name.
    if (sel.track) return sel.track.title ?? sel.track.artist ?? name ?? STRINGS.untitledTrack;
    return name ? STRINGS.artistPlaylist(name) : config.baseLabel;
  };

  /** The artist line under the title; empty when the title already fell back to the artist. */
  const byline = (sel: Selection | null) => (sel?.track?.title ? (sel.track.artist ?? '') : '');

  function renderView() {
    const expanded = state.view === 'expanded';
    root.dataset.view = state.view;
    if (el.toggle) {
      el.toggle.setAttribute('aria-expanded', String(expanded));
      el.toggle.setAttribute('aria-label', expanded ? STRINGS.toggleExpanded : STRINGS.toggleCollapsed);
    }
    if (el.panel) el.panel.hidden = !expanded;
    // Clipped, not display: none (the iframe must stay mounted), so inert keeps it out of the tab order.
    if (el.frame) el.frame.inert = !expanded;
  }

  function renderPlayback() {
    root.dataset.playing = String(playing);
    if (el.play) el.play.textContent = playing ? STRINGS.pause : STRINGS.play;
  }

  function renderTrack() {
    const sel = state.selection;
    if (el.title) el.title.textContent = label(sel);
    if (el.artist) el.artist.textContent = byline(sel);
    const href = sel ? toSpotifyOpenUrl(sel.uri) : null;
    for (const link of [el.link, el.fallback]) if (link && href) link.href = href;
    if (el.next) el.next.disabled = !upcoming();
    const iframe = el.frame?.querySelector('iframe');
    if (iframe) iframe.title = STRINGS.iframeTitle(label(sel));
  }

  /** Announces each newly loaded track once, when it actually starts playing (not on progress updates). */
  let announcePending = true;
  function announce() {
    const sel = state.selection;
    if (!announcePending || !playing || !sel) return;
    announcePending = false;
    if (el.status) el.status.textContent = STRINGS.nowPlaying(label(sel), byline(sel));
  }

  function setView(view: ViewState) {
    state.view = view;
    renderView();
    persist();
  }

  async function ensureController(): Promise<PlayerController | null> {
    if (controller) return controller;
    if (!controllerPromise) {
      controllerPromise = (async () => {
        try {
          const api = await deps.loadApi();
          if (destroyed) return null;
          const mount = doc.createElement('div');
          el.frame?.replaceChildren(mount);
          const sel = state.selection;
          if (!sel?.uri) throw new Error('Nothing to play');
          const created = await createPlayerController(api, mount, sel.uri, { dark: isDark() });
          if (destroyed) {
            created.destroy();
            return null;
          }
          controller = created;
          // The selection may have changed while the API loaded, or we're resuming a position.
          if (state.selection && (state.selection.uri !== sel.uri || state.position)) {
            controller.load(state.selection.uri, state.position ?? undefined);
          }
          cleanups.push(controller.onUpdate(onUpdate));
          apiFailed = false;
          root.dataset.api = 'ready';
          renderTrack();
          return controller;
        } catch {
          apiFailed = true;
          controllerPromise = null;
          root.dataset.api = 'failed';
          if (el.fallback) el.fallback.hidden = false;
          return null;
        }
      })();
    }
    return controllerPromise;
  }

  function onUpdate(update: PlaybackState) {
    const prev = lastUpdate;
    lastUpdate = update;
    const wasPlaying = playing;
    playing = !update.paused;
    if (playing) stopListening();
    state.position = update.position;
    if (wasPlaying !== playing) renderPlayback();
    if (wasPlaying !== playing || now() - lastSave >= (deps.saveIntervalMs ?? 5000)) persist();
    announce();
    // The track finished on its own (not a user pause): play the next one in the rotation.
    // With one track, or a playlist, there's no next and the player just stops.
    if (!state.pausedByUser && isTrackEnd(prev, update)) apply(upcoming(), true);
  }

  const musicFor = (sel: Selection | null) => (sel?.artist ? musicByArtist.get(sel.artist) : config.base);
  const upcoming = () => trackAfter(state.selection, musicFor(state.selection), rotation?.order ?? []);

  /** Starts a new shuffled rotation when a track from a different list (with known music) is loaded. */
  function syncRotation() {
    const sel = state.selection;
    if (!sel?.track || (rotation && rotation.key === sel.artist)) return;
    const music = musicFor(sel);
    if (!music) return;
    rotation = {
      key: sel.artist,
      order: shuffleOrder(
        validTracks(music).map((t) => t.uri),
        rng,
        sel.uri,
      ),
    };
  }

  /** Gesture listeners stay armed until music is actually playing; then they're removed. */
  function stopListening() {
    disarm();
    disarmResume();
  }

  let starting = false;
  async function start() {
    if (starting) return; // a tap fires pointerup, touchend and click: start once
    starting = true;
    try {
      const c = await ensureController();
      if (!c) return renderPlayback();
      const outcome = await startPlayback(c, deps.start);
      playing = outcome === 'playing';
      if (playing) {
        state.pausedByUser = false;
        stopListening();
        announce();
      }
      renderPlayback();
      persist();
    } finally {
      starting = false;
    }
  }

  async function togglePlay() {
    if (playing && controller) {
      stopListening();
      // Set first: pause() emits a paused update, which must not count as the track ending.
      state.pausedByUser = true;
      controller.pause();
      playing = false;
      renderPlayback();
      persist();
      return;
    }
    state.pausedByUser = false;
    await start();
  }

  /** Loads a selection. `autoplay` is for auto-advance, when the finished track has just paused. */
  function apply(sel: Selection | null, autoplay = false) {
    if (!sel) return;
    state.selection = sel;
    state.position = null;
    announcePending = true;
    lastUpdate = null; // the load's own updates (position back to 0) aren't a track end
    syncRotation();
    renderTrack();
    persist();
    if (controller) {
      controller.load(sel.uri);
      if (!state.pausedByUser && (playing || autoplay)) {
        controller.play();
        announce();
      }
    }
  }

  function handle(event: MusicEvent) {
    if (event.type !== 'visit') {
      musicByArtist.set(event.artist, event.music);
      if (event.title) titleByArtist.set(event.artist, event.title);
    }
    apply(decide({ trigger: config.trigger, event, current: state.selection, base: config.base, rng }));
    syncRotation(); // the artist's music may only now be known for a restored track
    renderTrack();
  }

  function next() {
    apply(upcoming());
  }

  // Autostart: the first gesture anywhere (tap, click, Enter, Space; a wheel is tried too), except
  // on the player's own controls, which act for themselves (the play button starts music, expanding
  // doesn't). It keeps listening until music actually plays, since a gesture can be refused.
  const ignorePlayer = (event: Event) => event.target instanceof Node && root.contains(event.target);
  const startIfIdle = () => {
    if (playing || state.pausedByUser) return;
    // A start is already waiting on a refused play: this gesture is a new chance, so play now
    // (the pending start sees the playing update and finishes).
    if (starting && controller) controller.play();
    else void start();
  };
  let disarm: () => void = () => {};
  let disarmResume: () => void = () => {};
  if (shouldAutostart({ autostartOnFirstClick: config.autostartOnFirstClick, pausedByUser: state.pausedByUser })) {
    disarm = armAutostart({ target: doc, ignore: ignorePlayer, onActivate: startIfIdle });
  }

  const on = <K extends keyof HTMLElementEventMap>(
    target: HTMLElement | null,
    type: K,
    fn: (e: HTMLElementEventMap[K]) => void,
  ) => {
    if (!target) return;
    target.addEventListener(type, fn);
    cleanups.push(() => target.removeEventListener(type, fn));
  };
  on(el.toggle, 'click', () => setView(state.view === 'expanded' ? 'collapsed' : 'expanded'));
  on(el.collapse, 'click', () => {
    setView('collapsed');
    el.toggle?.focus();
  });
  on(el.play, 'click', () => void togglePlay());
  on(el.next, 'click', () => next());
  on(root, 'keydown', (e) => {
    if (e.key === 'Escape' && state.view === 'expanded') {
      setView('collapsed');
      el.toggle?.focus();
    }
  });

  const onMusicEvent = (e: Event) => {
    const detail: unknown = (e as CustomEvent<unknown>).detail;
    const type = (detail as { type?: unknown } | null)?.type;
    const music = parseArtistMusic(detail);
    if (music && (type === 'page' || type === 'photo-open')) handle({ type, ...music });
  };
  const onPageLoad = () => {
    const music = readPageMusic(doc);
    if (music) handle({ type: 'page', ...music });
  };
  // When music that should be playing has stopped through no choice of the visitor (the browser
  // refused to resume it), the next click or Enter anywhere starts it again, as on the first page.
  function armResume() {
    disarmResume();
    disarmResume = armAutostart({ target: doc, ignore: ignorePlayer, onActivate: startIfIdle });
  }
  cleanups.push(() => disarmResume());

  // Without moveBefore() (Safari, Firefox), the swap re-inserted the player and the iframe reloaded:
  // the old controller is stale. Recreate it at the stored selection and position, and try to resume
  // if music was playing. Safari usually refuses play() here (no user gesture since the iframe
  // reloaded), so the player shows "play" and the next click or Enter anywhere resumes it.
  const onAfterSwap = () => {
    if (supportsMoveBefore() || !controller) return;
    const resume = playing && !state.pausedByUser;
    controller.destroy();
    controller = null;
    controllerPromise = null;
    playing = false;
    renderPlayback();
    if (resume) armResume();
    void ensureController().then((c) => {
      if (c && resume) void start();
    });
  };
  const onPageHide = () => persist();
  // Back/forward cache: the page comes back frozen, and the browser has stopped the embed's audio
  // without a playback update. Show the paused state, and resume on the next gesture if it was playing.
  const onPageShow = (e: PageTransitionEvent) => {
    if (!e.persisted || !playing) return;
    playing = false;
    renderPlayback();
    if (!state.pausedByUser) armResume();
  };
  // Small screens hide the player while a text field has focus (the keyboard is up); see the CSS.
  const onFocusIn = (e: FocusEvent) => {
    if (isTextEntry(e.target)) root.dataset.formFocus = 'true';
    else delete root.dataset.formFocus;
  };
  const onFocusOut = (e: FocusEvent) => {
    if (!isTextEntry(e.relatedTarget)) delete root.dataset.formFocus;
  };
  doc.addEventListener('focusin', onFocusIn);
  doc.addEventListener('focusout', onFocusOut);
  doc.defaultView?.addEventListener('pageshow', onPageShow);
  cleanups.push(() => {
    doc.removeEventListener('focusin', onFocusIn);
    doc.removeEventListener('focusout', onFocusOut);
    doc.defaultView?.removeEventListener('pageshow', onPageShow);
  });
  doc.addEventListener(MUSIC_EVENT, onMusicEvent);
  doc.addEventListener('astro:page-load', onPageLoad);
  doc.addEventListener('astro:after-swap', onAfterSwap);
  doc.defaultView?.addEventListener('pagehide', onPageHide);
  cleanups.push(() => {
    doc.removeEventListener(MUSIC_EVENT, onMusicEvent);
    doc.removeEventListener('astro:page-load', onPageLoad);
    doc.removeEventListener('astro:after-swap', onAfterSwap);
    doc.defaultView?.removeEventListener('pagehide', onPageHide);
  });

  // Enhance: show the controls, hide the no-JS link.
  for (const node of [el.toggle, el.play, el.next, el.collapse]) if (node) node.hidden = false;
  if (el.fallback) el.fallback.hidden = true;
  root.dataset.enhanced = 'true';
  handle({ type: 'visit' });
  // With the ClientRouter, astro:page-load also fires for this first page. That second call is a
  // no-op: decide() keeps the track when it's already by the same artist.
  onPageLoad();
  renderView();
  renderPlayback();
  renderTrack();

  return {
    handle,
    expand: () => setView('expanded'),
    collapse: () => setView('collapsed'),
    togglePlay,
    next,
    start,
    getState: () => ({ ...state, playing, apiFailed }),
    destroy() {
      destroyed = true;
      disarm();
      cleanups.forEach((fn) => fn());
      controller?.destroy();
    },
  };
}

/** Starts every player on the page once, with the real browser dependencies. */
export function initMusicPlayers(doc: Document = document): MusicPlayer[] {
  const players: MusicPlayer[] = [];
  for (const root of doc.querySelectorAll<HTMLElement>('[data-music-player]')) {
    if (root.dataset.enhanced === 'true') continue;
    const win = doc.defaultView ?? window;
    players.push(
      createMusicPlayer(root, readConfig(root), {
        doc,
        storage: getStorage(win),
        loadApi: () => loadIframeApi({ win, doc }),
        rng: Math.random,
      }),
    );
  }
  return players;
}
