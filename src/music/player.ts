/**
 * Wires the music modules to the MusicPlayer.astro markup. All side effects (storage, the
 * Spotify API, randomness, the document) are injected, so the DOM tests run it with fakes.
 *
 * Integration contract for the rest of the site:
 * - Gig pages embed their music as `<script type="application/json" data-music-gig>` holding
 *   `{ "gig": "<slug>", "music": { tracks, playlist } }`. It's read on start and on every
 *   `astro:page-load`, so it works with `transition:persist` and the ClientRouter.
 * - The maximised view calls `dispatchMusicEvent(document, { type: 'photo-open', gig, music })`
 *   when it opens a photo.
 */
import { armAutostart, shouldAutostart, startPlayback, type StartOptions } from './autostart';
import {
  canSkip,
  decide,
  nextSelection,
  type GigMusic,
  type MusicEvent,
  type Rng,
  type Selection,
  type Trigger,
} from './select';
import { createPlayerController, loadIframeApi, type PlayerController, type SpotifyIframeApi } from './spotify';
import { getStorage, loadState, saveState, type PlayerState, type StorageLike, type ViewState } from './state';
import { toSpotifyOpenUrl } from './uri';

export const MUSIC_EVENT = 'music:event';
export const GIG_DATA_SELECTOR = 'script[type="application/json"][data-music-gig]';

/** Accessible names and visible strings (build spec §8). */
export const STRINGS = {
  toggleCollapsed: 'Music: show player',
  toggleExpanded: 'Music player',
  region: 'Music player',
  play: 'Play',
  pause: 'Pause',
  next: 'Next track',
  collapse: 'Hide player',
  openInSpotify: 'Open in Spotify',
  previewNote: "Full tracks play when you're signed in to Spotify; otherwise you'll hear a 30-second preview.",
  fallback: 'Listen on Spotify',
  playlistTitle: 'Playlist',
  iframeTitle: (label: string) => `Spotify player: ${label}`,
  nowPlaying: (title: string, artist: string) =>
    artist ? `Now playing: ${title} by ${artist}` : `Now playing: ${title}`,
} as const;

/** Sends a music event (gig page opened, photo opened) to the player. */
export function dispatchMusicEvent(target: EventTarget, event: Exclude<MusicEvent, { type: 'visit' }>): void {
  target.dispatchEvent(new CustomEvent(MUSIC_EVENT, { detail: event }));
}

export interface PlayerConfig {
  base: string;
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
    base: d.base ?? '',
    baseLabel: d.baseLabel ?? STRINGS.playlistTitle,
    defaultView: d.defaultView === 'expanded' ? 'expanded' : 'collapsed',
    trigger: d.trigger === 'site' || d.trigger === 'event' ? d.trigger : 'photo',
    autostartOnFirstClick: d.autostart !== 'false',
  };
}

function isGigData(value: unknown): value is { gig: string; music?: GigMusic } {
  return typeof value === 'object' && value !== null && typeof (value as { gig?: unknown }).gig === 'string';
}

