# Analytics

The site counts visits with its own small analytics service: a Cloudflare Worker at `https://stats.paulkallarackel.com` that writes to Workers Analytics Engine, plus a password-protected dashboard on the same Worker. It uses no cookies and no browser storage, and it never stores IP addresses, so the site needs no consent banner. The code is in `analytics/` (the Worker, its own npm package) and `src/lib/analytics.ts` with `src/components/Analytics.astro` (the browser side).

The footer's privacy line reads: "Visits are counted anonymously. No cookies, and your IP address is never stored."

## How it works

```
browser ──sendBeacon POST /e──▶ analytics Worker ──writeDataPoint──▶ Analytics Engine
 (events, no IDs)                 │ visit ID = HMAC(secret, UTC date | IP | UA | host)
                                  │ country/city from Cloudflare, device from the UA
you ──GET /dashboard (password)──▶ analytics Worker ──SQL API──▶ Analytics Engine
```

1. The page script sends events in small batches (at most 20, under 4 KB) with `navigator.sendBeacon`, or `fetch` with `keepalive` when the beacon is refused. It sends after two seconds, when 20 events are queued, and when the page is hidden or closed.
2. The Worker checks the `Origin` against `ALLOWED_ORIGINS`, validates every event against a fixed list (anything unknown rejects the whole batch with 400), and drops the batch, still answering 204, if:
   - the browser sends `Sec-GPC: 1` (Global Privacy Control) or `DNT: 1`;
   - the user agent looks like a bot, crawler, link preview, monitor, script or headless browser, or is empty;
   - the visit has sent more than 60 requests in a minute (rate-limiting binding keyed by visit ID).
3. It works out a **visit ID**: `HMAC-SHA256(ANALYTICS_SALT_SECRET, "YYYY-MM-DD|network|user agent|site host")`, cut to 16 hex characters. "network" is the IPv4 address, or the /64 prefix of an IPv6 address (phones rotate the rest). The IP is used only in memory for this hash and is never written, logged or sent anywhere. Because the UTC date is part of the key, IDs change at midnight UTC, so visits can't be linked across days, and there's no salt to store or rotate.
4. It adds country, city, region, continent, timezone and network owner from Cloudflare's `request.cf`, and device type, browser and OS from a small built-in user-agent parser (families only, no versions).
5. It writes one Analytics Engine data point per event.

The browser script also stays silent, sending nothing, when Global Privacy Control or Do Not Track is on, or when the browser is automated (`navigator.webdriver`, which includes the Playwright tests).

Cloudflare's Bot Management signals (`cf.botManagement`) are an Enterprise add-on, so the Worker doesn't use them. The user-agent check plus the script's `webdriver` check cover ordinary bots.

## What's collected

| Event         | Sent when                                                             | Fields                                                                                                                             |
| ------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `pageview`    | Page load, and each `astro:page-load` navigation                      | `path`; `ref` (referrer host, only when another site); `src` (`utm_source` or `ref` query value); `sw`, `sh` (screen size); `lang` |
| `photo_open`  | A photo opens in the maximised view                                   | `slug`, `file`                                                                                                                     |
| `photo_close` | The maximised view closes, another photo opens, or the page is hidden | `slug`, `file`, `dwell` (ms the photo was open, at most one hour)                                                                  |
| `download`    | The download button is used                                           | `slug`, `file`                                                                                                                     |
| `share`       | A photo is shared                                                     | `slug`, `file`, `method` (`native` or `copy`)                                                                                      |
| `filter`      | A gallery filter changes                                              | `key`, `value`                                                                                                                     |
| `music`       | The player is used                                                    | `action` (`play`, `pause`, `next`), optional `kind` (`track`, `playlist`, `album`, `artist`, `episode`, `show`)                    |
| `contact`     | The contact form gets its answer                                      | `status` (`sent` or `error`)                                                                                                       |
| `outbound`    | A link to another site is clicked                                     | `host` only                                                                                                                        |

Every event also carries the page `path` (no query string or hash) and `age` (milliseconds between the event and the send). The Worker adds the visit ID, the site host, country, city, region, continent, timezone, network owner (ISP), device type, browser and OS.

## What isn't collected

