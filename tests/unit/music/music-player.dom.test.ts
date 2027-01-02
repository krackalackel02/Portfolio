import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { getAllByRole, getByRole, queryByRole } from '@testing-library/dom';
import MusicPlayer from '../../../src/components/MusicPlayer.astro';
import { features } from '../../../config/features';
import { musicEnabled } from '../../../src/music/config';
import {
  PAGE_MUSIC_SELECTOR,
  STRINGS,
  createMusicPlayer,
  dispatchMusicEvent,
  embedIsDark,
  isTextEntry,
  initMusicPlayers,
  readConfig,
  readPageMusic,
  type MusicPlayer as Player,
} from '../../../src/music/player';
import type { MusicSource } from '../../../src/music/select';
import { loadIframeApi, type SpotifyIframeApi } from '../../../src/music/spotify';
import { STORAGE_KEY, serializeState, type PlayerState, type StorageLike } from '../../../src/music/state';
import { createFakeApi, memoryStorage, type FakeApi, type FakeEmbed } from '../../../src/music/testing';

const BASE_PL = 'spotify:playlist:37i9dQZF1DWWQRwui0ExPn';
const t = (n: number) => ({ uri: `spotify:track:${String(n).padStart(22, 'a')}`, title: `Song ${n}`, artist: 'Band' });
const lofi = (n: number) => ({
  uri: `spotify:track:${String(n).padStart(22, 'b')}`,
  title: `Lofi ${n}`,
  artist: 'Beats',
});
const TEST_BASE: MusicSource = { tracks: [lofi(1), lofi(2), lofi(3)], playlist: BASE_PL };
const axeOptions = { rules: { 'color-contrast': { enabled: false } } };

let container: AstroContainer;
let players: Player[] = [];

beforeAll(async () => {
  container = await AstroContainer.create();
});

afterEach(() => {
  players.forEach((p) => p.destroy());
  players = [];
  document.body.innerHTML = '';
  vi.useRealTimers();
});

async function render(props: Record<string, unknown> = {}): Promise<HTMLElement> {
  const html = await container.renderToString(MusicPlayer, { props: { enabled: true, base: TEST_BASE, ...props } });
  document.body.innerHTML = `<main><h1>Page</h1><button id="elsewhere">Other</button></main>${html}`;
  return document.querySelector<HTMLElement>('[data-music-player]')!;
}

interface SetupOptions {
  props?: Record<string, unknown>;
  storage?: StorageLike;
  api?: FakeApi;
  loadApi?: () => Promise<SpotifyIframeApi>;
  supportsMoveBefore?: boolean;
}

