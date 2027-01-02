// Routes requests. Bindings, fetch and the clock arrive as arguments, so tests pass fakes.
import { handleCollect, type DropReason } from './collect';
import { DASHBOARD_PATH, handleDashboard } from './dashboard';
import type { Env } from './env';

export const COLLECT_PATH = '/e';

export interface Deps {
  fetch: typeof fetch;
  now: () => number;
  onDrop?: (reason: DropReason) => void;
}

export async function handleRequest(request: Request, env: Env, deps: Deps): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname === COLLECT_PATH) return handleCollect(request, env, deps.now, deps.onDrop);
  if (pathname === DASHBOARD_PATH) return handleDashboard(request, env, { fetch: deps.fetch, now: deps.now });
  return new Response('Not found', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
