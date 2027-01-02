# Contact service

The contact form on `/contact` posts to a Cloudflare Worker at `https://contact.paulkallarackel.com/send`. The Worker is the only part of the site that sends mail, so no mail credentials exist in the repo or the browser. Its code is in `worker/`, a separate npm package.

## How it works

```
browser form ──POST /send──▶ Worker ──▶ Turnstile Siteverify
                               │
                               └──▶ Email Service (send_email binding)
                                      from no-reply@paulkallarackel.com
                                      to   CONTACT_TO_EMAIL (verified inbox)
                                      reply-to: the visitor
```

For each request, the Worker:

1. Accepts `POST /send` and the `OPTIONS /send` preflight only. Other paths return 404, and other methods return 405.
2. Checks the `Origin` header against `ALLOWED_ORIGINS`. Other origins get 403 with no CORS headers.
3. Reads the body as JSON, urlencoded or multipart form data. It stops reading after 16 KB, even when there's no `Content-Length`.
4. Honeypot: if the hidden `website` field is filled, it returns success and sends nothing.
5. Validates the fields (below). Errors return 400 with a message per field.
6. Rate limits by visitor IP (`CF-Connecting-IP`; IPv6 grouped by /64): 3 per 60 seconds. Over the limit it returns 429 with `Retry-After: 60`.
7. Verifies the Turnstile token with Siteverify and checks that the token's hostname is one of the allowed origins' hostnames. A rejected token returns 403, and an unreachable Siteverify returns 502.
8. Sends one plain-text email through the `EMAIL` binding. If sending fails, it returns 502.

Nothing is stored: there's no KV, D1 or Durable Object, and Workers invocation logs are off. On failures the Worker logs an event name and error code only (for example `{"event":"send_failed","code":"E_RECIPIENT_NOT_ALLOWED"}`), never names, addresses or message text.

The code is in small pure modules (`validate.ts`, `origin.ts`, `turnstile.ts`, `email.ts`, `responses.ts`) plus `handler.ts`, which receives the bindings and `fetch` as arguments. Tests (`worker/test/`) run in plain Vitest with fake bindings, so they never send mail or call Cloudflare.

## API contract for the form

`POST https://contact.paulkallarackel.com/send`, with `Content-Type` of `application/json`, `application/x-www-form-urlencoded` or `multipart/form-data`.

| Field                   | Required | Rules                                                                                                                                                       |
| ----------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                  | no       | Up to 100 characters. Control, zero-width and bidi characters and `< > "` are removed, and whitespace collapses to single spaces.                           |
| `email`                 | yes      | A valid printable-ASCII address, up to 254 characters. Becomes the reply-to.                                                                                |
| `type`                  | no       | `Commission`, `Print sale`, `Licence`, `Press` or `Other` (case-insensitive). The slugs `print-sale`, `print` and `license` also work. Defaults to `Other`. |
| `message`               | yes      | 1 to 500 characters after trimming. CRLF counts as one character, like the browser's `maxlength`.                                                           |
| `website`               | no       | Honeypot. Hide it from people and leave it empty.                                                                                                           |
| `cf-turnstile-response` | yes      | The Turnstile widget adds this hidden field to the form automatically.                                                                                      |

Responses are JSON, unless the request's `Accept` header includes `text/html` and not `application/json` (a form post without JavaScript). Then the Worker returns a small HTML page with the same status code and a link back to `<origin>/contact`.

```jsonc
// 200
{ "ok": true, "message": "Thanks, your message has been sent. I will reply by email." }
// errors
{ "ok": false, "error": "<code>", "message": "<sentence to show>", "fields": { "email": "…" } }
```

| Status | `error`                  | When                                                                          |
| ------ | ------------------------ | ----------------------------------------------------------------------------- |
| 200    | none (`ok: true`)        | Sent, or the honeypot was filled                                              |
| 204    | none                     | Preflight from an allowed origin                                              |
| 400    | `validation`             | Field errors, in `fields` (`name`, `email`, `type`, `message`, `turnstile`)   |
| 400    | `bad_request`            | The body couldn't be read, for example malformed JSON                         |
| 403    | `origin`                 | Origin missing or not allowed                                                 |
| 403    | `turnstile`              | Siteverify rejected the token. `fields.turnstile` is set, so reset the widget |
| 404    | `not_found`              | Any path other than `/send`                                                   |
| 405    | `method_not_allowed`     | Any method other than `POST` or `OPTIONS`                                     |
| 413    | `payload_too_large`      | Body over 16 KB                                                               |
| 415    | `unsupported_media_type` | Any other content type                                                        |
| 429    | `rate_limited`           | Over the per-IP limit. `Retry-After` is in seconds                            |
| 500    | `misconfigured`          | A secret or variable is missing. Show the email link                          |
| 502    | `turnstile_unavailable`  | Siteverify didn't answer. Show the email link                                 |
| 502    | `send_failed`            | Email Service refused or failed. Show the email link                          |