async function setup(opts: SetupOptions = {}) {
  const root = await render(opts.props);
  const api = opts.api ?? createFakeApi();
  const storage = opts.storage ?? memoryStorage();
  const loadApi = vi.fn(opts.loadApi ?? (() => Promise.resolve(api)));
  let fireTimeout: () => void = () => {};
  const player = createMusicPlayer(root, readConfig(root), {
    doc: document,
    storage,
    loadApi,
    rng: () => 0,
    start: { setTimer: (cb) => (fireTimeout = cb), clearTimer: () => {} },
    supportsMoveBefore: () => opts.supportsMoveBefore ?? true,
  });
  players.push(player);
  return { root, api, storage, loadApi, player, refuse: () => fireTimeout() };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const toggle = () => document.querySelector<HTMLButtonElement>('[data-music-toggle]')!;
const q = (root: HTMLElement, name: string) => root.querySelector<HTMLElement>(`[data-music-${name}]`)!;
const clickElsewhere = () => document.getElementById('elsewhere')!.click();
const stored = (state: PlayerState) => memoryStorage({ [STORAGE_KEY]: serializeState(state) });
const addPageMusic = (json: string) => {
  const el = document.createElement('script');
  el.type = 'application/json';
  el.setAttribute('data-music', '');
  el.textContent = json;
  document.body.append(el);
  return el;
};
const loads = (embed: FakeEmbed) => embed.calls.filter((c) => c.method === 'loadUri').map((c) => c.args[0]);

/** Plays the current track to its end: a playing update near the end, then paused at the end. */
const finish = (embed: FakeEmbed, duration = 200_000) => {
  embed.emit({ isPaused: false, position: duration - 500, duration });
  embed.emit({ isPaused: true, position: duration, duration });
};

describe('MusicPlayer flag', () => {
  it('musicEnabled reads features.music.enabled', () => {
    expect(musicEnabled(features, {})).toBe(features.music.enabled);
    expect(musicEnabled({ music: { enabled: false } }, {})).toBe(false);
    expect(musicEnabled({ music: { enabled: true } }, {})).toBe(true);
  });

  it('is off by default for now, and only the test build env turns it on', () => {
    expect(features.music.enabled).toBe(false);
    expect(musicEnabled({ music: { enabled: false } }, { TEST_MUSIC_ON: 'true' })).toBe(true);
    expect(musicEnabled({ music: { enabled: false } }, { TEST_MUSIC_ON: '1' })).toBe(false);
  });

  it('renders nothing when the flag is off', async () => {
    const html = await container.renderToString(MusicPlayer, { props: { enabled: false } });
    expect(html).not.toContain('data-music-player');
    expect(html).not.toContain('<button');
  });

  it('renders the player with the configured base music when the flag is on', async () => {
    const html = await container.renderToString(MusicPlayer, { props: { enabled: true } });
    document.body.innerHTML = html;
    const root = document.querySelector<HTMLElement>('[data-music-player]')!;
    expect(readConfig(root).base).toEqual({ tracks: features.music.base.tracks, playlist: BASE_PL });
    expect(root.dataset.baseLabel).toBe('lofi beats');
    expect(root.hasAttribute('data-astro-transition-persist')).toBe(true);
  });
});

describe('MusicPlayer markup without JavaScript', () => {
  it('shows one Spotify link and no JS-only controls, in either default state', async () => {
    for (const defaultView of ['collapsed', 'expanded']) {
      const root = await render({ defaultView });
      const links = getAllByRole(root, 'link');
      expect(links).toHaveLength(1);
      expect(links[0].textContent?.trim()).toBe(STRINGS.fallback);
      expect(links[0].getAttribute('href')).toBe('https://open.spotify.com/playlist/37i9dQZF1DWWQRwui0ExPn');
      expect(queryByRole(root, 'button')).toBeNull();
      expect(await axe(document.body, axeOptions)).toHaveNoViolations();
    }
  });
});

describe('MusicPlayer enhanced', () => {
  it('starts collapsed with the spec accessible name and the iframe out of the tab order', async () => {
    const { root } = await setup();
    const btn = getByRole(root, 'button', { name: STRINGS.toggleCollapsed });
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(q(root, 'panel').hidden).toBe(true);
    expect(q(root, 'fallback').hidden).toBe(true);
    expect(q(root, 'frame').inert).toBe(true);
    expect(await axe(document.body, axeOptions)).toHaveNoViolations();
  });

  it('expands and collapses from the keyboard, returning focus on Escape', async () => {
    const { root } = await setup();
    toggle().click();
    const btn = getByRole(root, 'button', { name: STRINGS.toggleExpanded });
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(q(root, 'frame').inert).toBe(false);
    const panel = q(root, 'panel');
    expect(panel.hidden).toBe(false);
    expect(panel.textContent).toContain(STRINGS.previewNote);
    // Play/pause sits in the always-visible bar, next to the toggle, in both states.
    expect(getByRole(root, 'button', { name: STRINGS.play })).toBe(q(root, 'play'));
    expect(getByRole(panel, 'button', { name: STRINGS.next })).toBeTruthy();
    expect(getAllByRole(root, 'link').map((a) => a.getAttribute('aria-label'))).toEqual([STRINGS.openInSpotify]);
    expect(getByRole(root, 'link', { name: STRINGS.openInSpotify }).textContent).toMatch(/^spotify/);
    expect(await axe(document.body, axeOptions)).toHaveNoViolations();

    getByRole(panel, 'button', { name: STRINGS.collapse }).focus();
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(q(root, 'frame').inert).toBe(true);
    expect(document.activeElement).toBe(toggle());
  });

  it('does not load Spotify or play on load or hover', async () => {
    const { loadApi } = await setup();
    document.body.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    document.body.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await flush();
    expect(loadApi).not.toHaveBeenCalled();
  });

  it('autostarts a random base track on the first click, and the iframe stays mounted in both states', async () => {
    const { root, api, loadApi, player } = await setup();
    expect(q(root, 'title').textContent).toBe('Lofi 1');
    clickElsewhere();
    await flush();
    expect(loadApi).toHaveBeenCalledTimes(1);
    expect(api.embeds[0].calls.map((c) => c.method)).toContain('play');
    expect(player.getState().playing).toBe(true);
    expect(root.dataset.playing).toBe('true');
    expect(q(root, 'status').textContent).toBe('Now playing: Lofi 1 by Beats');
    const iframe = root.querySelector('[data-music-frame] iframe')!;
    expect(iframe.getAttribute('title')).toBe(STRINGS.iframeTitle('Lofi 1'));
    player.expand();
    expect(root.querySelector('[data-music-frame] iframe')).toBe(iframe);
    player.collapse();
    expect(root.querySelector('[data-music-frame] iframe')).toBe(iframe);
    expect(player.getState().playing).toBe(true);
  });

  it('uses the base playlist and its label when the base has no tracks', async () => {
    const { root, player } = await setup({ props: { base: { playlist: BASE_PL } } });
    expect(player.getState().selection).toEqual({ uri: BASE_PL, artist: null, track: null });
    expect(q(root, 'title').textContent).toBe('lofi beats');
  });

  it('autostarts on Enter', async () => {
    const { loadApi } = await setup();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await flush();
    expect(loadApi).toHaveBeenCalledTimes(1);
  });

  it('shows the paused state with a Play label, no error and no announcement when playback is refused', async () => {
    const { root, refuse, player } = await setup({ api: createFakeApi({ allowPlay: false }) });
    clickElsewhere();
    await flush();
    refuse();
    await flush();
    expect(player.getState().playing).toBe(false);
    expect(q(root, 'play').textContent).toBe(STRINGS.play);
    expect(root.dataset.api).toBe('ready');
    expect(q(root, 'status').textContent).toBe('');
  });

  it('expand and collapse controls call the same controller methods', async () => {
    const { root, api, player } = await setup();
    const play = q(root, 'play');
    play.click();
    await flush();
    play.click();
    const collapsedCalls = api.embeds[0].calls.map((c) => c.method);
    player.expand();
    play.click();
    await flush();
    play.click();
    const expandedCalls = api.embeds[0].calls.map((c) => c.method).slice(collapsedCalls.length);
    expect(collapsedCalls).toEqual(['play', 'pause']);
    expect(expandedCalls).toEqual(collapsedCalls);
  });

  it('clicking the player itself does not trigger autostart, and Pause stops future autostarts', async () => {
    const { root, storage, player } = await setup();
    toggle().click();
    await flush();
    expect(player.getState().playing).toBe(false);
    q(root, 'play').click();
    await flush();
    expect(player.getState().playing).toBe(true);
    q(root, 'play').click();
    expect(player.getState().pausedByUser).toBe(true);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).pausedByUser).toBe(true);
  });

  it("switches to the photo's artist when a photo opens, announcing it once, with YAML info", async () => {
    const { root, api } = await setup();
    clickElsewhere();
    await flush();
    const music = { tracks: [t(1), t(2)] };
    dispatchMusicEvent(document, { type: 'photo-open', artist: 'band', music });
    expect(q(root, 'title').textContent).toBe('Song 1');
    expect(q(root, 'artist').textContent).toBe('Band');
    expect(q(root, 'status').textContent).toBe('Now playing: Song 1 by Band');
    expect(q(root, 'link').getAttribute('href')).toBe(`https://open.spotify.com/track/${t(1).uri.split(':')[2]}`);
    expect(root.querySelector('[data-music-frame] iframe')!.getAttribute('title')).toBe('Spotify player: Song 1');
    expect(loads(api.embeds[0])).toHaveLength(1);
    dispatchMusicEvent(document, { type: 'photo-open', artist: 'band', music });
    expect(loads(api.embeds[0])).toHaveLength(1);

    const next = q(root, 'next') as HTMLButtonElement;
    expect(next.disabled).toBe(false);
    next.click();
    expect(q(root, 'title').textContent).toBe('Song 2');
  });

  it('labels a track with no title in the YAML by its artist, without repeating it', async () => {
    const { root } = await setup();
    clickElsewhere();
    await flush();
    dispatchMusicEvent(document, {
      type: 'photo-open',
      artist: 'lumen-kid',
      title: 'Lumen Kid',
      music: { tracks: [{ uri: t(1).uri }] },
    });
    expect(q(root, 'title').textContent).toBe('Lumen Kid');
    expect(q(root, 'artist').textContent).toBe('');
    expect(q(root, 'status').textContent).toBe('Now playing: Lumen Kid');
  });

  it('does not announce a track change while paused', async () => {
    const { root } = await setup();
    dispatchMusicEvent(document, { type: 'photo-open', artist: 'band', music: { tracks: [t(1)] } });
    expect(q(root, 'title').textContent).toBe('Song 1');
    expect(q(root, 'status').textContent).toBe('');
  });

  it('uses the artist name in the iframe title for an artist playlist', async () => {
    const { root } = await setup();
    clickElsewhere();
    await flush();
    dispatchMusicEvent(document, {
      type: 'photo-open',
      artist: 'lumen-kid',
      title: 'Lumen Kid',
      music: { playlist: 'spotify:playlist:0000000000000000000000' },
    });
    expect(root.querySelector('[data-music-frame] iframe')!.getAttribute('title')).toBe(
      'Spotify player: Lumen Kid playlist',
    );
  });

  it.each([
    ['tracks is a string', { tracks: 'abc' }],
    ['tracks holds null', { tracks: [null] }],
    ['a track has a numeric uri', { tracks: [{ uri: 1 }] }],
    ['music is a number', 7],
  ])('falls back to the base music without throwing when %s', async (_name, music) => {
    const { player } = await setup({ props: { trigger: 'photo' } });
    expect(() =>
      document.dispatchEvent(new CustomEvent('music:event', { detail: { type: 'photo-open', artist: 'x', music } })),
    ).not.toThrow();
    expect(player.getState().selection?.artist).toBeNull();
    expect(player.getState().selection?.uri).toBe(lofi(1).uri);
  });

  it('ignores events with no artist or an unknown type', async () => {
    const { player } = await setup();
    for (const detail of [
      null,
      'x',
      { type: 'photo-open' },
      { type: 'other', artist: 'a', music: { tracks: [t(1)] } },
    ]) {
      document.dispatchEvent(new CustomEvent('music:event', { detail }));
    }
    expect(player.getState().selection?.artist).toBeNull();
  });

  it('reads the artist music from the page on astro:page-load (trigger event)', async () => {
    const { root } = await setup({ props: { trigger: 'event' } });
    const data = addPageMusic(JSON.stringify({ artist: 'band', music: { tracks: [t(3)] } }));
    expect(document.querySelector(PAGE_MUSIC_SELECTOR)).toBe(data);
    document.dispatchEvent(new Event('astro:page-load'));
    expect(q(root, 'title').textContent).toBe('Song 3');
  });

  it('accepts gig in place of artist, and ignores malformed page JSON', async () => {
    await render();
    const el = addPageMusic('{not json');
    expect(readPageMusic(document)).toBeNull();
    el.textContent = '{"gig":"g","music":{"tracks":"abc"}}';
    expect(readPageMusic(document)).toEqual({ artist: 'g', music: { tracks: [] } });
    el.textContent = '{"music":{}}';
    expect(readPageMusic(document)).toBeNull();
  });

  it('applies stored state and falls back on invalid values', async () => {
    const { root, loadApi, player } = await setup({
      storage: stored({
        view: 'expanded',
        pausedByUser: true,
        selection: { uri: t(1).uri, artist: 'band', track: t(1) },
        position: 10,
      }),
    });
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(q(root, 'title').textContent).toBe('Song 1');
    clickElsewhere();
    await flush();
    expect(loadApi).not.toHaveBeenCalled(); // paused by user: no autostart
    player.destroy();

    await setup({ storage: memoryStorage({ [STORAGE_KEY]: '{"v":2,"view":"sideways"}' }) });
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('resumes a stored position when playback starts', async () => {
    const { api } = await setup({
      storage: stored({
        view: 'collapsed',
        pausedByUser: false,
        selection: { uri: t(1).uri, artist: 'band', track: t(1) },
        position: 42,
      }),
    });
    clickElsewhere();
    await flush();
    expect(api.embeds[0].calls[0]).toEqual({ method: 'loadUri', args: [t(1).uri, false, 42] });
  });

  it('saves the position on pagehide', async () => {
    const { api, storage } = await setup();
    clickElsewhere();
    await flush();
    api.embeds[0].emit({ position: 12_000 });
    window.dispatchEvent(new Event('pagehide'));
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).position).toBe(12);
  });

  it('shows the Spotify link when the IFrame API fails to load', async () => {
    const { root } = await setup({ loadApi: () => Promise.reject(new Error('blocked')) });
    clickElsewhere();
    await flush();
    expect(root.dataset.api).toBe('failed');
    expect(q(root, 'fallback').hidden).toBe(false);
    expect(q(root, 'play').textContent).toBe(STRINGS.play);
  });

  it('destroys a controller that arrives after the player was destroyed', async () => {
    const api = createFakeApi();
    let release: (value: FakeApi) => void = () => {};
    const { player } = await setup({
      loadApi: () => new Promise<FakeApi>((resolve) => (release = resolve)),
    });
    clickElsewhere();
    player.destroy();
    release(api);
    await flush();
    expect(api.embeds).toHaveLength(0);
  });
});

