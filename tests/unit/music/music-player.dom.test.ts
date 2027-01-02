import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { getByRole, queryByRole } from '@testing-library/dom';
import MusicPlayer from '../../../src/components/MusicPlayer.astro';
import { features } from '../../../config/features';
import { musicEnabled } from '../../../src/music/config';
import {
  GIG_DATA_SELECTOR,
  STRINGS,
  createMusicPlayer,
  dispatchMusicEvent,
  readConfig,
  type MusicPlayer as Player,
} from '../../../src/music/player';
import { loadIframeApi } from '../../../src/music/spotify';
import { STORAGE_KEY, memoryStorage, serializeState, type StorageLike } from '../../../src/music/state';
import { createFakeApi, type FakeApi } from '../../../src/music/testing';

const BASE = features.music.base;
const t = (n: number) => ({ uri: `spotify:track:${String(n).padStart(22, 'a')}`, title: `Song ${n}`, artist: 'Band' });
const axeOptions = { rules: { 'color-contrast': { enabled: false } } };

let container: AstroContainer;
let player: Player | null = null;

beforeAll(async () => {
  container = await AstroContainer.create();
});

afterEach(() => {
  player?.destroy();
  player = null;
  document.body.innerHTML = '';
});

async function render(props: Record<string, unknown> = {}): Promise<HTMLElement> {
  const html = await container.renderToString(MusicPlayer, { props });
  document.body.innerHTML = `<main><h1>Page</h1><button id="elsewhere">Other</button></main>${html}`;
  return document.querySelector<HTMLElement>('[data-music-player]')!;
}

