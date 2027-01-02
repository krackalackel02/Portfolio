// Contract with .claude/skills/portfolio-content/content.py: the schema must accept exactly what it
// writes once the TODOs are filled in, and reject its untouched drafts. Runs the real script.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { seriesSchema } from '../../../src/lib/content-schema';
import { parseYamlText } from './fixtures';

const SKILL_DIR = fileURLToPath(new URL('../../../.claude/skills/portfolio-content/', import.meta.url));

/** content.py's merge_yaml output for a made-up folder and photos (meta.json as sync.py writes it). */
function draft(folder: string, slug: string, metas: object[]): string {
  const script = `import json, sys, content
args = json.loads(sys.stdin.read())
print(content.merge_yaml(None, args["slug"], args["folder"], args["metas"])[0], end="")`;
  return execFileSync('python3', ['-c', script], {
    cwd: SKILL_DIR,
    input: JSON.stringify({ folder, slug, metas }),
    encoding: 'utf-8',
  });
}

const meta = (file: string, width: number, sizes: number[], specs: object = {}) => ({
  slug: 'x',
  folder: 'x',
  file,
  width,
  height: Math.round(width / 1.5),
  sizes,
  specs,
});

const fillTodos = (yaml: string) =>
  yaml
    .replace(/^year: "TODO"$/m, 'year: 2026')
    .replace(/^(\s*)alt: "TODO"$/gm, '$1alt: "A made-up description of the photo"')
    .replaceAll('"TODO"', '"Filled in"');

const cases = [
  {
    name: 'gig',
    folder: '2026-11-30 Concert - Lumen Kid',
    slug: '2026-11-30-concert-lumen-kid',
    metas: [
      meta('DSC04120-Edit', 2400, [800, 1600, 2400], {
        camera: 'ILCE-7M4',
        lens: 'FE 35mm F1.8',
        focal: '35mm',
        aperture: 'f/1.8',
        shutter: '1/250s',
        iso: 3200,
      }),
      meta('20260315_140210-1', 1200, [800]),
      meta('DSC00002', 640, [640], { shutter: '2s' }),
      meta('DSC00004', 2400, [400, 800, 1600, 2400]),
      meta('DSC00005', 640, [400, 640]),
    ],
  },
  {
    name: 'series',
    folder: '2026-05-02 Harbour Walk',
    slug: '2026-05-02-harbour-walk',
    metas: [meta('IMG_0412', 2400, [800, 1600, 2400], { camera: 'X100V' })],
  },
  {
    name: 'series',
    folder: 'Portraits',
    slug: 'portraits',
    metas: [meta('DSC00003', 1600, [800, 1600])],
  },
];

describe('content.py drafts', () => {
  it.each(cases)(
    'an untouched $name draft ($folder) is rejected only because of its TODOs',
    async ({ folder, slug, metas }) => {
      const result = seriesSchema.safeParse(await parseYamlText(draft(folder, slug, metas)));
      expect(result.success).toBe(false);
      expect(result.error?.issues.every((i) => i.message.includes('TODO'))).toBe(true);
    },
  );

  it.each(cases)('a $name draft ($folder) with the TODOs filled in passes', async ({ folder, slug, metas, name }) => {
    const data = seriesSchema.parse(await parseYamlText(fillTodos(draft(folder, slug, metas))));
    expect(data.kind).toBe(name);
    expect(data.slug).toBe(slug);
    expect(data.images.map((i) => i.file)).toEqual(metas.map((m) => m.file));
    expect(data.tags).toEqual([]);
  });

  it('an undated folder asks for the year with a clear message', async () => {
    const result = seriesSchema.safeParse(
      await parseYamlText(draft('Portraits', 'portraits', [meta('A', 800, [800])])),
    );
    expect(result.error?.issues.map((i) => `${i.path.join('.')}: ${i.message}`)).toContain(
      'year: still says "TODO": fill it in before publishing (the folder name had no date)',
    );
  });

  it('writes the gig date quoted, and the schema reads it as a date', async () => {
    const yaml = draft('2026-11-30 Concert - Lumen Kid', '2026-11-30-concert-lumen-kid', [meta('A', 800, [800])]);
    expect(yaml).toContain('date: "2026-11-30"');
    const data = seriesSchema.parse(await parseYamlText(fillTodos(yaml)));
    expect(data.date).toEqual(new Date('2026-11-30T00:00:00Z'));
  });

  it('a gig draft passes with the venue and city lines deleted', async () => {
    const yaml = fillTodos(draft('2026-11-30 Concert - Lumen Kid', 'x', [meta('A', 800, [800])]))
      .replace(/^venue: .*\n/m, '')
      .replace(/^city: .*\n/m, '');
    const data = seriesSchema.parse(await parseYamlText(yaml));
    expect(data.kind === 'gig' && [data.venue, data.city]).toEqual([undefined, undefined]);
  });
});
