import { describe, expect, it } from 'vitest';
import { paragraphs } from '../../src/lib/paragraphs';

describe('paragraphs', () => {
  it('splits at blank lines and joins wrapped lines', () => {
    expect(paragraphs('One line\nwrapped.\n\nTwo.\n   \n\nThree.')).toEqual(['One line wrapped.', 'Two.', 'Three.']);
  });

  it('handles Windows line endings, surrounding space and empty text', () => {
    expect(paragraphs('  A.\r\n\r\nB.  ')).toEqual(['A.', 'B.']);
    expect(paragraphs('\n\n')).toEqual([]);
  });
});
