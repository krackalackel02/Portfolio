// Contact Worker entry point: contact.paulkallarackel.com/send. Logic lives in handler.ts.
import type { Env } from './env';
import { handleRequest } from './handler';

export default {
  fetch(request, env) {
    return handleRequest(request, env, { fetch: (input, init) => fetch(input, init) });
  },
} satisfies ExportedHandler<Env>;
