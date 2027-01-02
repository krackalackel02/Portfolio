import { describe, expect, it } from 'vitest';
import { adminEnabled, checkAdminTestEnv, frontendApiFromKey, resolveAdminConfig } from '../../src/admin/config';
import { clerkUiUrl, CLERK_UI_VERSION } from '../../src/admin/clerk';
import pkg from '../../package.json' with { type: 'json' };

// Made-up instance: pk_test_ + base64("example-instance.clerk.accounts.dev$").
const HOST = 'example-instance.clerk.accounts.dev';
const KEY = `pk_test_${btoa(`${HOST}$`)}`;
const API = 'https://admin-api.example.test';

describe('adminEnabled', () => {
  it('follows the flag, or the admin test build', () => {
    expect(adminEnabled({ admin: { enabled: false } }, {})).toBe(false);
    expect(adminEnabled({ admin: { enabled: true } }, {})).toBe(true);
    expect(adminEnabled({ admin: { enabled: false } }, { TEST_ADMIN_ON: 'true' })).toBe(true);
    expect(adminEnabled({ admin: { enabled: false } }, { TEST_ADMIN_ON: '1' })).toBe(false);
  });
});

describe('checkAdminTestEnv', () => {
  it('allows the test switches outside production only', () => {
    expect(() => checkAdminTestEnv({ TEST_ADMIN_ON: 'true', TEST_CLERK_STUB: 'true' }, 'preview')).not.toThrow();
    expect(() => checkAdminTestEnv({}, 'production')).not.toThrow();
    expect(() => checkAdminTestEnv({ TEST_ADMIN_ON: 'true' }, 'production')).toThrow(/TEST_ADMIN_ON/);
    expect(() => checkAdminTestEnv({ TEST_CLERK_STUB: 'true' }, 'production')).toThrow(/TEST_CLERK_STUB/);
  });
});

describe('frontendApiFromKey', () => {
  it('decodes test and live keys, padded or not', () => {
    expect(frontendApiFromKey(KEY)).toBe(HOST);
    expect(frontendApiFromKey(KEY.replace(/=+$/, ''))).toBe(HOST);
    expect(frontendApiFromKey(`pk_live_${btoa('clerk.example.com$')}`)).toBe('clerk.example.com');
  });

  it('rejects anything else', () => {
    for (const k of [
      '',
      'pk_test_',
      `sk_test_${btoa(`${HOST}$`)}`,
      `pk_test_${btoa(HOST)}`, // no trailing $
      `pk_test_${btoa('not a host$')}`,
      `pk_test_${btoa('evil.example/path$')}`,
      'pk_test_!!!',
    ]) {
      expect(frontendApiFromKey(k), k).toBeNull();
    }
  });
});

describe('resolveAdminConfig', () => {
  const base = { enabled: true, publishableKey: KEY, apiBase: API, vercelEnv: undefined };

  it('is null when the page is off, whatever the env', () => {
    expect(resolveAdminConfig({ ...base, enabled: false, publishableKey: undefined, apiBase: 'nope' })).toBeNull();
  });

  it('returns the key and the API base without a trailing slash', () => {
    expect(resolveAdminConfig({ ...base, apiBase: `${API}/` })).toEqual({ publishableKey: KEY, apiBase: API });
    expect(resolveAdminConfig({ ...base, apiBase: 'http://localhost:8788' })?.apiBase).toBe('http://localhost:8788');
  });

  it('fails the build when a value is missing', () => {
    expect(() => resolveAdminConfig({ ...base, publishableKey: undefined })).toThrow(/PUBLIC_CLERK_PUBLISHABLE_KEY/);
    expect(() => resolveAdminConfig({ ...base, apiBase: '  ' })).toThrow(/PUBLIC_ADMIN_API/);
    expect(() => resolveAdminConfig({ ...base, publishableKey: '', apiBase: '' })).toThrow(
      /PUBLIC_CLERK_PUBLISHABLE_KEY and PUBLIC_ADMIN_API/,
    );
  });

  it('fails the build on a malformed value', () => {
    expect(() => resolveAdminConfig({ ...base, publishableKey: 'sk_test_secret' })).toThrow(/publishable key/);
    expect(() => resolveAdminConfig({ ...base, apiBase: 'admin-api' })).toThrow(/valid URL/);
    expect(() => resolveAdminConfig({ ...base, apiBase: 'ftp://example.test' })).toThrow(/http or https/);
    expect(() => resolveAdminConfig({ ...base, apiBase: 'https://u:p@example.test' })).toThrow(/plain base URL/);
    expect(() => resolveAdminConfig({ ...base, apiBase: 'https://example.test/?x=1' })).toThrow(/plain base URL/);
  });

  it('needs https on a Vercel production build', () => {
    expect(() => resolveAdminConfig({ ...base, apiBase: 'http://localhost:8788', vercelEnv: 'production' })).toThrow(
      /https/,
    );
    expect(resolveAdminConfig({ ...base, vercelEnv: 'production' })).not.toBeNull();
  });
});

describe('clerkUiUrl', () => {
  it('loads the pinned @clerk/ui from the instance host', () => {
    expect(clerkUiUrl(KEY)).toBe(`https://${HOST}/npm/@clerk/ui@${CLERK_UI_VERSION}/dist/ui.browser.js`);
    expect(() => clerkUiUrl('nope')).toThrow();
  });

  it('@clerk/clerk-js is pinned exactly', () => {
    expect(pkg.dependencies['@clerk/clerk-js']).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