The subject line is `[<type>] from <name or email>`.

## Configuration

| Name                  | Kind                 | Where                                  | Value                                                                                                                                               |
| --------------------- | -------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EMAIL`               | `send_email` binding | `wrangler.jsonc`                       | Restricted by `allowed_sender_addresses` to `no-reply@paulkallarackel.com`                                                                          |
| `CONTACT_RATE_LIMIT`  | `ratelimits` binding | `wrangler.jsonc`                       | 3 per 60 seconds, `namespace_id` `1001`                                                                                                             |
| `ALLOWED_ORIGINS`     | variable             | `wrangler.jsonc` (`.dev.vars` locally) | `https://portfolio.paulkallarackel.com,https://dev.portfolio.paulkallarackel.com`                                                                   |
| `CONTACT_FROM_EMAIL`  | variable             | `wrangler.jsonc`                       | `no-reply@paulkallarackel.com`                                                                                                                      |
| `CONTACT_TO_EMAIL`    | secret               | `wrangler secret put`                  | The owner's verified inbox. Never commit it: the repo is public.                                                                                    |
| `TURNSTILE_SECRET`    | secret               | `wrangler secret put`                  | The Turnstile widget's secret key                                                                                                                   |
| `TURNSTILE_HOSTNAMES` | optional variable    | `.dev.vars` only                       | Hostnames a Turnstile token may come from. Defaults to the `ALLOWED_ORIGINS` hostnames. Set locally because the test keys report their own hostname |

`http://localhost:4321` is allowed only in local development, through `worker/.dev.vars`.

## Mailbox and sending setup

- **Incoming:** `hello@paulkallarackel.com` is an Email Routing address that forwards to the owner's personal inbox. The site shows it as the fallback link.
- **Verified destination:** the owner's personal inbox is added under Email Routing, Destination addresses, and confirmed from the email Cloudflare sends. `CONTACT_TO_EMAIL` must be this address.
- **Sending domain:** `paulkallarackel.com` is onboarded to Email Sending. The Worker sends from `no-reply@paulkallarackel.com`.
- **DNS records:** enabling Email Routing and Email Sending makes Cloudflare add MX, SPF (TXT) and DKIM (TXT) records to the zone, and it suggests a DMARC record. Record the exact values here after setup, copied from the dashboard or `wrangler email sending list`, not guessed.

## Free-plan limits

- **Email Sending** is on the Workers Free plan only for sending to verified destination addresses. That's all this Worker does, and those sends are free and don't count towards sending quotas. Sending to any other address would need Workers Paid. The Worker never does that: the recipient is always `CONTACT_TO_EMAIL`.
- **Rate limiting binding:** its docs list no separate charge or plan restriction. Limits are per Cloudflare location and approximate, and the period can only be 10 or 60 seconds. So the spec's "3 per hour, 30 per day" can't be expressed with it, and the Worker uses 3 per minute. A strict hourly or daily limit would need a Durable Object counter, which stores IP counts. That's a decision for the owner.
- **Workers Free:** 100,000 requests a day and 10 ms of CPU per request, far above what the form needs.
- **Turnstile:** free.

## Local development

```bash
cd worker
npm ci
cp .dev.vars.example .dev.vars   # placeholders: owner@example.com and Turnstile's always-pass test secret
npm run dev                      # wrangler dev: the email binding is simulated and logs instead of sending
npm run typecheck && npm test
```

## Setting the secrets and deploying (owner, later)

None of this has been done yet. Each step changes the Cloudflare account, so it needs the owner's go-ahead (spec section 15).

1. Verify the destination inbox in Email Routing, and onboard `paulkallarackel.com` to Email Sending (`npx wrangler email sending enable paulkallarackel.com`, or in the dashboard).
2. Create a Turnstile widget for `portfolio.paulkallarackel.com` and `dev.portfolio.paulkallarackel.com`. The site key goes in the site. The secret key goes in the Worker.
3. Set the secrets yourself, so the values never pass through anyone else:

   ```bash
   cd worker
   npx wrangler login
   npx wrangler secret put CONTACT_TO_EMAIL    # paste the verified inbox address
   npx wrangler secret put TURNSTILE_SECRET    # paste the Turnstile secret key
   ```

4. Deploy: `npx wrangler deploy`. The `custom_domain` route creates the `contact.paulkallarackel.com` DNS record and certificate. `workers_dev` and preview URLs are off, so the Worker isn't reachable anywhere else.
5. Test from the live site. A direct request should return 403, because it has no allowed `Origin`: `curl -i -X POST https://contact.paulkallarackel.com/send`.

Spec section 14 says the Worker deploys with `wrangler deploy` on merge to `main` when `worker/` changed. That workflow isn't added yet: it needs a Cloudflare API token as a GitHub secret, which also needs the owner's approval.
