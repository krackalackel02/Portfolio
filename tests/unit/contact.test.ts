import { describe, expect, it } from 'vitest';
import * as worker from '../../worker/src/validate';
import { readYaml, REPO_CONTENT } from './content/fixtures';
import {
  COPY,
  counter,
  DEFAULT_INSTAGRAM,
  instagramFromSocial,
  instagramFromUrl,
  linkParts,
  makeCopy,
  counterAnnouncement,
  EMAIL_MAX,
  ENQUIRY_TYPES,
  firstErrorField,
  isValidEmail,
  MESSAGE_MAX,
  messageLength,
  NAME_MAX,
  parseEnquiryType,
  resultFromResponse,
  turnstileSize,
  turnstileTheme,
  typeFromQuery,
  validateContact,
} from '../../src/lib/contact';

const valid = { name: 'Alex Example', email: 'alex@example.com', message: 'Hello there', turnstile: 'token' };

describe('contract with the Worker (worker/src/validate.ts)', () => {
  it('uses the same types and limits', () => {
    expect(ENQUIRY_TYPES).toEqual(worker.ENQUIRY_TYPES);
    expect(MESSAGE_MAX).toBe(worker.MESSAGE_MAX);
    expect(NAME_MAX).toBe(worker.NAME_MAX);
    expect(EMAIL_MAX).toBe(worker.EMAIL_MAX);
  });

  it('accepts and rejects the same emails', () => {
    for (const email of [
      'a@b.co',
      'alex@example.com',
      'a+tag@sub.example.org',
      'no-at.example.com',
      'a@b',
      'a b@example.com',
      'a@exämple.com',
      'a<b>@example.com',
      `${'a'.repeat(250)}@b.co`,
    ]) {
      expect(isValidEmail(email), email).toBe(worker.isValidEmail(email));
    }
  });

  it('parses the same type aliases', () => {
    for (const value of ['print', 'Print sale', 'print-sale', 'LICENCE', 'license', 'press', 'other', 'x', '']) {
      expect(parseEnquiryType(value), value).toBe(worker.parseEnquiryType(value));
    }
  });

  it('agrees on what is valid for a normal submission', () => {
    const raw = { ...valid, 'cf-turnstile-response': valid.turnstile };
    expect(worker.parseSubmission(raw).ok).toBe(true);
    expect(validateContact(valid)).toEqual({});
  });
});

describe('typeFromQuery', () => {
  it.each([
    ['?type=print', 'Print sale'],
    ['?type=licence', 'Licence'],
    ['?type=license', 'Licence'],
    ['?type=commission', 'Commission'],
    ['?type=press', 'Press'],
    ['?type=Print%20sale', 'Print sale'],
    ['?type=PRINT-SALE', 'Print sale'],
    ['type=other', 'Other'],
  ])('%s preselects %s', (search, expected) => {
    expect(typeFromQuery(search)).toBe(expected);
  });

  it('falls back to Other when missing or unknown', () => {
    expect(typeFromQuery('')).toBe('Other');
    expect(typeFromQuery('?type=')).toBe('Other');
    expect(typeFromQuery('?type=wedding')).toBe('Other');
    expect(typeFromQuery('?utm=x')).toBe('Other');
  });
});

describe('messageLength', () => {
  it('counts a line break as one character, like maxlength and the Worker', () => {
    expect(messageLength('a\r\nb')).toBe(3);
    expect(messageLength('a\nb')).toBe(3);
    expect(messageLength('  hi  ')).toBe(2);
  });
});

describe('validateContact', () => {
  it('passes valid values', () => {
    expect(validateContact(valid)).toEqual({});
    expect(validateContact({ ...valid, name: '' })).toEqual({});
  });

  it('requires an email, a message and the spam check', () => {
    expect(validateContact({ name: '', email: ' ', message: '  ', turnstile: '' })).toEqual({
      email: 'Enter your email address.',
      message: 'Enter a message.',
      turnstile: 'Complete the spam check.',
    });
  });

  it('rejects a malformed email', () => {
    expect(validateContact({ ...valid, email: 'alex@example' }).email).toBe(
      'Enter a valid email address, like name@example.com.',
    );
  });

  it('enforces the name and message limits', () => {
    expect(validateContact({ ...valid, name: 'n'.repeat(NAME_MAX) })).toEqual({});
    expect(validateContact({ ...valid, name: 'n'.repeat(NAME_MAX + 1) }).name).toBe(
      'Name must be 100 characters or fewer.',
    );
    expect(validateContact({ ...valid, message: 'm'.repeat(MESSAGE_MAX) })).toEqual({});
    expect(validateContact({ ...valid, message: 'm'.repeat(MESSAGE_MAX + 1) }).message).toBe(
      'Message must be 500 characters or fewer (it has 501).',
    );
  });
});

