/**
 * Pure logic for the contact form on /contact (spec §9): the enquiry types, a browser-side mirror of the
 * Worker's validation (worker/src/validate.ts), `?type=` parsing, the character counter, and mapping the
 * Worker's responses (docs/CONTACT.md) to what the form shows. No DOM, so every rule is unit-tested.
 * contact.test.ts checks the shared constants against the Worker's.
 */

export const ENQUIRY_TYPES = ['Commission', 'Print sale', 'Licence', 'Press', 'Other'] as const;
export type EnquiryType = (typeof ENQUIRY_TYPES)[number];

/** Selected when the URL has no (or an unknown) `?type=`. The Worker defaults to it too. */
export const DEFAULT_ENQUIRY_TYPE: EnquiryType = 'Other';

export const MESSAGE_MAX = 500;
export const NAME_MAX = 100;
export const EMAIL_MAX = 254;
/**
 * The counter is announced to screen readers only within 50 characters of the limit (spec §9), and then
 * only as the count reaches each of these, so typing doesn't trigger an announcement per key.
 */
export const COUNTER_THRESHOLDS = [50, 25, 10, 0] as const;

export const CONTACT_EMAIL = 'hello@paulkallarackel.com';

/** Instagram as the other way to get in touch: the profile URL and the handle shown, e.g. "@kalla.snaps". */
export interface Instagram {
  url: string;
  handle: string;
}

/** The handle from an Instagram profile URL (`https://www.instagram.com/kalla.snaps/` → `@kalla.snaps`). */
export function instagramFromUrl(url: string): Instagram | undefined {
  try {
    const parsed = new URL(url);
    if (!/(^|\.)instagram\.com$/.test(parsed.hostname)) return undefined;
    const name = parsed.pathname.split('/').find(Boolean);
    return name ? { url, handle: `@${name}` } : undefined;
  } catch {
    return undefined;
  }
}

/** The first instagram.com profile in `social` from content/site.yaml. */
export function instagramFromSocial(social: readonly { label: string; url: string }[] = []): Instagram | undefined {
  for (const link of social) {
    const found = instagramFromUrl(link.url);
    if (found) return found;
  }
  return undefined;
}

/** Used when site.yaml has no Instagram link (and in tests). Kept equal to it by contact.test.ts. */
export const DEFAULT_INSTAGRAM: Instagram = { url: 'https://www.instagram.com/kalla.snaps/', handle: '@kalla.snaps' };

/** The site's copy for the form. Every "get in touch another way" line offers email and Instagram. */
export function makeCopy(instagram: Instagram = DEFAULT_INSTAGRAM) {
  const dm = `DM me on Instagram ${instagram.handle}`;
  return {
    intro: "Have a gig, a print or a photo in mind? Send a note and I'll get back to you.",
    privacy: 'Your message is used only to reply to you. Nothing is stored.',
    fallback: `Prefer email? Write to ${CONTACT_EMAIL}, or ${dm}.`,
    noJs: `The form's spam check needs JavaScript. Without it, please email me at ${CONTACT_EMAIL} or ${dm} instead.`,
    sending: 'Sending your message…',
    success: "Thanks, your message is on its way. I'll reply to the email you gave.",
    fixFields: 'Some fields need a look. Fix them and send again.',
    rateLimited: 'Too many messages. Please try again in a minute.',
    dailyLimit: `You've sent the most messages allowed for today. Please try again tomorrow, email ${CONTACT_EMAIL}, or ${dm}.`,
    turnstileFailed: 'The spam check failed. Please try it again, then send.',
    turnstileUnavailable: `The spam check couldn't load, so the form can't be sent. Please email ${CONTACT_EMAIL} or ${dm} instead.`,
    failed: `Something went wrong and your message wasn't sent. Please email ${CONTACT_EMAIL} or ${dm} instead.`,
  } as const;
}

export type Copy = ReturnType<typeof makeCopy>;
export const COPY: Copy = makeCopy();

/** The pieces of a message to turn into links: the email address and the Instagram handle. */
export interface TextPart {
  text: string;
  href?: string;
}

