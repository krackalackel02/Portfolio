# Analytics

The site counts visits with its own small analytics service: a Cloudflare Worker at `https://stats.paulkallarackel.com` that writes to Workers Analytics Engine, plus a password-protected dashboard on the same Worker. It uses no cookies and no browser storage, and it never stores IP addresses, so the site needs no consent banner. The code is in `analytics/` (the Worker, its own npm package) and `src/lib/analytics.ts` with `src/components/Analytics.astro` (the browser side).

It's **off** until the Worker is deployed: `features.analytics.enabled` is `false` in `config/features.ts`. Switch it to `true` after the setup steps at the end of this page.

The footer's privacy line reads: "Visits are counted anonymously. No cookies, and your IP address is never stored."

## How it works

```
browser ──sendBeacon POST /e──▶ analytics Worker ──writeDataPoint──▶ Analytics Engine
 (events, no IDs)                 │ visit ID = HMAC(today's random salt, network | UA | host)
                                  │ country from Cloudflare, device from the UA
                                  └─ KV: today's salt and today's write count (48-hour expiry)
you ──GET /dashboard (password)──▶ analytics Worker ──SQL API──▶ Analytics Engine
```

1. The page script sends events in small batches (at most 20, under 4 KB) with `navigator.sendBeacon`, or `fetch` with `keepalive` when the beacon is refused. It sends 10 seconds after the first queued event, when 20 are queued, and when the tab is hidden, but never more than once every 10 seconds: a send that comes sooner waits until the 10 seconds are up. Only the page closing (`pagehide`) sends straight away. So a page makes at most 6 requests a minute, plus one as it closes, inside the Worker's limit of 10.
2. The Worker checks the `Origin` against `ALLOWED_ORIGINS` and validates each event against a fixed list. An event with an unknown name, an unknown field or a bad value is skipped; the rest of the batch is kept. A batch with no valid events gets 400.
3. It drops the batch, still answering 204, if:
   - the browser sends `Sec-GPC: 1` (Global Privacy Control) or `DNT: 1`;
   - the user agent looks like a bot, crawler, link preview, monitor, script or headless browser, or is empty;
   - the visitor's network has sent more than 10 requests in a minute (see "Abuse limits");
   - today's write cap is reached (see "Abuse limits").
4. It works out the **network**: the IPv4 address, or the /64 prefix of an IPv6 address (phones rotate the rest). This and the visit ID are the only things the IP is used for, in memory, and it's never written, logged or sent anywhere.
5. It works out a **visit ID**: `HMAC-SHA256(daily salt, "visit|network|user agent|site host")`, cut to 16 hex characters. The daily salt is 32 random bytes, made by the first request of each UTC day and kept in KV for 48 hours, then deleted by KV's expiry. No fixed secret is involved. Once a day's salt is gone, nobody, including the site owner, can recompute that day's IDs or link a visitor across days.
6. It adds the country from Cloudflare's `request.cf` (nothing else from it: no city, region or coordinates), and device type, browser and OS from a small built-in user-agent parser (families only, no versions).
7. It writes one Analytics Engine data point per event.

If two requests create the day's salt at the same moment, each reads the key back after writing and uses whatever KV holds, so they agree within seconds. If KV can't be reached, that request uses a random salt that exists only in memory (its visit splits, but nothing is weakened).

The browser script also stays silent, sending nothing, when Global Privacy Control or Do Not Track is on, or when the browser is automated (`navigator.webdriver`, which includes the Playwright tests).

Cloudflare's Bot Management signals (`cf.botManagement`) are an Enterprise add-on, so the Worker doesn't use them. The user-agent check plus the script's `webdriver` check cover ordinary bots.

## Abuse limits

So that one script can't use up the account's free quotas:

- **Per network:** the Workers rate-limiting binding allows 10 requests a minute per network (IPv4 address or IPv6 /64). The key is a salted hash of the network (`net:<16 hex>`), so the binding never sees an address. A real visitor sends at most one batch every 10 seconds. People behind one shared address (an office, a festival wifi) share the limit, so on a busy shared network some events can be lost.
- **Per day:** the Worker stops writing above **50,000 data points a UTC day**, half of Analytics Engine's free 100,000. Each isolate counts its writes in memory and adds them to a `count:<date>` key in KV in steps of 200, re-reading the shared total at most once a minute. That's at most about 250 KV writes a day. The count is approximate: concurrent adds can overwrite each other, so it can undercount by a few steps. That's enough to stop abuse, which is its only job.

## What's collected