describe('firstErrorField', () => {
  it('follows page order', () => {
    expect(firstErrorField({ turnstile: 'x', message: 'y', email: 'z' })).toBe('email');
    expect(firstErrorField({ turnstile: 'x' })).toBe('turnstile');
    expect(firstErrorField({})).toBeUndefined();
  });
});

describe('counter', () => {
  it('shows the count and characters left', () => {
    expect(counter('')).toEqual({ visible: '0 / 500', left: 500 });
    expect(counter('x'.repeat(450))).toEqual({ visible: '450 / 500', left: 50 });
    expect(counter('a\r\nb').visible).toBe('3 / 500');
  });
});

describe('counterAnnouncement', () => {
  it('says nothing above 50 characters left', () => {
    expect(counterAnnouncement(500, 499)).toBeUndefined();
    expect(counterAnnouncement(52, 51)).toBeUndefined();
  });

  it.each([
    [51, 50, '50 characters left'],
    [26, 25, '25 characters left'],
    [11, 10, '10 characters left'],
    [1, 0, '0 characters left'],
  ])('announces on reaching a threshold (%i to %i)', (before, after, text) => {
    expect(counterAnnouncement(before, after)).toBe(text);
  });

  it('stays quiet between thresholds', () => {
    expect(counterAnnouncement(50, 49)).toBeUndefined();
    expect(counterAnnouncement(30, 26)).toBeUndefined();
    expect(counterAnnouncement(9, 1)).toBeUndefined();
  });

  it('announces once when a paste jumps past several thresholds', () => {
    expect(counterAnnouncement(400, 9)).toBe('9 characters left');
    expect(counterAnnouncement(2, 1)).toBeUndefined();
  });

  it('says nothing when deleting', () => {
    expect(counterAnnouncement(10, 11)).toBeUndefined();
    expect(counterAnnouncement(0, 60)).toBeUndefined();
  });

  it('uses the singular for one character', () => {
    expect(counterAnnouncement(12, 1)).toBe('1 character left');
  });
});

describe('resultFromResponse', () => {
  it('maps 200 ok to the approved success copy', () => {
    expect(resultFromResponse(200, { ok: true, message: 'Worker copy' })).toEqual({
      kind: 'success',
      message: "Thanks, your message is on its way. I'll reply to the email you gave.",
    });
  });

  it('maps 400 validation to field errors, keeping only known fields', () => {
    expect(
      resultFromResponse(400, {
        ok: false,
        error: 'validation',
        fields: { email: 'Enter a valid email address.', bogus: 'x', message: 7 },
      }),
    ).toEqual({ kind: 'fields', message: COPY.fixFields, fields: { email: 'Enter a valid email address.' } });
  });

  it('resets Turnstile when a validation error is about the token', () => {
    const result = resultFromResponse(400, {
      ok: false,
      error: 'validation',
      fields: { turnstile: 'Complete the verification check.' },
    });
    expect(result.kind).toBe('turnstile');
  });

  it('maps 403 turnstile to a reset with a field error', () => {
    expect(resultFromResponse(403, { ok: false, error: 'turnstile', fields: { turnstile: 'x' } })).toEqual({
      kind: 'turnstile',
      message: COPY.turnstileFailed,
      fields: { turnstile: COPY.turnstileFailed },
    });
  });

  it('maps 429 to the rate-limit copy', () => {
    expect(resultFromResponse(429, { ok: false, error: 'rate_limited' })).toEqual({
      kind: 'rate-limited',
      message: 'Too many messages. Please try again in a minute.',
    });
    expect(resultFromResponse(429, undefined)).toEqual({ kind: 'rate-limited', message: COPY.rateLimited });
  });

  it('maps 429 daily_limit to the daily-limit copy with the email address', () => {
    expect(resultFromResponse(429, { ok: false, error: 'daily_limit', message: 'x' })).toEqual({
      kind: 'rate-limited',
      message:
        "You've sent the most messages allowed for today. Please try again tomorrow, email hello@paulkallarackel.com, or DM me on Instagram @kalla.snaps.",
    });
  });

  it.each([
    [500, { ok: false, error: 'misconfigured' }],
    [502, { ok: false, error: 'send_failed' }],
    [502, { ok: false, error: 'turnstile_unavailable' }],
    [503, { ok: false, error: 'unavailable' }],
    [403, { ok: false, error: 'origin' }],
    [413, { ok: false, error: 'payload_too_large' }],
    [415, { ok: false, error: 'unsupported_media_type' }],
    [400, { ok: false, error: 'bad_request' }],
    [400, { ok: false, error: 'validation', fields: {} }],
    [200, { ok: false }],
    [200, 'not json'],
    [0, undefined],
  ])('maps %s %j to the email fallback', (status, body) => {
    expect(resultFromResponse(status, body)).toEqual({ kind: 'failed', message: COPY.failed });
  });

  it('the failure copy names the email address', () => {
    expect(COPY.failed).toContain('hello@paulkallarackel.com');
  });
});

