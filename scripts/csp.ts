/**
 * Content Security Policy helpers (docs/SECURITY.md). Pure functions, so tests/unit/csp.test.ts covers
 * them without a build. scripts/csp-hashes.ts is the command-line wrapper that reads dist/ and vercel.json.
 *
 * The policy lives in vercel.json as a header. Inline <script> and <style> blocks in the built HTML are
 * allowed by their SHA-256 hashes, never by 'unsafe-inline', so every inline block must have its hash in
 * the policy. Inline event handlers (onclick="…") can't be hashed without 'unsafe-hashes', so they're errors.
 */
import { createHash } from 'node:crypto';

/** The header that carries the full policy. Switch to `Content-Security-Policy` to enforce it. */
export const CSP_REPORT_ONLY = 'Content-Security-Policy-Report-Only';
export const CSP_ENFORCED = 'Content-Security-Policy';

/** `<script type>` values that browsers run, so CSP applies. Anything else (application/json, ld+json) is data. */
export const EXECUTABLE_SCRIPT_TYPES: ReadonlySet<string> = new Set([
  '',
  'module',
  'importmap',
  'speculationrules',
  'text/javascript',
  'application/javascript',
  'application/ecmascript',
  'text/ecmascript',
]);

export interface InlineBlocks {
  /** Bodies of inline scripts the browser runs (no `src`, executable type). */
  scripts: string[];
  /** Bodies of inline `<style>` elements. */
  styles: string[];
  /** Inline event handler attribute names found, such as `onclick`. */
  handlers: string[];
  /** Number of `style="…"` attributes. */
  styleAttributes: number;
}

/** Value of one attribute in a raw attribute string, or undefined when it isn't there. */
function attr(attrs: string, name: string): string | undefined {
  const m = new RegExp(`(?:^|\\s)${name}(?:\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+)))?(?=\\s|$)`, 'i').exec(attrs);
  if (!m) return undefined;
  return m[1] ?? m[2] ?? m[3] ?? '';
}

/**
 * Finds the inline blocks in built HTML. Astro's output is well formed, so a small regex scan is enough
 * and needs no parser dependency. Comments are removed first so commented-out markup isn't counted.
 */