| Event         | Sent when                                                          | Fields                                                                                                                                                                                |
| ------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pageview`    | Page load, and each client-side navigation (Astro's ClientRouter)  | `path`; `sw`, `sh` (screen size); `lang`. The first pageview of a page load also has `ref` (referrer host, only when it's another site) and `src` (`utm_source` or `ref` query value) |
| `photo_open`  | A photo opens in the maximised view                                | `slug`, `file`                                                                                                                                                                        |
| `photo_close` | The maximised view closes, another photo opens, or the page closes | `slug`, `file`, `dwell` (ms the photo was open, at most one hour)                                                                                                                     |
| `download`    | The download button is used                                        | `slug`, `file`                                                                                                                                                                        |
| `share`       | A photo is shared                                                  | `slug`, `file`, `method` (`native` or `copy`)                                                                                                                                         |
| `filter`      | A gallery filter changes                                           | `key`, `value`                                                                                                                                                                        |
| `music`       | The player is used (it's off for now, so none are sent yet)        | `action` (`play`, `pause`, `next`), optional `kind` (`track`, `playlist`, `album`, `artist`, `episode`, `show`)                                                                       |
| `contact`     | The contact form gets its answer                                   | `status` (`sent` or `error`)                                                                                                                                                          |
| `outbound`    | A link to another site is clicked                                  | `host` only                                                                                                                                                                           |

Every event also carries the page `path` (no query string or hash) and `age` (milliseconds between the event and the send). The Worker adds the visit ID, the site host, country, device type, browser and OS.

Switching to another tab sends the queue (subject to the 10-second spacing) but doesn't close an open photo, so coming back carries on timing it. Dwell therefore includes time spent in other tabs while the photo was open, up to the one-hour cap.

## What isn't collected

- No IP addresses. Only the network's salted hash is used (as a visit ID input and a rate-limit key), and the salt is deleted after 48 hours.
- No cookies, `localStorage`, `sessionStorage` or any other identifier in the browser.
- No full user-agent strings, browser versions, query strings, URL fragments or full referrer URLs (only the referrer's host).
- No city, region, continent, timezone, network owner (ISP), latitude, longitude or postcode, even though Cloudflare provides them. Location is the country only, and the map plots each country at a fixed point.
- No contact form contents, names or email addresses.
- No request logs: the Worker's invocation logs are off, because they would include IP addresses.
- Nothing from visitors with Global Privacy Control or Do Not Track on.

## Data retention

- **Analytics Engine** keeps events for **three months**, then deletes them. The dashboard's longest range is 90 days for that reason.
- **KV** holds two keys per day, the salt and the write count, each deleted 48 hours after it was written.

Nothing else is stored.

## Free-plan limits (checked 2027-01-02)

From Cloudflare's Analytics Engine [pricing](https://developers.cloudflare.com/analytics/analytics-engine/pricing/) and [limits](https://developers.cloudflare.com/analytics/analytics-engine/limits/), and KV [limits](https://developers.cloudflare.com/kv/platform/limits/):

| Limit                                | Workers Free                      | Here                                                                                 |
| ------------------------------------ | --------------------------------- | ------------------------------------------------------------------------------------ |
| Analytics Engine data points written | 100,000 a day                     | One per event; the Worker stops at 50,000 a day.                                     |
| Analytics Engine SQL read queries    | 10,000 a day                      | One dashboard load is 11 queries (1 for a single visit).                             |
| Data points per Worker invocation    | 250                               | At most 20 (one batch).                                                              |
| Blobs / doubles / indexes per point  | 20 / 20 / 1, blobs 16 KB in total | 17 / 4 / 1, each blob at most 200 characters.                                        |
| Analytics Engine retention           | Three months                      |                                                                                      |
| KV reads                             | 100,000 a day                     | The salt and count are cached in memory; roughly one read a minute per busy isolate. |
| KV writes                            | 1,000 a day, 1 a second per key   | 1 or 2 salt writes a day, plus at most about 250 count writes.                       |
| KV storage                           | 1 GB                              | Two small keys a day, each expiring after 48 hours.                                  |
| Workers requests                     | 100,000 a day, 10 ms CPU each     | One per batch, plus dashboard loads.                                                 |

Analytics Engine and KV are on Workers Free with no card, and Cloudflare says it doesn't bill for Analytics Engine yet. Past a daily limit, that kind of operation fails until 00:00 UTC; the site itself is unaffected. The rate-limiting binding has no separate charge. At very high volume Analytics Engine samples data per index (here, per visit), so the SQL weights counts by `_sample_interval`. At this site's traffic, sampling shouldn't happen.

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
| `blob8`   | Unused, always empty                                                                           |
| `blob9`   | Unused, always empty                                                                           |
| `blob10`  | Unused, always empty                                                                           |
| `blob11`  | Unused, always empty                                                                           |
| `blob12`  | Device type (`mobile`, `tablet`, `desktop`, `unknown`)                                         |
| `blob13`  | Browser family                                                                                 |
| `blob14`  | OS family                                                                                      |
| `blob15`  | Language (pageviews)                                                                           |
| `blob16`  | Unused, always empty                                                                           |
| `blob17`  | Site host (production, dev or localhost)                                                       |
| `double1` | Photo dwell in ms (`photo_close`)                                                              |
| `double2` | Screen width (pageviews)                                                                       |
| `double3` | Screen height (pageviews)                                                                      |
| `double4` | Event time in ms since the epoch, for ordering within a visit                                  |

## The dashboard

`https://stats.paulkallarackel.com/dashboard`. The browser asks for a user name and password: any user name works, and the password is `DASHBOARD_PASSWORD`. **Use at least 20 random characters** (a password manager's generator is ideal). With a shorter or missing password, the dashboard stays switched off (503). It allows 20 requests a minute per network (keyed by a salted hash, like the collector), so passwords can't be guessed quickly.

