import { describe, expect, it } from 'vitest';
import { buildEmail, FROM_NAME, subjectFor } from '../src/email';
import type { Submission } from '../src/validate';

const base: Submission = {
  name: 'Ada Example',
  email: 'visitor@example.com',
  type: 'Print sale',
  message: 'Line one\nLine two',
  turnstileToken: 'tok',
};
const addresses = { from: 'no-reply@paulkallarackel.com', to: 'owner@example.com' };

describe('buildEmail', () => {
  it('sends from no-reply to the owner with the visitor as reply-to', () => {
    const m = buildEmail(base, addresses);
    expect(m.from).toEqual({ email: 'no-reply@paulkallarackel.com', name: FROM_NAME });
    expect(m.to).toBe('owner@example.com');
    expect(m.replyTo).toEqual({ email: 'visitor@example.com', name: 'Ada Example' });
    expect(m.subject).toBe('[Print sale] from Ada Example');
    expect(m.text).toContain('Enquiry type: Print sale');
    expect(m.text).toContain('Line one\nLine two');
    expect(m.text).not.toContain('tok');
  });

  it('uses the email for the subject and a plain reply-to when there is no name', () => {
    const m = buildEmail({ ...base, name: '' }, addresses);
    expect(m.subject).toBe('[Print sale] from visitor@example.com');
    expect(m.replyTo).toBe('visitor@example.com');
    expect(m.text).toContain('Name: (not given)');
  });

  it('builds the subject as [type] from name-or-email', () => {
    expect(subjectFor({ type: 'Press', name: '', email: 'a@b.co' })).toBe('[Press] from a@b.co');
  });
});