/** Splits copy into plain text and links (email → mailto, handle → profile), in order. */
export function linkParts(text: string, instagram: Instagram = DEFAULT_INSTAGRAM): TextPart[] {
  const targets = [
    { text: CONTACT_EMAIL, href: `mailto:${CONTACT_EMAIL}` },
    { text: instagram.handle, href: instagram.url },
  ];
  const parts: TextPart[] = [];
  let rest = text;
  while (rest) {
    let next: { index: number; target: (typeof targets)[number] } | undefined;
    for (const target of targets) {
      const index = rest.indexOf(target.text);
      if (index >= 0 && (!next || index < next.index)) next = { index, target };
    }
    if (!next) {
      parts.push({ text: rest });
      break;
    }
    if (next.index > 0) parts.push({ text: rest.slice(0, next.index) });
    parts.push({ text: next.target.text, href: next.target.href });
    rest = rest.slice(next.index + next.target.text.length);
  }
  return parts;
}

/** Field names the form posts (the same as the Worker's). `website` is the honeypot. */
export type FieldName = 'name' | 'email' | 'type' | 'message' | 'turnstile';
export type FieldErrors = Partial<Record<FieldName, string>>;

/** Fields in the order they appear on the page, so focus goes to the first one with an error. */
export const FIELD_ORDER: readonly FieldName[] = ['name', 'email', 'type', 'message', 'turnstile'];

// `?type=` slugs and labels, case-insensitive. The same aliases the Worker accepts.
const TYPE_ALIASES: Record<string, EnquiryType> = {
  commission: 'Commission',
  'print sale': 'Print sale',
  'print-sale': 'Print sale',
  print: 'Print sale',
  licence: 'Licence',
  license: 'Licence',
  press: 'Press',
  other: 'Other',
};