/** Parses the gig music JSON on the current page, if any. */
export function readGigData(doc: Document): { gig: string; music?: GigMusic } | null {
  const el = doc.querySelector(GIG_DATA_SELECTOR);
  if (!el?.textContent) return null;
  try {
    const data: unknown = JSON.parse(el.textContent);
    return isGigData(data) ? data : null;
  } catch {
    return null;
  }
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
  const musicByGig = new Map<string, GigMusic | undefined>();
  let controller: PlayerController | null = null;
  let controllerPromise: Promise<PlayerController | null> | null = null;
  let playing = false;
  let apiFailed = false;
  let lastSave = 0;
  const cleanups: Array<() => void> = [];

  const persist = () => {
    state.wasPlaying = playing;
    saveState(storage, state);
    lastSave = now();
  };

  const label = (sel: Selection | null) => sel?.track?.title ?? (sel?.gig ? STRINGS.playlistTitle : config.baseLabel);

  function renderView() {
    const expanded = state.view === 'expanded';
    root.dataset.view = state.view;
    if (el.toggle) {
      el.toggle.setAttribute('aria-expanded', String(expanded));
      el.toggle.setAttribute('aria-label', expanded ? STRINGS.toggleExpanded : STRINGS.toggleCollapsed);
    }
    if (el.panel) el.panel.hidden = !expanded;
  }

  function renderPlayback() {
    root.dataset.playing = String(playing);
    if (el.play) el.play.textContent = playing ? STRINGS.pause : STRINGS.play;
  }

  function renderTrack() {
    const sel = state.selection;
    if (el.title) el.title.textContent = label(sel);
    if (el.artist) el.artist.textContent = sel?.track?.artist ?? '';
    const href = sel ? toSpotifyOpenUrl(sel.uri) : null;
    for (const link of [el.link, el.fallback]) if (link && href) link.href = href;
    if (el.next) el.next.disabled = !canSkip(sel, sel?.gig ? musicByGig.get(sel.gig) : undefined);
    const iframe = el.frame?.querySelector('iframe');
    if (iframe) iframe.title = STRINGS.iframeTitle(label(sel));
  }

  function announce() {
    const sel = state.selection;
    if (el.status && sel) el.status.textContent = STRINGS.nowPlaying(label(sel), sel.track?.artist ?? '');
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
          const mount = doc.createElement('div');
          el.frame?.replaceChildren(mount);
          const sel = state.selection;
          controller = await createPlayerController(api, mount, sel?.uri ?? config.base);
          // The selection may have changed while the API loaded, or we're resuming a position.
          if (state.selection && (state.selection.uri !== sel?.uri || state.position)) {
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

  function onUpdate(update: { paused: boolean; position: number }) {
    const wasPlaying = playing;
    playing = !update.paused;
    state.position = update.position;
    if (wasPlaying !== playing) renderPlayback();
    if (wasPlaying !== playing || now() - lastSave >= (deps.saveIntervalMs ?? 5000)) persist();
  }

  async function start() {
    const c = await ensureController();
    if (!c) return renderPlayback();
    const outcome = await startPlayback(c, deps.start);
    playing = outcome === 'playing';
    if (playing) {
      state.pausedByUser = false;
      announce();
    }
    renderPlayback();
    persist();
  }

  async function togglePlay() {
    disarm();
    if (playing && controller) {
      controller.pause();
      playing = false;
      state.pausedByUser = true;
      renderPlayback();
      persist();
      return;
    }
    state.pausedByUser = false;
    await start();
  }

  function apply(sel: Selection | null) {
    if (!sel) return;
    state.selection = sel;
    state.position = null;
    renderTrack();
    persist();
    if (controller) {
      controller.load(sel.uri);
      if (!state.pausedByUser && playing) controller.play();
      announce();
    }
  }

  function handle(event: MusicEvent) {
    if (event.type !== 'visit') musicByGig.set(event.gig, event.music);
    apply(decide({ trigger: config.trigger, event, current: state.selection, base: config.base, rng }));
    renderTrack();
  }

  function next() {
    const sel = state.selection;
    apply(nextSelection(sel, sel?.gig ? musicByGig.get(sel.gig) : undefined, rng));
  }

  // Autostart: the first click or Enter anywhere, except on the player's own controls,
  // which act for themselves (the play button starts music, expanding doesn't).
  let disarm: () => void = () => {};
  if (shouldAutostart({ autostartOnFirstClick: config.autostartOnFirstClick, pausedByUser: state.pausedByUser })) {
    disarm = armAutostart({
      target: doc,
      ignore: (event) => event.target instanceof Node && root.contains(event.target),
      onActivate: () => void start(),
    });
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
    const detail = (e as CustomEvent<MusicEvent>).detail;
    if (detail && (detail.type === 'gig-page' || detail.type === 'photo-open') && typeof detail.gig === 'string') {
      handle(detail);
    }
  };
  const onPageLoad = () => {
    const gig = readGigData(doc);
    if (gig) handle({ type: 'gig-page', ...gig });
  };
  const onPageHide = () => persist();
  doc.addEventListener(MUSIC_EVENT, onMusicEvent);
  doc.addEventListener('astro:page-load', onPageLoad);
  doc.defaultView?.addEventListener('pagehide', onPageHide);
  cleanups.push(() => {
    doc.removeEventListener(MUSIC_EVENT, onMusicEvent);
    doc.removeEventListener('astro:page-load', onPageLoad);
    doc.defaultView?.removeEventListener('pagehide', onPageHide);
  });

  // Enhance: show the controls, hide the no-JS link.
  for (const node of [el.toggle, el.play, el.next, el.collapse]) if (node) node.hidden = false;
  if (el.fallback) el.fallback.hidden = true;
  root.dataset.enhanced = 'true';
  handle({ type: 'visit' });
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
