import { describe, expect, it, vi } from 'vitest';
import { CLAIM_EVENT, installPopStateGuard } from '../../src/lib/history-guard';

describe('installPopStateGuard', () => {
  it('stops a claimed popstate before later listeners, and lets others through', () => {
    installPopStateGuard(window);
    installPopStateGuard(window); // idempotent: one listener
    const claims = vi.fn();
    const router = vi.fn();
    let claim = true;
    const onClaim = (e: Event) => {
      claims((e as CustomEvent).detail);
      if (claim) e.preventDefault();
    };
    document.addEventListener(CLAIM_EVENT, onClaim);
    window.addEventListener('popstate', router);
    try {
      window.dispatchEvent(new PopStateEvent('popstate', { state: { index: 1 } }));
      expect(claims).toHaveBeenCalledTimes(1);
      expect(claims).toHaveBeenCalledWith({ state: { index: 1 } });
      expect(router).not.toHaveBeenCalled();
      claim = false;
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
      expect(claims).toHaveBeenCalledTimes(2);
      expect(router).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener(CLAIM_EVENT, onClaim);
      window.removeEventListener('popstate', router);
    }
  });
});