describe('track rotation', () => {
  const three = { tracks: [t(1), t(2), t(3)] };

  async function playingArtist(music: MusicSource) {
    const ctx = await setup();
    clickElsewhere();
    await flush();
    dispatchMusicEvent(document, { type: 'photo-open', artist: 'band', music });
    return { ...ctx, embed: ctx.api.embeds[0] };
  }

  it("plays the next track in the artist's shuffled order when one finishes, and wraps around", async () => {
    const { root, embed, player } = await playingArtist(three);
    expect(q(root, 'title').textContent).toBe('Song 1');
    finish(embed);
    expect(q(root, 'title').textContent).toBe('Song 2');
    expect(embed.calls.at(-1)?.method).toBe('play');
    expect(q(root, 'status').textContent).toBe('Now playing: Song 2 by Band');
    finish(embed);
    expect(q(root, 'title').textContent).toBe('Song 3');
    finish(embed);
    expect(q(root, 'title').textContent).toBe('Song 1');
    expect(loads(embed)).toEqual([t(1).uri, t(2).uri, t(3).uri, t(1).uri]);
    expect(player.getState().playing).toBe(true);
  });

  it('rotates through the base lofi tracks the same way', async () => {
    const { root, api } = await setup();
    clickElsewhere();
    await flush();
    finish(api.embeds[0]);
    expect(q(root, 'title').textContent).toBe('Lofi 2');
    q(root, 'next').click();
    expect(q(root, 'title').textContent).toBe('Lofi 3');
    finish(api.embeds[0]);
    expect(q(root, 'title').textContent).toBe('Lofi 1');
  });

  it('does not advance when the user pauses', async () => {
    const { root, embed } = await playingArtist(three);
    embed.emit({ isPaused: false, position: 199_500, duration: 200_000 });
    q(root, 'play').click(); // user pause, even in the last second
    expect(q(root, 'title').textContent).toBe('Song 1');
    expect(loads(embed)).toEqual([t(1).uri]);
  });

  it('treats a mid-track pause from the embed as not an end', async () => {
    const { root, embed } = await playingArtist(three);
    embed.emit({ isPaused: false, position: 60_000, duration: 200_000 });
    embed.emit({ isPaused: true, position: 60_000, duration: 200_000 });
    expect(q(root, 'title').textContent).toBe('Song 1');
  });

  it('counts the 30-second preview ending for signed-out visitors', async () => {
    const { root, embed } = await playingArtist(three);
    embed.emit({ isPaused: false, position: 29_700, duration: 200_000 });
    embed.emit({ isPaused: true, position: 30_000, duration: 200_000 });
    expect(q(root, 'title').textContent).toBe('Song 2');
  });

  it('stops after a single-track list finishes', async () => {
    const { root, embed, player } = await playingArtist({ tracks: [t(1)] });
    expect((q(root, 'next') as HTMLButtonElement).disabled).toBe(true);
    finish(embed);
    expect(loads(embed)).toEqual([t(1).uri]);
    expect(player.getState().playing).toBe(false);
    expect(q(root, 'play').textContent).toBe(STRINGS.play);
  });

  it('keeps Next in the same order as auto-advance', async () => {
    const { root, embed } = await playingArtist(three);
    q(root, 'next').click();
    expect(q(root, 'title').textContent).toBe('Song 2');
    finish(embed);
    expect(q(root, 'title').textContent).toBe('Song 3');
    q(root, 'next').click();
    expect(q(root, 'title').textContent).toBe('Song 1');
  });
});

