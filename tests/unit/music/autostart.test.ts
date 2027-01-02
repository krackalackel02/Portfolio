import { describe, expect, it, vi } from 'vitest';
import { armAutostart, isActivation, shouldAutostart, startPlayback } from '../../../src/music/autostart';
import type { PlaybackState, PlayerController } from '../../../src/music/spotify';

describe('isActivation', () => {
  it('accepts click and Enter only', () => {
    expect(isActivation({ type: 'click' })).toBe(true);
    expect(isActivation({ type: 'keydown', key: 'Enter' })).toBe(true);
    for (const e of [
      { type: 'keydown', key: ' ' },
      { type: 'keydown', key: 'Tab' },
      { type: 'keyup', key: 'Enter' },
      { type: 'mouseover' },
      { type: 'pointerenter' },
      { type: 'focus' },
      { type: 'load' },
    ]) {
      expect(isActivation(e), e.type).toBe(false);
    }
  });
});

describe('armAutostart', () => {
  it('fires once on the first click, not on load or hover', () => {
    const target = new EventTarget();
    const onActivate = vi.fn();
    armAutostart({ target, onActivate });
    target.dispatchEvent(new Event('load'));
    target.dispatchEvent(new Event('mouseover'));
    target.dispatchEvent(new Event('pointerenter'));
    expect(onActivate).not.toHaveBeenCalled();
    target.dispatchEvent(new Event('click'));
    target.dispatchEvent(new Event('click'));
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('fires on Enter, not on other keys', () => {
    const target = new EventTarget();
    const onActivate = vi.fn();
    armAutostart({ target, onActivate });
    target.dispatchEvent(Object.assign(new Event('keydown'), { key: 'a' }));
    expect(onActivate).not.toHaveBeenCalled();
    target.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter' }));
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('skips ignored events without disarming, and the disposer disarms', () => {
    const target = new EventTarget();
    const onActivate = vi.fn();
    let skip = true;
    const dispose = armAutostart({ target, onActivate, ignore: () => skip });
    target.dispatchEvent(new Event('click'));
    expect(onActivate).not.toHaveBeenCalled();
    dispose();
    skip = false;
    target.dispatchEvent(new Event('click'));
    expect(onActivate).not.toHaveBeenCalled();
  });
});

describe('shouldAutostart', () => {
  it('needs the flag on and no user pause', () => {
    expect(shouldAutostart({ autostartOnFirstClick: true, pausedByUser: false })).toBe(true);
    expect(shouldAutostart({ autostartOnFirstClick: false, pausedByUser: false })).toBe(false);
    expect(shouldAutostart({ autostartOnFirstClick: true, pausedByUser: true })).toBe(false);
  });
});

function fakeController(behaviour: 'plays' | 'refuses' | 'throws') {
  const listeners = new Set<(s: PlaybackState) => void>();
  const controller: PlayerController = {
    load: vi.fn(),
    play: vi.fn(() => {
      if (behaviour === 'throws') throw new Error('NotAllowedError');
      if (behaviour === 'plays')
        listeners.forEach((cb) => cb({ paused: false, buffering: false, position: 0, duration: 30 }));
    }),
    pause: vi.fn(),
    resume: vi.fn(),
    toggle: vi.fn(),
    onUpdate: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    destroy: vi.fn(),
  };
  return { controller, listeners };
}

describe('startPlayback', () => {
  it('resolves playing when the embed reports playback', async () => {
    const { controller, listeners } = fakeController('plays');
    await expect(startPlayback(controller, { setTimer: () => 0, clearTimer: () => {} })).resolves.toBe('playing');
    expect(listeners.size).toBe(0);
  });

  it('resolves paused, with no error, when playback is refused', async () => {
    const { controller } = fakeController('refuses');
    let fire: () => void = () => {};
    const p = startPlayback(controller, { setTimer: (cb) => (fire = cb), clearTimer: () => {} });
    fire();
    await expect(p).resolves.toBe('paused');
  });

  it('resolves paused when play throws', async () => {
    const { controller } = fakeController('throws');
    await expect(startPlayback(controller, { setTimer: () => 0, clearTimer: () => {} })).resolves.toBe('paused');
  });
});
