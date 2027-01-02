import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THEME_COLOR } from '../../src/lib/theme';

// Guards WCAG AA contrast for the colour tokens in both themes (axe in the e2e suite checks rendered pages).
const css = readFileSync(new URL('../../src/styles/global.css', import.meta.url), 'utf8');

function tokens(block: string): Record<string, string> {
  return Object.fromEntries([...block.matchAll(/--color-(\w+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const light = tokens(css.match(/@theme \{[\s\S]*?\n\}/)![0]);
const dark = tokens(css.match(/:root\[data-theme='dark'\] \{[\s\S]*?\}/)![0]);
const systemDark = tokens(css.match(/:root:not\(\[data-theme\]\) \{[\s\S]*?\}/)![0]);

describe.each([
  ['light', light],
  ['dark', dark],
])('%s theme tokens', (_name, t) => {
  it('text meets AA (4.5:1) on paper and on the image block', () => {
    for (const fg of ['ink', 'muted']) {
      for (const bg of ['paper', 'block']) {
        expect(contrast(t[fg], t[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('the error colour meets AA (4.5:1) for text on paper and on the image block', () => {
    expect(t.error).toBeDefined();
    expect(contrast(t.error, t.paper), 'error on paper').toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.error, t.block), 'error on block').toBeGreaterThanOrEqual(4.5);
  });

  it('the focus ring (ink) meets 3:1 against paper', () => {
    expect(contrast(t.ink, t.paper)).toBeGreaterThanOrEqual(3);
  });
});

describe('error colour', () => {
  it('has the recorded contrast ratios', () => {
    expect(contrast(light.error, light.paper)).toBeCloseTo(6.54, 1);
    expect(contrast(dark.error, dark.paper)).toBeCloseTo(8.27, 1);
  });
});

describe('dark theme', () => {
  it('uses the same values for the data-theme and system-preference paths', () => {
    expect(systemDark).toEqual(dark);
  });
});

describe('theme-color', () => {
  it('matches --color-paper in each theme', () => {
    expect(THEME_COLOR.light).toBe(light.paper);
    expect(THEME_COLOR.dark).toBe(dark.paper);
  });
});

describe('cascade layers', () => {
  it('keeps every :root rule inside a layer, so the dark and reduced-motion overrides can win', () => {
    // Strip @layer blocks by brace counting, then look for any remaining :root rule.
    let depth = 0;
    let inLayer = 0;
    let unlayered = '';
    for (let i = 0; i < css.length; i++) {
      if (css.startsWith('@layer', i) && depth === 0) inLayer = 1;
      const ch = css[i];
      if (ch === '{') depth++;
      if (ch === '}') {
        depth--;
        if (depth === 0 && inLayer) {
          inLayer = 0;
          continue;
        }
      }
      if (!inLayer) unlayered += ch;
    }
    expect(unlayered).not.toMatch(/(^|\n)\s*:root\s*\{/);
  });
});