It shows, for the last 24 hours, 7, 30 or 90 days (a switch at the top), and for all sites or just production or dev:

- headline numbers: visits, pageviews, pages per visit and photo opens;
- visits over time: visits (area) and pageviews (line) per day on one axis;
- top pages and referrers (with campaign sources) as horizontal bar charts;
- devices, browsers and operating systems as donut charts with percentages (the five biggest, the rest as "Other");
- a world map with one dot per country, sized by visits and labelled with the number, plus an enlarged Europe inset;
- page flow: a Sankey chart from each visit's entry page through its next pages (up to four) to exit, with the busiest five pages per step and the rest as "Other pages";
- the most popular photos as a gallery: the ten most opened, each with its thumbnail, opens, median time open, downloads and shares;
- filters, music, contact sends and outbound links;
- recent visits as timelines: each event with its time from the start of the visit (select an ID to see one visit alone, `?visit=<id>`).

A "visit" is one browser on one network on one UTC day. Someone who switches from wifi to mobile data, or visits before and after midnight UTC, counts as two visits. That's the price of not using cookies.

The page is server-rendered HTML. Every chart is an inline SVG built in the Worker (`analytics/src/charts.ts`, pure functions with unit tests), so there's no JavaScript and no external script, font or stylesheet; hovering a mark shows its value through SVG `<title>`, and every chart has a "Show as a table" fallback with the same numbers. Colours are the dataviz reference palette (validated for colour-blind separation in light and dark), light or dark following the system setting. The only outside resource is photo thumbnails, the 800px WebP from `https://gallery.paulkallarackel.com`, so the Content Security Policy is `default-src 'none'` plus `img-src https://gallery.paulkallarackel.com` and inline styles. It's sent with `no-store` and `noindex`.