describe('view-transition swaps', () => {
  it('keeps the controller when the browser supports moveBefore()', async () => {
    const { api } = await setup({ supportsMoveBefore: true });
    clickElsewhere();
    await flush();
    document.dispatchEvent(new Event('astro:after-swap'));
    await flush();
    expect(api.embeds).toHaveLength(1);
  });

  it('recreates the embed at the saved position and resumes when the iframe was reloaded', async () => {
    const { root, api, player } = await setup({ supportsMoveBefore: false });
    clickElsewhere();
    await flush();
    dispatchMusicEvent(document, { type: 'photo-open', artist: 'band', music: { tracks: [t(1)] } });
    api.embeds[0].emit({ position: 30_000, duration: 0 });
    document.dispatchEvent(new Event('astro:after-swap'));
    expect(player.getState().playing).toBe(false);
    expect(root.dataset.playing).toBe('false');
    await flush();
    await flush();
    expect(api.embeds).toHaveLength(2);
    expect(api.embeds[0].calls.at(-1)?.method).toBe('destroy');
    expect(api.embeds[1].calls[0]).toEqual({ method: 'loadUri', args: [t(1).uri, false, 30] });
    expect(api.embeds[1].calls.map((c) => c.method)).toContain('play');
    expect(player.getState().playing).toBe(true);
  });

  it('does not resume after a reload when the user had paused', async () => {
    const { root, api } = await setup({ supportsMoveBefore: false });
    q(root, 'play').click();
    await flush();
    q(root, 'play').click();
    document.dispatchEvent(new Event('astro:after-swap'));
    await flush();
    await flush();
    expect(api.embeds).toHaveLength(2);
    expect(api.embeds[1].calls.map((c) => c.method)).not.toContain('play');
  });
});