describe('turnstileSize', () => {
  it('uses compact only when the 300px widget would not fit', () => {
    expect(turnstileSize(361)).toBe('normal');
    expect(turnstileSize(300)).toBe('normal');
    expect(turnstileSize(299)).toBe('compact');
    expect(turnstileSize(280)).toBe('compact');
    expect(turnstileSize(0)).toBe('normal'); // not laid out yet
  });
});

describe('turnstileTheme', () => {
  it('follows data-theme, else auto', () => {
    expect(turnstileTheme('dark')).toBe('dark');
    expect(turnstileTheme('light')).toBe('light');
    expect(turnstileTheme(null)).toBe('auto');
    expect(turnstileTheme('sepia')).toBe('auto');
  });
});

describe('Instagram as the other way to get in touch', () => {
  it('reads the handle from a profile URL', () => {
    expect(instagramFromUrl('https://www.instagram.com/kalla.snaps/')).toEqual({
      url: 'https://www.instagram.com/kalla.snaps/',
      handle: '@kalla.snaps',
    });
    expect(instagramFromUrl('https://instagram.com/example_user')?.handle).toBe('@example_user');
    expect(instagramFromUrl('https://example.com/kalla.snaps')).toBeUndefined();
    expect(instagramFromUrl('https://www.instagram.com/')).toBeUndefined();
    expect(instagramFromUrl('not a url')).toBeUndefined();
  });

  it('finds the Instagram link in social', () => {
    expect(
      instagramFromSocial([
        { label: 'Site', url: 'https://example.com/' },
        { label: 'Insta', url: 'https://www.instagram.com/example.user/' },
      ])?.handle,
    ).toBe('@example.user');
    expect(instagramFromSocial([])).toBeUndefined();
    expect(instagramFromSocial()).toBeUndefined();
  });

  it('the default matches content/site.yaml', async () => {
    const site = (await readYaml(new URL('site.yaml', REPO_CONTENT))) as { social: { label: string; url: string }[] };
    expect(instagramFromSocial(site.social)).toEqual(DEFAULT_INSTAGRAM);
  });

  it('every fallback line offers email and Instagram', () => {
    const copy = makeCopy({ url: 'https://www.instagram.com/example.user/', handle: '@example.user' });
    for (const key of ['fallback', 'noJs', 'dailyLimit', 'turnstileUnavailable', 'failed'] as const) {
      expect(copy[key], key).toContain('hello@paulkallarackel.com');
      expect(copy[key], key).toContain('DM me on Instagram @example.user');
    }
    expect(copy.fallback).toBe(
      'Prefer email? Write to hello@paulkallarackel.com, or DM me on Instagram @example.user.',
    );
  });

  it('the failure message uses the given copy', () => {
    const copy = makeCopy({ url: 'https://www.instagram.com/example.user/', handle: '@example.user' });
    expect(resultFromResponse(500, undefined, copy).message).toBe(copy.failed);
  });
});

describe('linkParts', () => {
  it('links the email address and the handle, in order', () => {
    expect(linkParts(COPY.fallback)).toEqual([
      { text: 'Prefer email? Write to ' },
      { text: 'hello@paulkallarackel.com', href: 'mailto:hello@paulkallarackel.com' },
      { text: ', or DM me on Instagram ' },
      { text: '@kalla.snaps', href: 'https://www.instagram.com/kalla.snaps/' },
      { text: '.' },
    ]);
  });

  it('leaves text without either untouched', () => {
    expect(linkParts('Thanks.')).toEqual([{ text: 'Thanks.' }]);
    expect(linkParts('')).toEqual([]);
  });
});
