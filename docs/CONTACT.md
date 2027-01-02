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

For each request, the Worker runs these checks in order. They go cheapest first, so a flood of junk is turned away before it costs a KV operation, a Siteverify call or an email:

1. Accepts `POST /send` and the `OPTIONS /send` preflight only. Other paths return 404, and other methods return 405.
2. Checks the `Origin` header against `ALLOWED_ORIGINS`. Other origins get 403 with no CORS headers.
3. Checks the `Content-Type` (415) and a declared `Content-Length` (413) from the headers, before reading any of the body.
4. Reads the body as JSON, urlencoded or multipart form data. It stops reading after 16 KB, even when there's no `Content-Length`.
5. Honeypot: if the hidden `website` field is filled, it returns success and sends nothing. It isn't counted against anyone.
6. Validates the fields (below). Errors return 400 with a message per field. They aren't counted either.
7. **Per-minute limit:** 3 per 60 seconds per visitor network (`CF-Connecting-IP`; IPv6 grouped by /64), with the Workers rate-limiting binding. Over it returns 429 with `Retry-After: 60`. This costs no KV operations.
8. **Daily limits** (KV, below): 5 sent messages and 10 attempts per visitor network per UTC day, and 50 sent messages a day in total. A visitor over their limit gets 429 with `Retry-After` set to the seconds until 00:00 UTC. Over the total, everyone gets 503 and the email link.
9. Counts the attempt, then verifies the Turnstile token with Siteverify and checks that the token's hostname is one of the allowed origins' hostnames. A rejected token returns 403, and an unreachable Siteverify returns 502.
10. Takes a place in the day's total, then sends one plain-text email through the `EMAIL` binding. If sending fails, it returns 502.
11. Adds one to the visitor's sent count.

Workers invocation logs are off. On failures the Worker logs an event name and error code only (for example `{"event":"send_failed","code":"E_RECIPIENT_NOT_ALLOWED"}`), never names, addresses or message text.

## Limits and flood protection

| Limit                  | Value          | Counted                                                              | Over it                        |
| ---------------------- | -------------- | -------------------------------------------------------------------- | ------------------------------ |
| Per minute, per person | 3 per 60 s     | Valid submissions (after the honeypot and validation)                | 429 `rate_limited`, retry 60 s |
| Sent, per person       | 5 per UTC day  | Messages actually sent                                               | 429 `daily_limit`              |
| Attempts, per person   | 10 per UTC day | Submissions that reach the Turnstile check, whether or not they pass | 429 `daily_limit`              |
| Sent, everyone         | 50 per UTC day | Messages handed to Email Service                                     | 503 `unavailable`              |
| Body size              | 16 KB          | Every request                                                        | 413                            |
| Message                | 500 characters | Every request                                                        | 400                            |

"Person" means a visitor network: one IPv4 address, or one IPv6 /64 (one home or phone connection normally has a whole /64). People behind the same shared IP, such as an office, share a limit. A day is a UTC day, so it resets at 00:00 UTC (01:00 in Amsterdam in winter).

The attempt cap stops someone hammering the form with bad Turnstile tokens, and it's what bounds KV writes per person. Only successful sends count towards the 5. A failed send uses up an attempt and a place in the day's total, but not one of the 5.

**KV is eventually consistent.** A write is visible at once in the same Cloudflare location, and elsewhere within about 60 seconds. A burst of concurrent requests, or requests that land in two locations, can read a stale count, so a person may get one or two messages past the 5, and the day's total may go slightly past 50. The per-minute binding bounds that: at most 3 a minute. KV also allows only 1 write per second to the same key, so two messages sent in the same second can make one of them fail with 503. That's rare on a portfolio, and the visitor can send again.

**KV fails closed.** If KV can't be read, or a write fails before sending (for example, the free daily write quota has run out), the Worker returns 503 `unavailable` with "Please email instead" and sends nothing. The only write that may fail without blocking is the sent count after the mail has gone: that can't be undone, so the Worker logs `store_failed` and reports success. The attempt count written before it still bounds that visitor for the day.

### KV storage and privacy

Binding `CONTACT_STORE`. It holds only these keys, and all of them expire on their own:

| Key                 | Value                        | Expires  |
| ------------------- | ---------------------------- | -------- |
| `salt:<date>`       | 32 random bytes, hex         | 48 hours |
| `day:<date>:<hash>` | messages sent today (number) | 26 hours |
| `try:<date>:<hash>` | attempts today (number)      | 26 hours |
| `sent:<date>`       | messages sent by everyone    | 26 hours |

`<date>` is the UTC date. `<hash>` is HMAC-SHA256 of the visitor network key (the IPv4 address or IPv6 /64), keyed with that day's random salt. The salt is created by the first request of the day and deleted by KV after 48 hours, so a hash can't be turned back into an address, and hashes from different days can't be linked, not even by the site owner. This is the same approach as the analytics Worker. No IP address, name, email address or message text is ever written to KV. The privacy line on the contact page ("Nothing is stored") still holds for messages. If Paul wants it fully precise, it could say "Messages aren't stored."

### KV free-plan budget