- No IP addresses, in any form that can be reversed. Only the keyed, daily-rotating hash is kept.
- No cookies, `localStorage`, `sessionStorage` or any other identifier in the browser.
- No full user-agent strings, browser versions, query strings, URL fragments or full referrer URLs (only the referrer's host).
- No latitude, longitude or postcode, even though Cloudflare provides them.
- No contact form contents, names or email addresses.
- No request logs: the Worker's invocation logs are off, because they would include IP addresses.
- Nothing from visitors with Global Privacy Control or Do Not Track on.

## Data retention

Analytics Engine keeps data for **three months**, then deletes it. Nothing else stores it. The dashboard's longest range is 90 days for that reason.

## Free-plan limits (checked 2027-01-02)

From Cloudflare's Analytics Engine [pricing](https://developers.cloudflare.com/analytics/analytics-engine/pricing/) and [limits](https://developers.cloudflare.com/analytics/analytics-engine/limits/) pages:

| Limit                               | Workers Free                      | Here                                                     |
| ----------------------------------- | --------------------------------- | -------------------------------------------------------- |
| Data points written                 | 100,000 a day                     | One per event. A typical visit is 5 to 30 events.        |
| SQL API read queries                | 10,000 a day                      | One dashboard load is 11 queries (1 for a single visit). |
| Data points per Worker invocation   | 250                               | At most 20 (one batch).                                  |
| Blobs / doubles / indexes per point | 20 / 20 / 1, blobs 16 KB in total | 17 / 4 / 1, each blob at most 200 characters.            |
| Retention                           | Three months                      |                                                          |
| Workers requests                    | 100,000 a day, 10 ms CPU each     | One per batch, plus dashboard loads.                     |

Analytics Engine is available on Workers Free with no card, and Cloudflare says it doesn't bill for it yet. Past the daily limits, writes or queries fail until 00:00 UTC; the site itself is unaffected. The rate-limiting binding has no separate charge. At very high volume Analytics Engine samples data per index (here, per visit), so the SQL weights counts by `_sample_interval`; at this site's traffic, sampling shouldn't happen.

## Data layout

One row per event in the `portfolio_analytics` dataset. `analytics/src/datapoint.ts` is the source of truth; new fields are only ever appended.

| Column    | Meaning                                                                                        |
| --------- | ---------------------------------------------------------------------------------------------- |
| `index1`  | Visit ID (also the sampling key)                                                               |
| `blob1`   | Event name                                                                                     |
| `blob2`   | Page path                                                                                      |
| `blob3`   | Photo slug                                                                                     |
| `blob4`   | Photo file                                                                                     |
| `blob5`   | Detail: referrer host, share method, filter key, music action, contact status or outbound host |
| `blob6`   | Detail 2: campaign source, filter value or music URI kind                                      |
| `blob7`   | Country code                                                                                   |
| `blob8`   | City                                                                                           |
| `blob9`   | Region                                                                                         |
| `blob10`  | Continent                                                                                      |
| `blob11`  | Timezone                                                                                       |
| `blob12`  | Device type (`mobile`, `tablet`, `desktop`, `unknown`)                                         |
| `blob13`  | Browser family                                                                                 |
| `blob14`  | OS family                                                                                      |
| `blob15`  | Language (pageviews)                                                                           |
| `blob16`  | Network owner (ISP)                                                                            |
| `blob17`  | Site host (production, dev or localhost)                                                       |
| `double1` | Photo dwell in ms (`photo_close`)                                                              |
| `double2` | Screen width (pageviews)                                                                       |
| `double3` | Screen height (pageviews)                                                                      |
| `double4` | Event time in ms since the epoch, for ordering within a visit                                  |

## The dashboard

`https://stats.paulkallarackel.com/dashboard`. The browser asks for a user name and password: any user name works, and the password is `DASHBOARD_PASSWORD`. It allows 20 requests a minute per address (keyed by a hash of the IP), so passwords can't be guessed quickly.

It shows, for the last 24 hours, 7, 30 or 90 days, and for all sites or just production or dev:

- visits and pageviews in total and by day;
- top pages;
- top photos: opens, median time open, downloads and shares;
- referrers and campaign sources;
- countries and cities;
- devices, browsers and operating systems;
- filters, music, contact sends and outbound links;
- the most common page-to-page steps, including which page visits start on;
- recent visits, each with its full ordered path (select an ID to see one visit alone, `?visit=<id>`).

A "visit" is one browser on one network on one UTC day. Someone who switches from wifi to mobile data, or visits before and after midnight UTC, counts as two visits. That's the price of not using cookies.

The page is server-rendered HTML with no JavaScript or external assets, a strict Content Security Policy, `no-store` and `noindex`. Cloudflare Access was rejected for protecting it, because Zero Trust sign-up can ask for a payment method.

## Attribute contract for the site

Later phases connect the UI with data attributes, so no component imports the analytics code. A click on (or inside) an element with `data-analytics="<event>"` sends that event, with fields read from `data-analytics-<field>` attributes. Only the fields in the table above are read.

```html
<!-- photo tile or the maximised view's open trigger -->
<button
  data-analytics="photo_open"
  data-analytics-slug="2026-11-30-concert-lumen-kid"
  data-analytics-file="DSC02597-Edit.jpg"
>
  …
</button>
<!-- close button: slug, file and dwell are filled in from the open photo -->
<button data-analytics="photo_close">Close</button>
<a href="…" download data-analytics="download" data-analytics-slug="…" data-analytics-file="…">Download</a>
<button data-analytics="share" data-analytics-slug="…" data-analytics-file="…" data-analytics-method="native">
  Share
</button>
```

Events that don't come from a click (Escape closing the maximised view, the music player, a filter changed with the keyboard, the contact form's answer) are sent with a DOM event:

