import { describe, expect, it } from 'vitest';
import {
  adminPolicy,
  checkPolicy,
  cspHash,
  extractInline,
  formatPolicy,
  parsePolicy,
  withHashes,
} from '../../scripts/csp.ts';

const page = (html: string, name = 'index.html') => ({ page: name, ...extractInline(html) });

describe('extractInline', () => {
  it('collects inline scripts and styles, skipping external and data scripts', () => {
    const html = `<head>
      <script>a()</script>
      <script type="module">b()</script>
      <script type="module" src="/x.js"></script>
      <script src=/y.js></script>
      <script type="application/json" data-music>{"a":1}</script>
      <script type="application/ld+json">{}</script>
      <script type="importmap">{"imports":{}}</script>
      <style>p{color:red}</style>
      <style media="print"></style>
    </head>`;
    const found = extractInline(html);
    expect(found.scripts).toEqual(['a()', 'b()', '{"imports":{}}']);
    expect(found.styles).toEqual(['p{color:red}', '']);
  });

  it('normalises CRLF and lone CR to LF, as the HTML parser does before hashing', () => {
    const found = extractInline('<script>a()\r\nb()\rc()</script><style>p{}\r\n</style>');
    expect(found.scripts).toEqual(['a()\nb()\nc()']);
    expect(found.styles).toEqual(['p{}\n']);
  });

  it('ignores commented-out markup', () => {
    expect(extractInline('<!-- <script>x()</script> --><p>hi</p>').scripts).toEqual([]);
  });

  it('finds inline event handlers and style attributes, but not code inside scripts', () => {
    const html = `<button onclick="go()" class="b">x</button><img style="width:1px" alt="">
      <body onload='x()'><script>el.onclick = f; const s = '<a onmouseover="y">';</script>`;
    const found = extractInline(html);
    expect(found.handlers).toEqual(['onclick', 'onload']);
    expect(found.styleAttributes).toBe(1);
  });

  it('does not treat data-on* or similar attributes as handlers', () => {
    expect(extractInline('<div data-onclick="x" aria-controls="y"></div>').handlers).toEqual([]);
  });
});

describe('cspHash', () => {
  it('is the base64 SHA-256 of the exact text, quoted as a CSP source', () => {
    // echo -n 'alert(1)' | openssl dgst -sha256 -binary | base64
    expect(cspHash('alert(1)')).toBe("'sha256-bhHHL3z2vDgxUt0W3dWQOrprscmda2Y5pLsLg4GF+pI='");
    expect(cspHash('alert(1) ')).not.toBe(cspHash('alert(1)'));
  });
});

describe('parsePolicy / formatPolicy', () => {
  it('round-trips a policy', () => {
    const policy = "default-src 'self'; img-src 'self' https://a.example; frame-ancestors 'none'";
    expect(formatPolicy(parsePolicy(policy))).toBe(policy);
    expect(parsePolicy(policy).get('img-src')).toEqual(["'self'", 'https://a.example']);
  });
});

describe('withHashes', () => {
  it('replaces old hashes, keeps hosts, sorts and de-duplicates', () => {
    const policy = "script-src 'self' https://s.example 'sha256-old='; style-src 'self'; img-src 'self'";
    const next = withHashes(policy, {
      scripts: ["'sha256-b='", "'sha256-a='", "'sha256-a='"],
      styles: ["'sha256-c='"],
    });
    expect(next).toBe(
      "script-src 'self' https://s.example 'sha256-a=' 'sha256-b='; style-src 'self' 'sha256-c='; img-src 'self'",
    );
  });
});

describe('checkPolicy', () => {
  const html = '<script>a()</script><style>p{}</style>';
  const policy = `script-src 'self' ${cspHash('a()')}; style-src 'self' ${cspHash('p{}')}`;

  it('passes when every inline block has its hash', () => {
    const result = checkPolicy(policy, [page(html), page(html, 'about/index.html')]);
    expect(result.errors).toEqual([]);
    expect(result.needed).toEqual({ scripts: [cspHash('a()')], styles: [cspHash('p{}')] });
  });

  it('fails when an inline script or style has no hash', () => {
    const result = checkPolicy(policy, [page(`${html}<script>evil()</script><style>b{}</style>`)]);
    expect(result.errors).toHaveLength(2);
    expect(result.errors[0]).toMatch(/inline script .* isn't in script-src/);
    expect(result.errors[1]).toMatch(/inline style .* isn't in style-src/);
  });

  it('fails on stale hashes', () => {
    const result = checkPolicy(`${policy} ${cspHash('gone()')}`, [page('<style>p{}</style>')]);
    expect(result.errors.some((e) => e.includes('stale'))).toBe(true);
  });

  it('accepts hashes in script-src-elem', () => {
    const result = checkPolicy(`script-src 'self'; script-src-elem 'self' ${cspHash('a()')}`, [
      page('<script>a()</script>'),
    ]);
    expect(result.errors).toEqual([]);
  });

  it('fails on inline event handlers and unsafe sources', () => {
    const result = checkPolicy("script-src 'self' 'unsafe-inline' 'unsafe-eval'", [page('<a onclick="x()">x</a>')]);
    expect(result.errors).toEqual([
      "script-src allows 'unsafe-inline'.",
      "script-src allows 'unsafe-eval'.",
      "index.html: inline event handlers (onclick) can't be allowed by hash. Use a script.",
    ]);
  });

  it('warns, without failing, on style attributes', () => {
    const result = checkPolicy("style-src 'self'", [page('<div style="color:red"></div>')]);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual(['index.html: 1 style="…" attribute(s), blocked once the policy is enforced.']);
  });
});

describe('adminPolicy', () => {
  const site = "default-src 'self'; script-src 'self' https://a.example 'sha256-x='; img-src 'self'";

  it('adds the admin sources after the site hosts and before the hashes', () => {
    const admin = parsePolicy(adminPolicy(site));
    expect(admin.get('script-src')).toEqual([
      "'self'",
      'https://a.example',
      'https://*.clerk.accounts.dev',
      'https://clerk.paulkallarackel.com',
      "'sha256-x='",
    ]);
    expect(admin.get('img-src')).toEqual(["'self'", 'https://img.clerk.com']);
    expect(admin.get('worker-src')).toEqual(["'self'", 'blob:']);
    expect(admin.get('default-src')).toEqual(["'self'"]);
  });

  it('is stable when applied twice', () => {
    expect(adminPolicy(adminPolicy(site))).toBe(adminPolicy(site));
  });
});