The world outline and country points come from [Natural Earth](https://www.naturalearthdata.com/) (public domain): `ne_110m_land` for the outline and the label point of each country in `ne_50m_admin_0_countries`, stored in `analytics/src/world.ts` (about 23 KB). If the SQL API fails, it shows a fixed message rather than the API's error text. Cloudflare Access was rejected for protecting it, because Zero Trust sign-up can ask for a payment method.

## Attribute contract for the site

Later phases connect the UI with data attributes, so no component imports the analytics code. A click on (or inside) an element with `data-analytics="<event>"` sends that event, with fields read from `data-analytics-<field>` attributes. Only the fields in the table above are read.

```html
<!-- photo tile or the maximised view's open trigger -->
<button
  data-analytics="photo_open"
  data-analytics-slug="2026-11-30-concert-lumen-kid"
  data-analytics-file="DSC02597-Edit"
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

Events that don't come from a click (Escape closing the maximised view, the music player, a filter changed with the keyboard, the contact form's answer) are sent with a DOM event. Only the documented fields are passed on; any other property is dropped:

```ts
document.dispatchEvent(new CustomEvent('analytics', { detail: { name: 'photo_close' } }));
document.dispatchEvent(new CustomEvent('analytics', { detail: { name: 'music', action: 'play', kind: 'track' } }));
document.dispatchEvent(new CustomEvent('analytics', { detail: { name: 'filter', key: 'artist', value: 'Lumen Kid' } }));
document.dispatchEvent(new CustomEvent('analytics', { detail: { name: 'contact', status: 'sent' } }));
```

Rules:

- `slug` is the content slug (lowercase letters, digits and hyphens). `file` is the photo's `file` from the content (the base name, no extension), so the dashboard can show its thumbnail.
- `filter` keys are lowercase tokens. Values are up to 60 characters: letters, digits, spaces and `. _ - & ' + , ( ) /` (so "Drum & Bass" works).
- Outbound links need nothing: a click on a link to another host is sent as `outbound` with the host only. A link that has its own `data-analytics` sends only that event, not an extra `outbound`.
- Pageviews are automatic, including client-side navigations: each `astro:page-load` that follows an `astro:after-swap` counts once. The router's `astro:page-load` on the first load is ignored, because the page load itself was already counted. `tests/e2e/analytics.spec.ts` checks this in a real browser against a mocked collector.
- An event the Worker doesn't accept is skipped on its own. The Worker's tests (`analytics/test/events.test.ts`) list what's accepted.

`<Analytics />` is in the base layout's `<head>` (`src/layouts/BaseLayout.astro`), after `<ClientRouter />`, with the same markup on every page so the router leaves it in place; its module script runs once per full page load. It renders nothing when `features.analytics.enabled` is false. The Playwright test build turns it on with `TEST_ANALYTICS_ON=true` (`src/lib/analytics-flag.ts`); never set that in production. When the site gets a Content Security Policy, `connect-src` must allow `https://stats.paulkallarackel.com`; the component's JSON config block isn't executable, so it needs no hash. The browser script is about 1.7 KB gzipped; a unit test fails above 2 KB.

## Configuration

| Name                   | Kind                 | Where                                  | Value                                                                             |
| ---------------------- | -------------------- | -------------------------------------- | --------------------------------------------------------------------------------- |
| `EVENTS`               | Analytics Engine     | `wrangler.jsonc`                       | Dataset `portfolio_analytics`, created on the first write                         |
| `STORE`                | KV namespace         | `wrangler.jsonc`                       | Today's salt and write count only. Created by `wrangler deploy` on first deploy   |
| `EVENT_RATE_LIMIT`     | `ratelimits` binding | `wrangler.jsonc`                       | 10 per 60 seconds per hashed network, `namespace_id` `1002`                       |
| `DASHBOARD_RATE_LIMIT` | `ratelimits` binding | `wrangler.jsonc`                       | 20 per 60 seconds per hashed network, `namespace_id` `1003`                       |
| `ALLOWED_ORIGINS`      | variable             | `wrangler.jsonc` (`.dev.vars` locally) | `https://portfolio.paulkallarackel.com,https://dev.portfolio.paulkallarackel.com` |
| `ANALYTICS_DATASET`    | variable             | `wrangler.jsonc`                       | `portfolio_analytics`, used by the dashboard's SQL                                |
| `DASHBOARD_PASSWORD`   | secret               | `wrangler secret put`                  | At least 20 random characters                                                     |
| `CF_ACCOUNT_ID`        | secret               | `wrangler secret put`                  | The 32-character Cloudflare account ID                                            |
| `CF_API_TOKEN`         | secret               | `wrangler secret put`                  | A token with only **Account, Account Analytics, Read**                            |

The site side is `features.analytics` in `config/features.ts`: `enabled` (now `false`) and `endpoint` (`https://stats.paulkallarackel.com/e`).

`http://localhost:4321` is allowed only in local development, through `analytics/.dev.vars`.

## Local development

```bash
cd analytics
npm ci
cp .dev.vars.example .dev.vars   # placeholder password and localhost in ALLOWED_ORIGINS
npm run dev                      # wrangler dev simulates Analytics Engine and KV locally
npm run typecheck && npm test
```

The dashboard needs real `CF_ACCOUNT_ID` and `CF_API_TOKEN` values in `.dev.vars` to show data. Without them it shows "The analytics query failed".

## Setting the secrets and deploying (owner, later)

None of this has been done yet. Each step changes the Cloudflare account, so it needs the owner's go-ahead (spec section 15). Analytics Engine, KV and the rate-limiting binding are on the Workers Free plan and need no card.

1. Create the API token: Cloudflare dashboard, My Profile, API Tokens, Create Token, Create Custom Token. Permissions: **Account, Account Analytics, Read**. Account resources: this account only. Copy the token.
2. Set the secrets yourself, so the values never pass through anyone else:

   ```bash
   cd analytics
   npx wrangler login
   npx wrangler secret put DASHBOARD_PASSWORD    # at least 20 random characters
   npx wrangler secret put CF_ACCOUNT_ID         # from the dashboard's account home page
   npx wrangler secret put CF_API_TOKEN          # the token from step 1
   ```

3. Deploy: `npx wrangler deploy`. It creates the KV namespace (and writes its id into `wrangler.jsonc`; commit that), and the `custom_domain` route creates the `stats.paulkallarackel.com` DNS record and certificate. `workers_dev` and preview URLs are off.
4. Check it: `curl -i -X POST https://stats.paulkallarackel.com/e` should return 403 (no allowed `Origin`).
5. Set `features.analytics.enabled` to `true` in `config/features.ts` and release. Once the layout includes `<Analytics />`, the site sends events. Open a page, then the dashboard a minute later. The dataset appears after the first event is written.
