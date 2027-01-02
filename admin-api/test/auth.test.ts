import { generateKeyPair, SignJWT } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { authenticate, bearerToken, importClerkKey, normalizePem, type AuthConfig } from '../src/auth';
import { ADMIN_EMAIL, ADMIN_ID, ISSUER, makeKeys, OTHER_ID, SITE, token, type Keys } from './helpers';

let keys: Keys;
let config: AuthConfig;

beforeAll(async () => {
  keys = await makeKeys();
  config = { key: keys.publicKey, issuer: ISSUER, authorizedParties: [SITE], adminUserIds: [ADMIN_ID] };
});

const bearer = (t: string) => `Bearer ${t}`;

describe('bearerToken', () => {
  it('reads a Bearer token', () => {
    expect(bearerToken('Bearer abc.def.ghi')).toBe('abc.def.ghi');
    expect(bearerToken('bearer abc')).toBe('abc');
  });

  it('rejects anything else', () => {
    for (const h of [null, '', 'Bearer', 'Bearer ', 'Basic abc', 'Bearer a b', 'abc']) {
      expect(bearerToken(h), String(h)).toBeNull();
    }
  });
});

describe('normalizePem', () => {
  it('turns literal \\n into newlines and trims', () => {
    expect(normalizePem('  -----BEGIN PUBLIC KEY-----\\nAAA\\n-----END PUBLIC KEY-----\n')).toBe(
      '-----BEGIN PUBLIC KEY-----\nAAA\n-----END PUBLIC KEY-----',
    );
  });

  it('imports the key pasted on one line or with literal \\n', async () => {
    const oneLine = keys.pem.replace(/\n/g, ' ');
    const escaped = keys.pem.replace(/\n/g, '\\n');
    await expect(importClerkKey(oneLine)).resolves.toBeTruthy();
    await expect(importClerkKey(escaped)).resolves.toBeTruthy();
  });

  it('rejects a bad PEM', async () => {
    await expect(importClerkKey('not a key')).rejects.toThrow();
  });
});

describe('authenticate', () => {
  it('accepts a valid admin token and returns the user id and email', async () => {
    const result = await authenticate(bearer(await token(keys.privateKey)), config);
    expect(result).toEqual({ ok: true, userId: ADMIN_ID, email: ADMIN_EMAIL });
  });

  it('returns a null email when the custom claim is missing', async () => {
    const result = await authenticate(bearer(await token(keys.privateKey, { email: undefined })), config);
    expect(result).toEqual({ ok: true, userId: ADMIN_ID, email: null });
  });

  it('accepts a token without sts (older session tokens)', async () => {
    const result = await authenticate(bearer(await token(keys.privateKey, { sts: undefined })), config);
    expect(result.ok).toBe(true);
  });

  it('401s a missing header', async () => {
    expect(await authenticate(null, config)).toEqual({ ok: false, status: 401, reason: 'missing_token' });
  });

  it('401s an expired token', async () => {
    const t = await token(keys.privateKey, {}, { iat: Math.floor(Date.now() / 1000) - 600, expiresIn: 60 });
    expect(await authenticate(bearer(t), config)).toMatchObject({ status: 401, reason: 'expired' });
  });

  it('allows 5 seconds of clock skew, and no more', async () => {
    const now = Math.floor(Date.now() / 1000);
    const t = await token(keys.privateKey, { exp: now - 3 });
    expect((await authenticate(bearer(t), config)).ok).toBe(true);
    const late = await token(keys.privateKey, { exp: now - 30 });
    expect(await authenticate(bearer(late), config)).toMatchObject({ reason: 'expired' });
  });

  it('401s a token that is not valid yet', async () => {
    const future = Math.floor(Date.now() / 1000) + 600;
    const t = await token(keys.privateKey, { nbf: future, iat: future, exp: future + 60 });
    expect(await authenticate(bearer(t), config)).toMatchObject({ status: 401 });
  });

  it('401s the wrong issuer', async () => {
    const t = await token(keys.privateKey, { iss: 'https://other-instance.clerk.accounts.dev' });
    expect(await authenticate(bearer(t), config)).toMatchObject({ status: 401, reason: 'wrong_issuer' });
  });

  it('401s the wrong azp, and a missing one', async () => {
    for (const azp of ['https://evil.example', 'http://portfolio.paulkallarackel.com', undefined]) {
      const t = await token(keys.privateKey, { azp });
      expect(await authenticate(bearer(t), config), String(azp)).toMatchObject({ status: 401, reason: 'wrong_azp' });
    }
  });

  it('401s a pending session', async () => {
    const t = await token(keys.privateKey, { sts: 'pending' });
    expect(await authenticate(bearer(t), config)).toMatchObject({ status: 401, reason: 'inactive_session' });
  });

  it('403s a valid user who is not on the allowlist', async () => {
    const t = await token(keys.privateKey, { sub: OTHER_ID });
    expect(await authenticate(bearer(t), config)).toEqual({ ok: false, status: 403, reason: 'not_admin' });
  });

  it('401s a token signed by another key', async () => {
    const other = await makeKeys();
    const t = await token(other.privateKey);
    expect(await authenticate(bearer(t), config)).toMatchObject({ status: 401, reason: 'invalid_token' });
  });

  it('401s other algorithms, including alg none and HS256', async () => {
    const hs = await new SignJWT({ iss: ISSUER, sub: ADMIN_ID, azp: SITE })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('1m')
      .sign(new TextEncoder().encode('a-made-up-shared-secret-for-tests'));
    expect(await authenticate(bearer(hs), config)).toMatchObject({ status: 401, reason: 'invalid_token' });

    const header = btoa(JSON.stringify({ alg: 'none', typ: 'JWT' })).replace(/=+$/, '');
    const now = Math.floor(Date.now() / 1000);
    const body = btoa(JSON.stringify({ iss: ISSUER, sub: ADMIN_ID, azp: SITE, iat: now, exp: now + 60 })).replace(
      /=+$/,
      '',
    );
    expect(await authenticate(bearer(`${header}.${body}.`), config)).toMatchObject({ status: 401 });

    const es = await generateKeyPair('ES256');
    const esToken = await token(es.privateKey, {}, { alg: 'ES256' });
    expect(await authenticate(bearer(esToken), config)).toMatchObject({ status: 401, reason: 'invalid_token' });
  });

  it('401s garbage and a token missing sub', async () => {
    expect(await authenticate('Bearer not.a.jwt', config)).toMatchObject({ status: 401, reason: 'invalid_token' });
    const t = await token(keys.privateKey, { sub: undefined });
    expect(await authenticate(bearer(t), config)).toMatchObject({ status: 401 });
  });
});