describe('initMusicPlayers', () => {
  it('enhances each player only once', async () => {
    await render();
    const first = initMusicPlayers(document);
    players.push(...first);
    expect(first).toHaveLength(1);
    expect(initMusicPlayers(document)).toHaveLength(0);
  });
});

describe('loadIframeApi', () => {
  // A stub window per test, so the module's per-window cache isn't shared between tests.
  const stubWin = () => ({ setTimeout, clearTimeout }) as unknown as Window;

  afterEach(() => {
    document.head.querySelectorAll('script').forEach((s) => s.remove());
  });

  it('injects the script once and resolves with the API', async () => {
    const win = stubWin();
    const api = createFakeApi();
    const p1 = loadIframeApi({ win, doc: document, src: 'https://example.invalid/api.js' });
    const p2 = loadIframeApi({ win, doc: document, src: 'https://example.invalid/api.js' });
    expect(p1).toBe(p2);
    expect(document.head.querySelectorAll('script')).toHaveLength(1);
    win.onSpotifyIframeApiReady!(api);
    await expect(p1).resolves.toBe(api);
  });

  it('rejects on script error and can retry', async () => {
    const win = stubWin();
    const p = loadIframeApi({ win, doc: document, src: 'https://example.invalid/api.js' });
    document.head.querySelector('script')!.dispatchEvent(new Event('error'));
    await expect(p).rejects.toThrow('failed to load');
    expect(document.head.querySelector('script')).toBeNull();
    const retry = loadIframeApi({ win, doc: document, timeoutMs: 1, src: 'https://example.invalid/api.js' });
    expect(retry).not.toBe(p);
    await expect(retry).rejects.toThrow('timed out');
  });

  it('rejects on timeout', async () => {
    vi.useFakeTimers();
    const win = stubWin();
    const p = loadIframeApi({ win, doc: document, timeoutMs: 100, src: 'https://example.invalid/api.js' });
    vi.advanceTimersByTime(100);
    await expect(p).rejects.toThrow('timed out');
  });
});

