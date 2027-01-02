// Admin API Worker entry point: admin-api.paulkallarackel.com. Logic lives in handler.ts.
import type { Env } from './env';
import { handleRequest } from './handler';

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  },
} satisfies ExportedHandler<Env>;
