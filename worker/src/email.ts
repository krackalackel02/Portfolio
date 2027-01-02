// Builds the structured message for the Email Service `send_email` binding.
import type { Submission } from './validate';

export const FROM_NAME = 'Portfolio contact form';

export function subjectFor(s: Pick<Submission, 'type' | 'name' | 'email'>): string {
  return `[${s.type}] from ${s.name || s.email}`;
}

export function buildEmail(s: Submission, addresses: { from: string; to: string }): EmailMessageBuilder {
  const text = [
    `Enquiry type: ${s.type}`,
    `Name: ${s.name || '(not given)'}`,
    `Email: ${s.email}`,
    '',
    s.message,
    '',
    '--',
    'Sent from the contact form. Reply to this email to answer the visitor directly.',
  ].join('\n');

  return {
    from: { email: addresses.from, name: FROM_NAME },
    to: addresses.to,
    replyTo: s.name ? { email: s.email, name: s.name } : s.email,
    subject: subjectFor(s),
    text,
  };
}