describe('embedIsDark', () => {
  afterEach(() => document.documentElement.removeAttribute('data-theme'));

  it('follows data-theme, then the system setting', () => {
    document.documentElement.setAttribute('data-theme', 'dark');
    expect(embedIsDark(document)).toBe(true);
    document.documentElement.setAttribute('data-theme', 'light');
    expect(embedIsDark(document)).toBe(false);
    document.documentElement.removeAttribute('data-theme');
    const matchMedia = vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    expect(embedIsDark(document)).toBe(true);
    matchMedia.mockRestore();
  });
});

describe('form focus', () => {
  it('isTextEntry is true for typing fields only', () => {
    const el = (html: string) => {
      const div = document.createElement('div');
      div.innerHTML = html;
      return div.firstElementChild;
    };
    for (const html of ['<input>', '<input type="email">', '<textarea></textarea>', '<select></select>']) {
      expect(isTextEntry(el(html)), html).toBe(true);
    }
    for (const html of [
      '<input type="checkbox">',
      '<input type="radio">',
      '<input type="submit">',
      '<button></button>',
    ]) {
      expect(isTextEntry(el(html)), html).toBe(false);
    }
    expect(isTextEntry(null)).toBe(false);
  });

  it('marks the player while a text field has focus, and clears it after', async () => {
    const { root } = await setup();
    const input = document.createElement('input');
    const box = document.createElement('input');
    box.type = 'checkbox';
    document.body.append(input, box);
    input.focus();
    expect(root.dataset.formFocus).toBe('true');
    box.focus();
    expect(root.dataset.formFocus).toBeUndefined();
    input.focus();
    input.blur();
    expect(root.dataset.formFocus).toBeUndefined();
  });
});

