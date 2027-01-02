import { describe, expect, it } from 'vitest';
import { checkContactConfig, resolveContactEndpoint } from '../../src/lib/contact-config';

const DEFAULT = 'https://contact.paulkallarackel.com/send';

describe('resolveContactEndpoint', () => {
  it('uses the default without an override', () => {
    expect(resolveContactEndpoint(undefined, DEFAULT)).toBe(DEFAULT);
    expect(resolveContactEndpoint('  ', DEFAULT)).toBe(DEFAULT);
  });

  it('uses a local Worker when set', () => {
    expect(resolveContactEndpoint('http://localhost:8787/send', DEFAULT)).toBe('http://localhost:8787/send');
  });

  it('rejects anything that is not a plain http(s) URL', () => {
    expect(() => resolveContactEndpoint('localhost:8787', DEFAULT)).toThrow(/http or https|valid URL/);
    expect(() => resolveContactEndpoint('not a url', DEFAULT)).toThrow(/valid URL/);
    expect(() => resolveContactEndpoint('javascript:alert(1)', DEFAULT)).toThrow(/http or https/);
    expect(() => resolveContactEndpoint('https://u:p@example.com/send', DEFAULT)).toThrow(/credentials/);
  });
});

describe('checkContactConfig', () => {
  const real = '0x4AAAAAAAexampleRealKey';

  it('allows test keys and overrides outside production', () => {
    for (const vercelEnv of [undefined, 'preview', 'development']) {
      expect(() =>
        checkContactConfig({
          siteKey: '1x00000000000000000000AA',
          endpointOverride: 'http://localhost:8787',
          vercelEnv,
        }),
      ).not.toThrow();
    }
  });

  it.each(['1x00000000000000000000AA', '2x00000000000000000000AB', '3x00000000000000000000FF'])(
    'fails a production build with the test key %s',
    (siteKey) => {
      expect(() => checkContactConfig({ siteKey, endpointOverride: undefined, vercelEnv: 'production' })).toThrow(
        /test key/,
      );
    },
  );

  it('fails a production build with an endpoint override', () => {
    expect(() =>
      checkContactConfig({ siteKey: real, endpointOverride: 'http://localhost:8787/send', vercelEnv: 'production' }),
    ).toThrow(/PUBLIC_CONTACT_ENDPOINT/);
  });

  it('passes a production build with a real key and no override', () => {
    expect(() => checkContactConfig({ siteKey: real, endpointOverride: '', vercelEnv: 'production' })).not.toThrow();
  });
});