Workers KV on the Free plan (checked 2027-01-02 in the Cloudflare docs): **100,000 reads and 1,000 writes a day per account**, reset at 00:00 UTC, 1 write per second per key, and 1 GB of storage. Over a limit, further operations of that type fail until the reset. The quota is shared by every Worker on the account, including the analytics Worker (PR #9), which uses up to about 250 writes a day.

| Request                                               | KV reads        | KV writes            |
| ----------------------------------------------------- | --------------- | -------------------- |
| Junk, honeypot, invalid, or over the per-minute limit | 0               | 0                    |
| Over a daily limit                                    | 3               | 0                    |
| Attempt that fails Turnstile                          | 3               | 1                    |
| Sent message                                          | 3               | 3                    |
| First request of the day in an isolate                | +1 or +2 (salt) | +1 once a day (salt) |

Worst case with normal use: 50 messages a day is 150 writes, plus attempts. Under attack, each visitor network can cost at most 10 writes a day (its attempt cap), so it takes about 75 different networks, each passing origin and validation checks, to use up the remaining ~750 writes. If that happens the form fails closed (503, email link) until 00:00 UTC, and the inbox is never flooded. Reads stay far inside 100,000: at most 3 per counted request.

### Cloudflare protection outside the Worker

Cloudflare's automatic DDoS protection already applies to `contact.paulkallarackel.com` on the free plan, with no setup. It absorbs network floods before they reach the Worker. A flood that does reach it is turned away by steps 1 to 7, which use no KV. Workers Free allows 100,000 requests a day, so a very large flood could still use that up for the day.

**Optional, later, needs Paul's OK:** one free WAF rate-limiting rule (the free plan includes one). Suggested: Security, WAF, Rate limiting rules, matching hostname `contact.paulkallarackel.com` and path `/send`, about 10 requests per 10 seconds per IP, action Block for 10 seconds. That stops floods at the edge before they count as Worker requests. It's a change to the Cloudflare account, so it isn't done here.

The code is in small pure modules (`validate.ts`, `origin.ts`, `ratelimit.ts`, `store.ts`, `turnstile.ts`, `email.ts`, `responses.ts`) plus `handler.ts`, which receives the bindings and `fetch` as arguments. Tests (`worker/test/`) run in plain Vitest with fake bindings, so they never send mail or call Cloudflare.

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
| 429    | `rate_limited`           | Over 3 a minute. `Retry-After: 60`                                            |
| 429    | `daily_limit`            | Over 5 sent or 10 attempts today. `Retry-After` is seconds to 00:00 UTC       |
| 500    | `misconfigured`          | A secret or variable is missing. Show the email link                          |
| 502    | `turnstile_unavailable`  | Siteverify didn't answer. Show the email link                                 |
| 502    | `send_failed`            | Email Service refused or failed. Show the email link                          |
| 503    | `unavailable`            | Day's total reached, or KV unavailable. Show the email link                   |

The subject line is `[<type>] from <name or email>`.

## The form on the site

`src/components/ContactForm.astro` renders the form, and `src/lib/contact-form.ts` enhances it. The endpoint and Turnstile site key come from `features.contact` in `config/features.ts`. Turnstile's script loads only on `/contact`, and only with JavaScript. Without JavaScript the form still posts to the Worker, but there's no Turnstile token, so the Worker's HTML page reports the failed check: the `mailto:` link is the no-JavaScript path, and the page says so. How each response is shown is in `src/lib/contact.ts` (`resultFromResponse`).

To try the form against a local Worker, run `npm run dev` in `worker/` and build or run the site with `PUBLIC_CONTACT_ENDPOINT=http://localhost:8787/send` (add the site's local origin to `worker/.dev.vars`). A Vercel production build fails if `PUBLIC_CONTACT_ENDPOINT` is set, or if the Turnstile site key is still a test key (`src/lib/contact-config.ts`).

## Configuration

| Name                  | Kind                 | Where                                  | Value                                                                                                                                               |
| --------------------- | -------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EMAIL`               | `send_email` binding | `wrangler.jsonc`                       | Restricted by `allowed_sender_addresses` to `no-reply@paulkallarackel.com`                                                                          |
| `CONTACT_RATE_LIMIT`  | `ratelimits` binding | `wrangler.jsonc`                       | 3 per 60 seconds, `namespace_id` `1001`                                                                                                             |
| `CONTACT_STORE`       | KV namespace binding | `wrangler.jsonc`                       | Daily limits. No `id` in the file: `wrangler deploy` creates the namespace on first deploy (or create it by hand and add its `id`)                  |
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
- **Rate limiting binding:** its docs list no separate charge or plan restriction. Limits are per Cloudflare location and approximate, and the period can only be 10 or 60 seconds, so it handles the per-minute limit only. The daily limits use KV.
- **Workers KV:** 100,000 reads and 1,000 writes a day, shared across the account. See the budget above.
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
2. Create a Turnstile widget for `portfolio.paulkallarackel.com` and `dev.portfolio.paulkallarackel.com`. The site key goes in the site: replace `features.contact.turnstileSiteKey` in `config/features.ts`, which is Cloudflare's always-pass **test** key `1x00000000000000000000AA` until then. The secret key goes in the Worker.
3. Set the secrets yourself, so the values never pass through anyone else:

   ```bash
   cd worker
   npx wrangler login
   npx wrangler secret put CONTACT_TO_EMAIL    # paste the verified inbox address
   npx wrangler secret put TURNSTILE_SECRET    # paste the Turnstile secret key
   ```

4. Deploy: `npx wrangler deploy`. On the first deploy Wrangler creates the `CONTACT_STORE` KV namespace (free) and links it. To create it by hand instead, run `npx wrangler kv namespace create CONTACT_STORE` and put the printed `id` in `wrangler.jsonc`. The `custom_domain` route creates the `contact.paulkallarackel.com` DNS record and certificate. `workers_dev` and preview URLs are off, so the Worker isn't reachable anywhere else.
5. Test from the live site. A direct request should return 403, because it has no allowed `Origin`: `curl -i -X POST https://contact.paulkallarackel.com/send`.

Spec section 14 says the Worker deploys with `wrangler deploy` on merge to `main` when `worker/` changed. That workflow isn't added yet: it needs a Cloudflare API token as a GitHub secret, which also needs the owner's approval.