// The Worker's rule: printable ASCII only, one @, no header-breaking characters, a dot in the domain.
const EMAIL_RE = /^[^\s@<>()[\]",;:\\]+@[^\s@<>()[\]",;:\\]+\.[^\s@<>()[\]",;:\\]+$/;
const PRINTABLE_ASCII_RE = /^[\x21-\x7E]+$/;

export function parseEnquiryType(value: string | null | undefined): EnquiryType | undefined {
  return value ? TYPE_ALIASES[value.trim().toLowerCase()] : undefined;
}

/** The type to preselect for a URL query string such as `?type=print`. Unknown values fall back to Other. */
export function typeFromQuery(search: string): EnquiryType {
  return parseEnquiryType(new URLSearchParams(search).get('type')) ?? DEFAULT_ENQUIRY_TYPE;
}

export function isValidEmail(value: string): boolean {
  return value.length <= EMAIL_MAX && PRINTABLE_ASCII_RE.test(value) && EMAIL_RE.test(value);
}

/** Message length as the Worker and the browser's `maxlength` count it: a line break is one character. */
export function messageLength(value: string): number {
  return value.replace(/\r\n?/g, '\n').trim().length;
}

export interface ContactValues {
  name: string;
  email: string;
  message: string;
  /** The Turnstile token, empty until the check passes. */
  turnstile: string;
}

/** The Worker's field checks, run before sending so most mistakes show without a round trip. */
export function validateContact(values: ContactValues): FieldErrors {
  const errors: FieldErrors = {};
  if (values.name.trim().length > NAME_MAX) errors.name = `Name must be ${NAME_MAX} characters or fewer.`;

  const email = values.email.trim();
  if (email === '') errors.email = 'Enter your email address.';
  else if (!isValidEmail(email)) errors.email = 'Enter a valid email address, like name@example.com.';

  const length = messageLength(values.message);
  if (length === 0) errors.message = 'Enter a message.';
  else if (length > MESSAGE_MAX)
    errors.message = `Message must be ${MESSAGE_MAX} characters or fewer (it has ${length}).`;

  if (values.turnstile.trim() === '') errors.turnstile = 'Complete the spam check.';
  return errors;
}

/** The first field with an error, in page order. */
export function firstErrorField(errors: FieldErrors): FieldName | undefined {
  return FIELD_ORDER.find((field) => errors[field]);
}

export interface Counter {
  /** Always shown under the message box, e.g. "12 / 500". */
  visible: string;
  /** Characters left (negative when over, which maxlength normally prevents). */
  left: number;
}

export function counter(value: string): Counter {
  const used = messageLength(value);
  return { visible: `${used} / ${MESSAGE_MAX}`, left: MESSAGE_MAX - used };
}

const charactersLeft = (left: number) => `${Math.max(left, 0)} ${left === 1 ? 'character' : 'characters'} left`;

/**
 * What the live region should say when the count goes from `previousLeft` to `left`: the new count when
 * it has just reached or passed a threshold (50, 25, 10, 0) on the way down, else undefined (say nothing).
 * A paste that jumps past several thresholds announces once.
 */
export function counterAnnouncement(previousLeft: number, left: number): string | undefined {
  const crossed = COUNTER_THRESHOLDS.some((t) => left <= t && previousLeft > t);
  return crossed ? charactersLeft(left) : undefined;
}

/** What the form shows after a submission. */
export type SubmitResult =
  | { kind: 'success'; message: string }
  /** Field errors: show each next to its field and focus the first. */
  | { kind: 'fields'; message: string; fields: FieldErrors }
  | { kind: 'rate-limited'; message: string }
  /** Turnstile rejected the token: reset the widget so the visitor can try again. */
  | { kind: 'turnstile'; message: string; fields: FieldErrors }
  /** Anything else: show the email link instead. */
  | { kind: 'failed'; message: string };

interface WorkerBody {
  ok?: unknown;
  error?: unknown;
  fields?: unknown;
}

const FIELD_NAMES = new Set<string>(FIELD_ORDER);

function fieldsFrom(body: WorkerBody | undefined): FieldErrors {
  const fields: FieldErrors = {};
  if (body && typeof body.fields === 'object' && body.fields !== null) {
    for (const [key, value] of Object.entries(body.fields)) {
      if (FIELD_NAMES.has(key) && typeof value === 'string' && value.trim()) fields[key as FieldName] = value;
    }
  }
  return fields;
}

/** Why the form didn't reach the Worker: it timed out, or the network failed. Both show the email link. */
export const NETWORK_ERROR = 0;

/**
 * Maps the Worker's status and JSON body (docs/CONTACT.md, "API contract") to what the form shows. The
 * visitor sees the site's own copy, not the Worker's messages, except per-field errors. A network error
 * or unreadable body is `status: 0` / `body: undefined`.
 */
export function resultFromResponse(status: number, body: unknown, copy: Copy = COPY): SubmitResult {
  const data = typeof body === 'object' && body !== null ? (body as WorkerBody) : undefined;
  if (status >= 200 && status < 300 && data?.ok === true) return { kind: 'success', message: copy.success };
  if (status === 429) {
    // The Worker's daily limits (5 sent or 10 attempts a day) say `daily_limit`; any other 429 is the per-minute limit.
    const message = data?.error === 'daily_limit' ? copy.dailyLimit : copy.rateLimited;
    return { kind: 'rate-limited', message };
  }
  if (data?.error === 'turnstile') {
    return { kind: 'turnstile', message: copy.turnstileFailed, fields: { turnstile: copy.turnstileFailed } };
  }
  if (status === 400 && data?.error === 'validation') {
    const fields = fieldsFrom(data);
    if (Object.keys(fields).length > 0) {
      // A token the Worker rejected as missing or too long can't be reused: reset the widget too.
      if (fields.turnstile) return { kind: 'turnstile', message: copy.fixFields, fields };
      return { kind: 'fields', message: copy.fixFields, fields };
    }
  }
  return { kind: 'failed', message: copy.failed };
}

/** Turnstile's two fixed sizes, and the height to reserve for each so the layout doesn't jump. */
export const TURNSTILE_SIZES = {
  normal: { width: 300, height: 65 },
  compact: { width: 150, height: 140 },
} as const;
export type TurnstileSize = keyof typeof TURNSTILE_SIZES;

/** `normal` when the 300px widget fits the box, else `compact`, so the smallest phones don't scroll sideways. */
export function turnstileSize(boxWidth: number): TurnstileSize {
  return boxWidth > 0 && boxWidth < TURNSTILE_SIZES.normal.width ? 'compact' : 'normal';
}

/** The widget's theme: the site's chosen theme (`data-theme` on <html>), else follow the system. */
export function turnstileTheme(dataTheme: string | null | undefined): 'light' | 'dark' | 'auto' {
  return dataTheme === 'light' || dataTheme === 'dark' ? dataTheme : 'auto';
}
