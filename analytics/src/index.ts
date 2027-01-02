// Analytics Worker entry point: POST /e collects events, GET /dashboard shows them. Logic lives in handler.ts.
import type { Env } from './env';
import { handleRequest } from './handler';

export default {
  fetch(request, env) {
    return handleRequest(request, env, { fetch: (input, init) => fetch(input, init), now: () => Date.now() });
  },
} satisfies ExportedHandler<Env>;