describe('resume after a swap that reloaded the embed', () => {
  it('shows the paused state and resumes on the next gesture when play is refused', async () => {
    const options = { allowPlay: true };
    const api = createFakeApi(options); // reads allowPlay when each embed is created
    const { root, player, refuse } = await setup({ api, supportsMoveBefore: false });
    clickElsewhere();
    await flush();
    expect(player.getState().playing).toBe(true);
    options.allowPlay = false; // the reloaded embed refuses play() until the next gesture
    document.dispatchEvent(new Event('astro:after-swap'));
    await flush();
    refuse();
    await flush();
    expect(player.getState().playing).toBe(false);
    expect(q(root, 'play').textContent).toBe(STRINGS.play);
    expect(api.embeds).toHaveLength(2);
    api.embeds[1].allowPlay = true;
    clickElsewhere();
    await flush();
    expect(player.getState().playing).toBe(true);
  });

  it('a bfcache restore shows the paused state', async () => {
    const { root, player } = await setup();
    clickElsewhere();
    await flush();
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    expect(player.getState().playing).toBe(false);
    expect(root.dataset.playing).toBe('false');
  });
});

describe('autostart keeps listening until music plays', () => {
  it('a refused first gesture leaves it armed; the next one starts it; then it stops listening', async () => {
    const { api, player, refuse, loadApi } = await setup({ api: createFakeApi({ allowPlay: false }) });
    clickElsewhere();
    await flush();
    refuse();
    await flush();
    expect(player.getState().playing).toBe(false);
    api.embeds[0].allowPlay = true;
    clickElsewhere();
    await flush();
    expect(player.getState().playing).toBe(true);
    const plays = api.embeds[0].calls.filter((c) => c.method === 'play').length;
    clickElsewhere();
    await flush();
    expect(api.embeds[0].calls.filter((c) => c.method === 'play')).toHaveLength(plays);
    expect(loadApi).toHaveBeenCalledTimes(1);
  });
});
