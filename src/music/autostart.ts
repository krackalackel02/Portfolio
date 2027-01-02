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

/** True for a click or an Enter key press, the only gestures that may start music. */
export function isActivation(event: ActivationLike): boolean {
  return event.type === 'click' || (event.type === 'keydown' && event.key === 'Enter');
}

export interface AutostartOptions {
  /** Usually `document`. Listens in the capture phase so a stopped propagation can't hide a click. */
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
  /** Called once, on the first activation. */
  onActivate: () => void;
  /** Activations to skip without disarming, such as clicks on the player's own controls. */
  ignore?: (event: Event) => boolean;
}

/**
 * Arms a one-shot listener for the first click or Enter. Returns a disposer that disarms it
 * (for example when the user starts music through the player itself).
 */
export function armAutostart({ target, onActivate, ignore }: AutostartOptions): () => void {
  let done = false;
  const handler = (event: Event) => {
    if (done || !isActivation(event as Event & ActivationLike) || ignore?.(event)) return;
    dispose();
    onActivate();
  };
  function dispose() {
    done = true;
    target.removeEventListener('click', handler, true);
    target.removeEventListener('keydown', handler, true);
  }
  target.addEventListener('click', handler, true);
  target.addEventListener('keydown', handler, true);
  return dispose;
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
