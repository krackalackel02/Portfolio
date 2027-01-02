import { describe, expect, it } from 'vitest';
import {
  ENQUIRY_TYPES,
  isHoneypotFilled,
  isValidEmail,
  MESSAGE_MAX,
  NAME_MAX,
  normaliseMessage,
  parseEnquiryType,
  parseSubmission,
} from '../src/validate';
import { validBody } from './helpers';

describe('parseSubmission', () => {
  it('accepts a valid submission and trims fields', () => {
    const r = parseSubmission({ ...validBody, name: '  Ada   Example ', email: ' visitor@example.com ' });
    expect(r).toEqual({
      ok: true,
      value: {
        name: 'Ada Example',
        email: 'visitor@example.com',
        type: 'Commission',
        message: validBody.message,
        turnstileToken: 'token-abc',
      },
    });
  });

  it('allows the name to be left out', () => {
    const r = parseSubmission({ ...validBody, name: undefined });
    expect(r.ok && r.value.name).toBe('');
  });

  it('requires email, message and the Turnstile token', () => {
    const r = parseSubmission({});
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['email', 'message', 'turnstile']);
  });

  it('rejects an invalid email', () => {
    const r = parseSubmission({ ...validBody, email: 'not-an-email' });
    expect(!r.ok && r.errors.email).toMatch(/valid email/);
  });

  it('accepts exactly 500 characters and rejects 501', () => {
    expect(parseSubmission({ ...validBody, message: 'a'.repeat(MESSAGE_MAX) }).ok).toBe(true);
    const r = parseSubmission({ ...validBody, message: 'a'.repeat(MESSAGE_MAX + 1) });
    expect(!r.ok && r.errors.message).toMatch(/500 characters or fewer \(it has 501\)/);
  });

  it('counts CRLF line breaks as one character, like the browser', () => {
    const message = `${'a'.repeat(249)}\r\n${'b'.repeat(250)}`; // 501 code units, 500 characters
    expect(parseSubmission({ ...validBody, message }).ok).toBe(true);
  });

  it('rejects a whitespace-only message', () => {
    const r = parseSubmission({ ...validBody, message: '   \n  ' });
    expect(!r.ok && r.errors.message).toBe('Enter a message.');
  });

  it('rejects an overlong name', () => {
    const r = parseSubmission({ ...validBody, name: 'n'.repeat(NAME_MAX + 1) });
    expect(!r.ok && r.errors.name).toBeDefined();
  });

  it('collapses line breaks in the name so it cannot break headers', () => {
    const r = parseSubmission({ ...validBody, name: 'Ada\r\nBcc: x@example.com' });
    expect(r.ok && r.value.name).toBe('Ada Bcc: x@example.com');
  });

  it('strips Unicode controls, bidi overrides and address punctuation from the name', () => {
    const r = parseSubmission({ ...validBody, name: 'Ada\u0085Bcc: x <e@v.l>, "q";\u202E\u200B' });
    expect(r.ok && r.value.name).toBe('Ada Bcc: x e@v.l, q;');
  });

  it('rejects an overlong Turnstile token', () => {
    const r = parseSubmission({ ...validBody, 'cf-turnstile-response': 'x'.repeat(2049) });
    expect(!r.ok && r.errors.turnstile).toBeDefined();
  });

  it('defaults a missing type to Other and rejects unknown types', () => {
    const r = parseSubmission({ ...validBody, type: '' });
    expect(r.ok && r.value.type).toBe('Other');
    const bad = parseSubmission({ ...validBody, type: 'Wedding' });
    expect(!bad.ok && bad.errors.type).toMatch(/Commission, Print sale, Licence, Press, Other/);
  });

  it('ignores non-string values', () => {
    const r = parseSubmission({ ...validBody, email: 42, message: ['x'] });
    expect(!r.ok && Object.keys(r.errors).sort()).toEqual(['email', 'message']);
  });
});

describe('parseEnquiryType', () => {
  it('accepts every label and the ?type= slugs', () => {
    for (const t of ENQUIRY_TYPES) expect(parseEnquiryType(t)).toBe(t);
    expect(parseEnquiryType('print-sale')).toBe('Print sale');
    expect(parseEnquiryType('print')).toBe('Print sale');
    expect(parseEnquiryType('LICENSE')).toBe('Licence');
    expect(parseEnquiryType('nope')).toBeUndefined();
  });
});

describe('isValidEmail', () => {
  it.each(['a@b.co', 'first.last+tag@sub.example.org'])('accepts %s', (e) => expect(isValidEmail(e)).toBe(true));
  it.each([
    '',
    'a@b',
    'a b@c.com',
    'a@b.com\r\nBcc: x@y.z',
    '<a@b.com>',
    'a@@b.com',
    `${'a'.repeat(250)}@b.com`,
    'a\u0085b@c.co',
    'a\u202Eb@c.co',
    'jos\u00e9@b.co',
  ])('rejects %j', (e) => expect(isValidEmail(e)).toBe(false));
});

describe('honeypot and normalisation', () => {
  it('detects a filled honeypot', () => {
    expect(isHoneypotFilled({ website: 'http://spam.example' })).toBe(true);
    expect(isHoneypotFilled({ website: '  ' })).toBe(false);
    expect(isHoneypotFilled({})).toBe(false);
  });

  it('strips control characters and normalises line breaks', () => {
    expect(normaliseMessage(' a\r\nb\rc\u0007 ')).toBe('a\nb\nc');
  });
});
