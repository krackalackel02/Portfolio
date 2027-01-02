// Pure validation for a contact submission. No I/O, so every rule is unit-tested directly.

export const ENQUIRY_TYPES = ['Commission', 'Print sale', 'Licence', 'Press', 'Other'] as const;
export type EnquiryType = (typeof ENQUIRY_TYPES)[number];

export const MESSAGE_MAX = 500;
export const NAME_MAX = 100;
export const EMAIL_MAX = 254;

/** Field names the form posts. `website` is the honeypot: people never see it, bots fill it. */
export const FIELDS = {
  name: 'name',
  email: 'email',
  type: 'type',
  message: 'message',
  honeypot: 'website',
  // The Turnstile widget adds this hidden input to the form by itself.
  turnstile: 'cf-turnstile-response',
} as const;

export type FieldName = 'name' | 'email' | 'type' | 'message' | 'turnstile';
export type FieldErrors = Partial<Record<FieldName, string>>;

export interface Submission {
  name: string;
  email: string;
  type: EnquiryType;
  message: string;
  turnstileToken: string;
}

export type ParseResult = { ok: true; value: Submission } | { ok: false; errors: FieldErrors };

// `?type=` slugs on the site map to the labels, so both forms are accepted.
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

// Deliberately simple: one @, no whitespace or header-breaking characters, a dot in the domain.
const EMAIL_RE = /^[^\s@<>()[\]",;:\\]+@[^\s@<>()[\]",;:\\]+\.[^\s@<>()[\]",;:\\]+$/;
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** True when the honeypot field has anything in it. */
export function isHoneypotFilled(raw: Record<string, unknown>): boolean {
  return str(raw[FIELDS.honeypot]).trim() !== '';
}

export function parseEnquiryType(value: string): EnquiryType | undefined {
  return TYPE_ALIASES[value.trim().toLowerCase()];
}

export function isValidEmail(value: string): boolean {
  return value.length <= EMAIL_MAX && EMAIL_RE.test(value);
}

/**
 * Message length as the browser's `maxlength` counts it: a textarea submits line breaks as
 * CRLF but counts them as one character, so normalise before counting.
 */
export function normaliseMessage(value: string): string {
  return value.replace(/\r\n?/g, '\n').replace(CONTROL_RE, '').trim();
}

export function parseSubmission(raw: Record<string, unknown>): ParseResult {
  const errors: FieldErrors = {};

  // Names go into the subject and display name, so collapse all whitespace to single spaces.
  const name = str(raw[FIELDS.name]).replace(CONTROL_RE, '').replace(/\s+/g, ' ').trim();
  if (name.length > NAME_MAX) errors.name = `Name must be ${NAME_MAX} characters or fewer.`;

  const email = str(raw[FIELDS.email]).trim();
  if (email === '') errors.email = 'Enter your email address.';
  else if (!isValidEmail(email)) errors.email = 'Enter a valid email address, like name@example.com.';

  const typeRaw = str(raw[FIELDS.type]);
  const type = typeRaw.trim() === '' ? 'Other' : parseEnquiryType(typeRaw);
  if (!type) errors.type = `Choose one of: ${ENQUIRY_TYPES.join(', ')}.`;

  const message = normaliseMessage(str(raw[FIELDS.message]));
  if (message === '') errors.message = 'Enter a message.';
  else if (message.length > MESSAGE_MAX)
    errors.message = `Message must be ${MESSAGE_MAX} characters or fewer (it has ${message.length}).`;

  const turnstileToken = str(raw[FIELDS.turnstile]).trim();
  if (turnstileToken === '') errors.turnstile = 'Complete the verification check.';

  if (Object.keys(errors).length > 0 || !type) return { ok: false, errors };
  return { ok: true, value: { name, email, type, message, turnstileToken } };
}