```ts
document.dispatchEvent(new CustomEvent('analytics', { detail: { name: 'photo_close' } }));
document.dispatchEvent(new CustomEvent('analytics', { detail: { name: 'music', action: 'play', kind: 'track' } }));
document.dispatchEvent(new CustomEvent('analytics', { detail: { name: 'filter', key: 'artist', value: 'Lumen Kid' } }));
document.dispatchEvent(new CustomEvent('analytics', { detail: { name: 'contact', status: 'sent' } }));
```

Rules:

- `slug` is the content slug (lowercase letters, digits and hyphens). `file` is the photo's file name (letters, digits, `.`, `_`, `-`).
- `filter` keys are lowercase tokens; values are up to 60 letters, digits, spaces, `.`, `_` or `-`.
- Outbound links need nothing: any click on a link to another host is sent as `outbound` with the host only.
- Pageviews are automatic, including view-transition navigations (`astro:page-load`).
- A value the Worker doesn't accept rejects the whole batch, so stick to the formats above. The Worker's tests (`analytics/test/events.test.ts`) list what's accepted.

`Analytics.astro` goes once in the base layout, when the layout work (Phase 2) is merged. It renders nothing when `features.analytics.enabled` is false. The browser script is about 1.6 KB gzipped; a unit test fails above 2 KB.

## Configuration

| Name                    | Kind                 | Where                                  | Value                                                                             |
| ----------------------- | -------------------- | -------------------------------------- | --------------------------------------------------------------------------------- |
| `EVENTS`                | Analytics Engine     | `wrangler.jsonc`                       | Dataset `portfolio_analytics`, created on the first write                         |
| `EVENT_RATE_LIMIT`      | `ratelimits` binding | `wrangler.jsonc`                       | 60 per 60 seconds per visit ID, `namespace_id` `1002`                             |
| `DASHBOARD_RATE_LIMIT`  | `ratelimits` binding | `wrangler.jsonc`                       | 20 per 60 seconds per hashed IP, `namespace_id` `1003`                            |
| `ALLOWED_ORIGINS`       | variable             | `wrangler.jsonc` (`.dev.vars` locally) | `https://portfolio.paulkallarackel.com,https://dev.portfolio.paulkallarackel.com` |
| `ANALYTICS_DATASET`     | variable             | `wrangler.jsonc`                       | `portfolio_analytics`, used by the dashboard's SQL                                |
| `ANALYTICS_SALT_SECRET` | secret               | `wrangler secret put`                  | A long random string. Without it nothing is recorded                              |
| `DASHBOARD_PASSWORD`    | secret               | `wrangler secret put`                  | The dashboard password                                                            |
| `CF_ACCOUNT_ID`         | secret               | `wrangler secret put`                  | The 32-character Cloudflare account ID                                            |
| `CF_API_TOKEN`          | secret               | `wrangler secret put`                  | A token with only **Account, Account Analytics, Read**                            |

The site side is `features.analytics` in `config/features.ts`: `enabled` and `endpoint` (`https://stats.paulkallarackel.com/e`).

`http://localhost:4321` is allowed only in local development, through `analytics/.dev.vars`.

## Local development

```bash
cd analytics
npm ci
cp .dev.vars.example .dev.vars   # placeholder secrets and localhost in ALLOWED_ORIGINS
npm run dev                      # wrangler dev: Analytics Engine writes are simulated locally
npm run typecheck && npm test
```

The dashboard needs real `CF_ACCOUNT_ID` and `CF_API_TOKEN` values in `.dev.vars` to show data; without them it answers 502 with the SQL API error.

## Setting the secrets and deploying (owner, later)

None of this has been done yet. Each step changes the Cloudflare account, so it needs the owner's go-ahead (spec section 15). Analytics Engine and the rate-limiting binding are on the Workers Free plan and need no card.

1. Create the API token: Cloudflare dashboard, My Profile, API Tokens, Create Token, Create Custom Token. Permissions: **Account, Account Analytics, Read**. Account resources: this account only. Copy the token.
2. Set the secrets yourself, so the values never pass through anyone else:

   ```bash
   cd analytics
   npx wrangler login
   openssl rand -base64 32 | npx wrangler secret put ANALYTICS_SALT_SECRET
   npx wrangler secret put DASHBOARD_PASSWORD    # choose a long password
   npx wrangler secret put CF_ACCOUNT_ID         # from the dashboard's account home page
   npx wrangler secret put CF_API_TOKEN          # the token from step 1
   ```

3. Deploy: `npx wrangler deploy`. The `custom_domain` route creates the `stats.paulkallarackel.com` DNS record and certificate. `workers_dev` and preview URLs are off.
4. Check it: `curl -i -X POST https://stats.paulkallarackel.com/e` should return 403 (no allowed `Origin`). Then open a page on the site and, a minute later, the dashboard. The dataset appears after the first event is written.
5. Once the layout includes `<Analytics />`, the site sends events.

Changing `ANALYTICS_SALT_SECRET` splits visits in progress that day into two; nothing else is affected.
