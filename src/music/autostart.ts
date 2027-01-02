/**
 * Autostart policy (build spec §8): the first click or Enter press anywhere starts playback.
 * Never on page load, never on hover or focus. If the browser or Spotify refuses, the player
 * shows its paused state ("Play") with no error.
 */
import type { PlaybackState, PlayerController } from './spotify';

/** The parts of an event the policy looks at. */
export interface ActivationLike {
  type: string;
  key?: string;
}

/**
 * Gestures that may start music. Browsers only unlock audio for trusted user activation: a tap or
 * click (`pointerup`, `touchend`, `click`) or a key press. `pointerdown` and `touchstart` don't count
 * on touch screens, so they aren't used. `wheel` is a best effort: it isn't activation, so the play
 * is usually refused, and listening simply continues.
 */
export const ACTIVATION_EVENTS = ['pointerup', 'touchend', 'click', 'keydown', 'wheel'] as const;

/** True for a gesture that may start music: a tap, click, Enter or Space, or a wheel scroll. */
export function isActivation(event: ActivationLike): boolean {
  if (event.type === 'keydown') return event.key === 'Enter' || event.key === ' ';
  return (ACTIVATION_EVENTS as readonly string[]).includes(event.type);
}

export interface AutostartOptions {
  /** Usually `document`. Listens in the capture phase so a stopped propagation can't hide a gesture. */
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
  /** Called on every gesture until disarmed: the caller disarms once music is actually playing. */
  onActivate: () => void;
  /** Activations to skip, such as clicks on the player's own controls. */
  ignore?: (event: Event) => boolean;
}

/**
 * Arms listeners for gestures (capture phase; `wheel` passive). They stay armed until the returned
 * disposer is called, because a gesture can be refused (a wheel, or Safari after an iframe reload);
 * the caller disarms once playback has actually started. Synthetic events can't help: browsers
 * ignore untrusted events for audio, so a "fake click" on load would never unlock it.
 */
export function armAutostart({ target, onActivate, ignore }: AutostartOptions): () => void {
  let done = false;
  const handler = (event: Event) => {
    if (done || !isActivation(event as Event & ActivationLike) || ignore?.(event)) return;
    onActivate();
  };
  const options = (type: string) => (type === 'wheel' ? { capture: true, passive: true } : true);
  for (const type of ACTIVATION_EVENTS) target.addEventListener(type, handler, options(type));
  return () => {
    done = true;
    for (const type of ACTIVATION_EVENTS) target.removeEventListener(type, handler, options(type));
  };
}

/** Whether to arm autostart on this page. */
export function shouldAutostart(opts: { autostartOnFirstClick: boolean; pausedByUser: boolean }): boolean {
  return opts.autostartOnFirstClick && !opts.pausedByUser;
}

export type PlayOutcome = 'playing' | 'paused';

export interface StartOptions {
  /** How long to wait for a `playing` update before treating the play as refused. Default 4s. */
  timeoutMs?: number;
  setTimer?: (cb: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

/**
 * Calls `play()` and resolves 'playing' once the embed reports it is playing, or 'paused' if it
 * throws or nothing plays before the timeout (autoplay refused, not signed in, offline).
 * Never rejects, so the caller can't surface an error.
 */
export function startPlayback(controller: PlayerController, options: StartOptions = {}): Promise<PlayOutcome> {
  const setTimer = options.setTimer ?? ((cb, ms) => setTimeout(cb, ms));
  const clearTimer = options.clearTimer ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));
  return new Promise((resolve) => {
    let settled = false;
    const finish = (outcome: PlayOutcome) => {
      if (settled) return;
      settled = true;
      unsubscribe();
      clearTimer(timer);
      resolve(outcome);
    };
    const unsubscribe = controller.onUpdate((state: PlaybackState) => {
      if (!state.paused) finish('playing');
    });
    // Declared after `finish`, which only runs once play() is called below.
    const timer = setTimer(() => finish('paused'), options.timeoutMs ?? 4000);
    try {
      controller.play();
    } catch {
      finish('paused');
    }
  });
}
