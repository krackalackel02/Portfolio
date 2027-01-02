import { describe, expect, it } from 'vitest';
import { renderHtml, wantsHtml } from '../src/responses';

const req = (accept?: string) =>
  new Request('https://contact.paulkallarackel.com/send', accept ? { headers: { Accept: accept } } : {});

describe('wantsHtml', () => {
  it('is true for a browser navigation and false for fetch or JSON clients', () => {
    expect(wantsHtml(req('text/html,application/xhtml+xml,*/*;q=0.8'))).toBe(true);
    expect(wantsHtml(req('*/*'))).toBe(false);
    expect(wantsHtml(req('application/json'))).toBe(false);
    expect(wantsHtml(req('application/json, text/html'))).toBe(false);
    expect(wantsHtml(req())).toBe(false);
  });
});

describe('renderHtml', () => {
  it('escapes messages and the back link', () => {
    const html = renderHtml(
      { ok: false, error: 'validation', message: '<b>x</b>', fields: { email: '"quoted" & <tag>' } },
      'https://a.example/contact?x="y"',
    );
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).toContain('<li>&quot;quoted&quot; &amp; &lt;tag&gt;</li>');
    expect(html).toContain('href="https://a.example/contact?x=&quot;y&quot;"');
    expect(html).toContain('role="alert"');
  });

  it('renders a status page with no back link when the origin is unknown', () => {
    const html = renderHtml({ ok: true, message: "It's sent" }, null);
    expect(html).toContain('role="status"');
    expect(html).toContain('It&#39;s sent');
    expect(html).not.toContain('<a ');
  });
});