export function extractInline(html: string): InlineBlocks {
  // The HTML parser turns CRLF and lone CR into LF before the browser hashes a block, so do the same.
  const source = html.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '');
  const scripts: string[] = [];
  const styles: string[] = [];
  for (const m of source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const attrs = m[1];
    if (attr(attrs, 'src') !== undefined) continue;
    const type = (attr(attrs, 'type') ?? '').trim().toLowerCase();
    if (EXECUTABLE_SCRIPT_TYPES.has(type)) scripts.push(m[2]);
  }
  for (const m of source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)) styles.push(m[1]);

  // Attributes only inside start tags; script and style bodies are removed so code like `a.onclick=` isn't matched.
  const markup = source.replace(/<(script|style)\b([^>]*)>[\s\S]*?<\/\1\s*>/gi, '<$1$2>');
  const handlers = new Set<string>();
  let styleAttributes = 0;
  for (const tag of markup.matchAll(
    /<[a-z][^\s/>]*((?:\s+[^\s=>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*\/?>/gi,
  )) {
    for (const a of tag[1].matchAll(/\s([^\s=>]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/g)) {
      const name = a[1].toLowerCase();
      if (/^on[a-z]+$/.test(name)) handlers.add(name);
      if (name === 'style') styleAttributes++;
    }
  }
  return { scripts, styles, handlers: [...handlers].sort(), styleAttributes };
}

/** CSP hash source for a block body, such as `'sha256-abc…='`. Browsers hash the exact UTF-8 text. */
export function cspHash(content: string): string {
  return `'sha256-${createHash('sha256').update(content, 'utf8').digest('base64')}'`;
}

export type Directives = Map<string, string[]>;

/** Splits a policy string into directive name → sources, keeping order. */
export function parsePolicy(policy: string): Directives {
  const directives: Directives = new Map();
  for (const part of policy.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) directives.set(name.toLowerCase(), sources);
  }
  return directives;
}

/** Joins directives back into a header value. */
export function formatPolicy(directives: Directives): string {
  return [...directives].map(([name, sources]) => [name, ...sources].join(' ')).join('; ');
}

const isHash = (source: string) => /^'sha(256|384|512)-/.test(source);

/** Replaces the hashes in `script-src` and `style-src` with the given ones, sorted, after the other sources. */
export function withHashes(policy: string, hashes: { scripts: string[]; styles: string[] }): string {
  const directives = parsePolicy(policy);
  for (const [name, list] of [
    ['script-src', hashes.scripts],
    ['style-src', hashes.styles],
  ] as const) {
    const sources = (directives.get(name) ?? ["'self'"]).filter((s) => !isHash(s));
    directives.set(name, [...sources, ...[...new Set(list)].sort()]);
  }
  return formatPolicy(directives);
}

export interface PageBlocks extends InlineBlocks {
  /** Path of the page relative to the build folder, for messages. */
  page: string;
}

export interface CheckResult {
  errors: string[];
  warnings: string[];
  /** Hashes every page needs, for `--write`. */
  needed: { scripts: string[]; styles: string[] };
}

/**
 * Compares the built pages with the policy. Errors: an inline block whose hash is missing, a hash in the
 * policy that no page uses (stale), an inline event handler, or 'unsafe-inline'/'unsafe-eval' anywhere.
 * `style="…"` attributes are warnings: they'd be blocked once the policy is enforced (docs/SECURITY.md).
 */
export function checkPolicy(policy: string, pages: PageBlocks[]): CheckResult {
  const directives = parsePolicy(policy);
  const errors: string[] = [];
  const warnings: string[] = [];
  const needed = { scripts: new Set<string>(), styles: new Set<string>() };

  for (const [name, sources] of directives) {
    for (const bad of ["'unsafe-inline'", "'unsafe-eval'", "'unsafe-hashes'"]) {
      if (sources.includes(bad)) errors.push(`${name} allows ${bad}.`);
    }
  }

  const scriptSrc = new Set([...(directives.get('script-src') ?? []), ...(directives.get('script-src-elem') ?? [])]);
  const styleSrc = new Set([...(directives.get('style-src') ?? []), ...(directives.get('style-src-elem') ?? [])]);

  for (const p of pages) {
    for (const body of p.scripts) {
      const h = cspHash(body);
      needed.scripts.add(h);
      if (!scriptSrc.has(h)) errors.push(`${p.page}: inline script ${h} isn't in script-src (${preview(body)}).`);
    }
    for (const body of p.styles) {
      const h = cspHash(body);
      needed.styles.add(h);
      if (!styleSrc.has(h)) errors.push(`${p.page}: inline style ${h} isn't in style-src (${preview(body)}).`);
    }
    if (p.handlers.length) {
      errors.push(
        `${p.page}: inline event handlers (${p.handlers.join(', ')}) can't be allowed by hash. Use a script.`,
      );
    }
    if (p.styleAttributes) {
      warnings.push(`${p.page}: ${p.styleAttributes} style="…" attribute(s), blocked once the policy is enforced.`);
    }
  }

  for (const h of scriptSrc) if (isHash(h) && !needed.scripts.has(h)) errors.push(`script-src has stale hash ${h}.`);
  for (const h of styleSrc) if (isHash(h) && !needed.styles.has(h)) errors.push(`style-src has stale hash ${h}.`);

  return {
    errors: [...new Set(errors)],
    warnings,
    needed: { scripts: [...needed.scripts], styles: [...needed.styles] },
  };
}

function preview(body: string): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  return flat.length > 60 ? `${flat.slice(0, 60)}…` : flat;
}

export interface VercelHeader {
  key: string;
  value: string;
}

export interface VercelConfig {
  headers?: { source: string; headers: VercelHeader[] }[];
  [key: string]: unknown;
}

/** The site-wide header rule (`source: "/(.*)"`) in vercel.json. */
export function siteHeaders(config: VercelConfig): VercelHeader[] {
  const rule = config.headers?.find((h) => h.source === '/(.*)');
  if (!rule) throw new Error('vercel.json has no site-wide headers rule (source "/(.*)").');
  return rule.headers;
}

/** The full policy header: report-only now, enforced after launch. */
export function policyHeader(config: VercelConfig): VercelHeader {
  const headers = siteHeaders(config);
  const header = headers.find((h) => h.key === CSP_REPORT_ONLY) ?? headers.find((h) => h.key === CSP_ENFORCED);
  if (!header) throw new Error(`vercel.json sets neither ${CSP_REPORT_ONLY} nor ${CSP_ENFORCED}.`);
  return header;
}

/**
 * `/admin/` gets its own report-only policy: the site policy plus what Clerk and the admin API need, so these
 * hosts stay off every other page. Vercel applies every matching header rule in order and the later rule wins
 * for the same key, so the admin rule comes after the site-wide one. Its hashes come from the site policy, so
 * `csp:write` regenerates it and `csp:check` fails if it drifts (docs/SECURITY.md, docs/ADMIN.md).
 */
export const ADMIN_SOURCE = '/admin(/.*)?';

/** Clerk Frontend API hosts: the Development instance, and the Production instance for later. */
export const CLERK_FRONTEND_API = ['https://*.clerk.accounts.dev', 'https://clerk.paulkallarackel.com'];
export const ADMIN_API_ORIGIN = 'https://admin-api.paulkallarackel.com';

export const ADMIN_EXTRA_SOURCES: Readonly<Record<string, readonly string[]>> = {
  // Clerk's UI script (ui.browser.js) loads from the Frontend API; Turnstile is already in the site policy.
  'script-src': CLERK_FRONTEND_API,
  'connect-src': [...CLERK_FRONTEND_API, ADMIN_API_ORIGIN],
  'img-src': ['https://img.clerk.com'],
  'worker-src': ["'self'", 'blob:'],
};

/** The admin policy for a given site policy: each extra source added after the site's own, hashes last. */
export function adminPolicy(sitePolicy: string): string {
  const directives = parsePolicy(sitePolicy);
  for (const [name, extra] of Object.entries(ADMIN_EXTRA_SOURCES)) {
    const current = directives.get(name) ?? [];
    const hosts = current.filter((s) => !isHash(s));
    const hashes = current.filter(isHash);
    directives.set(name, [...new Set([...hosts, ...extra]), ...hashes]);
  }
  return formatPolicy(directives);
}

/** The admin rule's policy header in vercel.json. */
export function adminPolicyHeader(config: VercelConfig): VercelHeader {
  const rule = config.headers?.find((h) => h.source === ADMIN_SOURCE);
  const header = rule?.headers.find((h) => h.key === CSP_REPORT_ONLY || h.key === CSP_ENFORCED);
  if (!header) throw new Error(`vercel.json has no ${CSP_REPORT_ONLY} rule for ${ADMIN_SOURCE}.`);
  return header;
}
