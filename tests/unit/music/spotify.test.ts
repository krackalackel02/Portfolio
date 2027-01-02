import { describe, expect, it, vi } from 'vitest';
import { createPlayerController, darkEmbedUrl, toPlaybackState, wrapController } from '../../../src/music/spotify';
import type { SpotifyEmbedController, SpotifyPlaybackData } from '../../../src/music/spotify';

function embedStub() {
  const updates: Array<(e: { data: SpotifyPlaybackData }) => void> = [];
  const ready: Array<() => void> = [];
  const embed = {
    loadUri: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    togglePlay: vi.fn(),
    seek: vi.fn(),
    destroy: vi.fn(),
    addListener: vi.fn((event: string, cb: never) => {
      if (event === 'playback_update') updates.push(cb);
      if (event === 'ready') ready.push(cb);
    }),
  } as unknown as SpotifyEmbedController;
  return { embed, updates, ready };
}

describe('toPlaybackState', () => {
  it('converts milliseconds to seconds', () => {
    expect(toPlaybackState({ isPaused: false, isBuffering: true, position: 1500, duration: 30000 })).toEqual({
      paused: false,
      buffering: true,
      position: 1.5,
      duration: 30,
    });
  });
});

describe('wrapController', () => {
  it('maps methods onto the embed controller', () => {
    const { embed } = embedStub();
    const c = wrapController(embed);
    c.load('spotify:track:4uLU6hMCjMI75M1A2tKUQC', 12);
    c.play();
    c.pause();
    c.destroy();
    expect(embed.loadUri).toHaveBeenCalledWith('spotify:track:4uLU6hMCjMI75M1A2tKUQC', false, 12);
    expect(embed.play).toHaveBeenCalled();
    expect(embed.pause).toHaveBeenCalled();
    expect(embed.destroy).toHaveBeenCalled();
  });

  it('forwards playback updates until unsubscribed', () => {
    const { embed, updates } = embedStub();
    const c = wrapController(embed);
    const cb = vi.fn();
    const off = c.onUpdate(cb);
    updates[0]({ data: { isPaused: false, isBuffering: false, position: 2000, duration: 4000 } });
    off();
    updates[0]({ data: { isPaused: true, isBuffering: false, position: 3000, duration: 4000 } });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith({ paused: false, buffering: false, position: 2, duration: 4 });
  });
});

describe('createPlayerController', () => {
  it('resolves once the embed is ready', async () => {
    const { embed, ready } = embedStub();
    const api = { createController: vi.fn((_el, _opts, cb) => cb(embed)) };
    const element = {} as HTMLElement;
    const p = createPlayerController(api, element, 'spotify:playlist:37i9dQZF1DWWQRwui0ExPn');
    expect(api.createController).toHaveBeenCalledWith(
      element,
      expect.objectContaining({ uri: 'spotify:playlist:37i9dQZF1DWWQRwui0ExPn' }),
      expect.any(Function),
    );
    ready[0]();
    const c = await p;
    c.play();
    expect(embed.play).toHaveBeenCalled();
  });

  it('uses the dark embed theme when the site is dark, for the first item and later loads', async () => {
    const { embed, ready } = embedStub();
    const api = { createController: vi.fn((_el, _opts, cb) => cb(embed)) };
    let dark = true;
    const p = createPlayerController(api, {} as HTMLElement, 'spotify:track:6lo9RZlnRcTkCRulpVcxdu', () => dark);
    expect(api.createController.mock.calls[0][1]).toEqual({
      uri: 'spotify:track:6lo9RZlnRcTkCRulpVcxdu',
      url: 'https://open.spotify.com/track/6lo9RZlnRcTkCRulpVcxdu?theme=0',
      width: '100%',
      height: 80,
    });
    ready[0]();
    const c = await p;
    c.load('spotify:track:2zEbvOblPwsHVgO4SXniae', 3);
    expect(embed.loadUri).toHaveBeenLastCalledWith('spotify:track:2zEbvOblPwsHVgO4SXniae', false, 3, 'dark');
    dark = false; // a theme switch applies from the next load
    c.load('spotify:track:2zEbvOblPwsHVgO4SXniae');
    expect(embed.loadUri).toHaveBeenLastCalledWith('spotify:track:2zEbvOblPwsHVgO4SXniae', false, undefined);
  });

  it('passes no url in light mode', () => {
    const { embed } = embedStub();
    const api = { createController: vi.fn((_el, _opts, cb) => cb(embed)) };
    void createPlayerController(api, {} as HTMLElement, 'spotify:track:6lo9RZlnRcTkCRulpVcxdu', () => false);
    expect(api.createController.mock.calls[0][1]).not.toHaveProperty('url');
    expect(darkEmbedUrl('nope')).toBeNull();
  });
});