async function setup(
  opts: { props?: Record<string, unknown>; storage?: StorageLike; api?: FakeApi; loadApi?: () => Promise<never> } = {},
) {
  const root = await render(opts.props);
  const api = opts.api ?? createFakeApi();
  const storage = opts.storage ?? memoryStorage();
  const loadApi = vi.fn(opts.loadApi ?? (() => Promise.resolve(api)));
  let fireTimeout: () => void = () => {};
  player = createMusicPlayer(root, readConfig(root), {
    doc: document,
    storage,
    loadApi,
    rng: () => 0,
    start: { setTimer: (cb) => (fireTimeout = cb), clearTimer: () => {} },
  });
  return { root, api, storage, loadApi, refuse: () => fireTimeout() };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const toggle = () => document.querySelector<HTMLButtonElement>('[data-music-toggle]')!;

describe('MusicPlayer flag', () => {
  it('musicEnabled reads features.music.enabled', () => {
    expect(musicEnabled()).toBe(features.music.enabled);
    expect(musicEnabled({ music: { enabled: false } })).toBe(false);
  });

  it('renders nothing when the flag is off', async () => {
    const html = await container.renderToString(MusicPlayer, { props: { enabled: false } });
    expect(html).not.toContain('data-music-player');
    expect(html).not.toContain('<button');
  });

  it('renders the player when the flag is on', async () => {
    const root = await render({ enabled: true });
    expect(root).not.toBeNull();
    expect(root.dataset.base).toBe(BASE);
    expect(root.hasAttribute('data-astro-transition-persist')).toBe(true);
  });
});

describe('MusicPlayer markup without JavaScript', () => {
  it('shows a Spotify link and hides the JS-only controls', async () => {
    const root = await render();
    expect(getByRole(root, 'link', { name: STRINGS.fallback }).getAttribute('href')).toBe(
      'https://open.spotify.com/playlist/37i9dQZF1DWWQRwui0ExPn',
    );
    expect(queryByRole(root, 'button')).toBeNull();
  });

  it('has no axe violations in either default state', async () => {
    for (const defaultView of ['collapsed', 'expanded']) {
      await render({ defaultView });
      expect(await axe(document.body, axeOptions)).toHaveNoViolations();
    }
  });
});

describe('MusicPlayer enhanced', () => {
  it('starts collapsed with the spec accessible name', async () => {
    const { root } = await setup();
    const btn = getByRole(root, 'button', { name: STRINGS.toggleCollapsed });
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(root.querySelector<HTMLElement>('[data-music-panel]')!.hidden).toBe(true);
    expect(root.querySelector<HTMLElement>('[data-music-fallback]')!.hidden).toBe(true);
    expect(await axe(document.body, axeOptions)).toHaveNoViolations();
  });

  it('expands and collapses from the keyboard, returning focus on Escape', async () => {
    const { root } = await setup();
    toggle().click();
    const btn = getByRole(root, 'button', { name: STRINGS.toggleExpanded });
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    const region = getByRole(root, 'region', { name: STRINGS.region });
    expect(region.textContent).toContain(STRINGS.previewNote);
    expect(getByRole(region, 'button', { name: STRINGS.play })).toBeTruthy();
    expect(getByRole(region, 'link', { name: STRINGS.openInSpotify })).toBeTruthy();
    expect(await axe(document.body, axeOptions)).toHaveNoViolations();

    getByRole(region, 'button', { name: STRINGS.play }).focus();
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle());
  });

  it('does not load Spotify or play on load or hover', async () => {
    const { loadApi } = await setup();
    document.body.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    document.body.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await flush();
    expect(loadApi).not.toHaveBeenCalled();
  });

  it('autostarts on the first click anywhere, and the iframe stays mounted in both states', async () => {
    const { root, api, loadApi } = await setup();
    document.getElementById('elsewhere')!.click();
    await flush();
    expect(loadApi).toHaveBeenCalledTimes(1);
    expect(api.embeds[0].calls.map((c) => c.method)).toContain('play');
    expect(player!.getState().playing).toBe(true);
    expect(root.dataset.playing).toBe('true');
    const iframe = root.querySelector('[data-music-frame] iframe')!;
    expect(iframe.getAttribute('title')).toBe(STRINGS.iframeTitle('lofi beats'));
    player!.expand();
    expect(root.querySelector('[data-music-frame] iframe')).toBe(iframe);
    player!.collapse();
    expect(root.querySelector('[data-music-frame] iframe')).toBe(iframe);
    expect(player!.getState().playing).toBe(true);
  });

  it('autostarts on Enter', async () => {
    const { loadApi } = await setup();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await flush();
    expect(loadApi).toHaveBeenCalledTimes(1);
  });

  it('shows the paused state with a Play label and no error when playback is refused', async () => {
    const { root, refuse } = await setup({ api: createFakeApi({ allowPlay: false }) });
    document.getElementById('elsewhere')!.click();
    await flush();
    refuse();
    await flush();
    expect(player!.getState().playing).toBe(false);
    expect(root.querySelector('[data-music-play]')!.textContent).toBe(STRINGS.play);
    expect(root.dataset.api).toBe('ready');
  });

  it('expand and collapse controls call the same controller methods', async () => {
    const { root, api } = await setup();
    const play = root.querySelector<HTMLButtonElement>('[data-music-play]')!;
    play.click();
    await flush();
    play.click();
    const collapsedCalls = api.embeds[0].calls.map((c) => c.method);
    player!.expand();
    play.click();
    await flush();
    play.click();
    const expandedCalls = api.embeds[0].calls.map((c) => c.method).slice(collapsedCalls.length);
    expect(collapsedCalls).toEqual(['play', 'pause']);
    expect(expandedCalls).toEqual(collapsedCalls);
  });

  it('clicking the player itself does not trigger autostart, and Pause stops future autostarts', async () => {
    const { root, storage } = await setup();
    toggle().click();
    await flush();
    expect(player!.getState().playing).toBe(false);
    const play = root.querySelector<HTMLButtonElement>('[data-music-play]')!;
    play.click();
    await flush();
    expect(player!.getState().playing).toBe(true);
    play.click();
    expect(player!.getState().pausedByUser).toBe(true);
    expect(JSON.parse((storage as ReturnType<typeof memoryStorage>).data.get(STORAGE_KEY)!).pausedByUser).toBe(true);
  });

  it('switches to the gig track when a photo opens, announcing it once, with YAML info', async () => {
    const { root, api } = await setup();
    document.getElementById('elsewhere')!.click();
    await flush();
    const music = { tracks: [t(1), t(2)] };
    dispatchMusicEvent(document, { type: 'photo-open', gig: 'gig-a', music });
    expect(root.querySelector('[data-music-title]')!.textContent).toBe('Song 1');
    expect(root.querySelector('[data-music-artist]')!.textContent).toBe('Band');
    expect(root.querySelector('[data-music-status]')!.textContent).toBe('Now playing: Song 1 by Band');
    expect(root.querySelector('[data-music-link]')!.getAttribute('href')).toBe(
      `https://open.spotify.com/track/${t(1).uri.split(':')[2]}`,
    );
    expect(root.querySelector('[data-music-frame] iframe')!.getAttribute('title')).toBe('Spotify player: Song 1');
    const loads = () => api.embeds[0].calls.filter((c) => c.method === 'loadUri');
    expect(loads()).toHaveLength(1);
    dispatchMusicEvent(document, { type: 'photo-open', gig: 'gig-a', music });
    expect(loads()).toHaveLength(1);

    const next = root.querySelector<HTMLButtonElement>('[data-music-next]')!;
    expect(next.disabled).toBe(false);
    next.click();
    expect(root.querySelector('[data-music-title]')!.textContent).toBe('Song 2');
  });

  it('reads gig music from the page on astro:page-load (trigger event)', async () => {
    const { root } = await setup({ props: { trigger: 'event' } });
    const data = document.createElement('script');
    data.type = 'application/json';
    data.setAttribute('data-music-gig', '');
    data.textContent = JSON.stringify({ gig: 'gig-b', music: { tracks: [t(3)] } });
    document.body.append(data);
    expect(document.querySelector(GIG_DATA_SELECTOR)).toBe(data);
    document.dispatchEvent(new Event('astro:page-load'));
    expect(root.querySelector('[data-music-title]')!.textContent).toBe('Song 3');
  });

  it('applies stored state and falls back on invalid values', async () => {
    const stored = memoryStorage({
      [STORAGE_KEY]: serializeState({
        view: 'expanded',
        pausedByUser: true,
        wasPlaying: false,
        selection: { uri: t(1).uri, gig: 'gig-a', track: t(1) },
        position: 10,
      }),
    });
    const { root, loadApi } = await setup({ storage: stored });
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(root.querySelector('[data-music-title]')!.textContent).toBe('Song 1');
    document.getElementById('elsewhere')!.click();
    await flush();
    expect(loadApi).not.toHaveBeenCalled(); // paused by user: no autostart
    player!.destroy();

    const invalid = memoryStorage({ [STORAGE_KEY]: '{"v":1,"view":"sideways"}' });
    await setup({ storage: invalid });
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('resumes a stored position when playback starts', async () => {
    const stored = memoryStorage({
      [STORAGE_KEY]: serializeState({
        view: 'collapsed',
        pausedByUser: false,
        wasPlaying: true,
        selection: { uri: t(1).uri, gig: 'gig-a', track: t(1) },
        position: 42,
      }),
    });
    const { api } = await setup({ storage: stored });
    document.getElementById('elsewhere')!.click();
    await flush();
    expect(api.embeds[0].calls[0]).toEqual({ method: 'loadUri', args: [t(1).uri, false, 42] });
  });

  it('shows the Spotify link when the IFrame API fails to load', async () => {
    const { root } = await setup({ loadApi: () => Promise.reject(new Error('blocked')) });
    document.getElementById('elsewhere')!.click();
    await flush();
    expect(root.dataset.api).toBe('failed');
    expect(root.querySelector<HTMLElement>('[data-music-fallback]')!.hidden).toBe(false);
    expect(root.querySelector('[data-music-play]')!.textContent).toBe(STRINGS.play);
  });
});

describe('loadIframeApi', () => {
  afterEach(() => {
    document.head.querySelectorAll('script').forEach((s) => s.remove());
    delete window.onSpotifyIframeApiReady;
  });

  it('injects the script once and resolves with the API', async () => {
    const api = createFakeApi();
    const p1 = loadIframeApi({ src: 'https://example.invalid/api.js' });
    const p2 = loadIframeApi({ src: 'https://example.invalid/api.js' });
    expect(p1).toBe(p2);
    expect(document.head.querySelectorAll('script')).toHaveLength(1);
    window.onSpotifyIframeApiReady!(api);
    await expect(p1).resolves.toBe(api);
  });
});

describe('loadIframeApi failures', () => {
  it('rejects on script error and can retry', async () => {
    const win = { setTimeout, clearTimeout } as unknown as Window;
    const p = loadIframeApi({ win, doc: document, src: 'https://example.invalid/api.js' });
    document.head.querySelector('script')!.dispatchEvent(new Event('error'));
    await expect(p).rejects.toThrow('failed to load');
    expect(document.head.querySelector('script')).toBeNull();
    expect(loadIframeApi({ win, doc: document, src: 'https://example.invalid/api.js' })).not.toBe(p);
  });

  it('rejects on timeout', async () => {
    vi.useFakeTimers();
    const win = { setTimeout, clearTimeout } as unknown as Window;
    const p = loadIframeApi({ win, doc: document, timeoutMs: 100, src: 'https://example.invalid/api.js' });
    vi.advanceTimersByTime(100);
    await expect(p).rejects.toThrow('timed out');
    vi.useRealTimers();
  });
});
