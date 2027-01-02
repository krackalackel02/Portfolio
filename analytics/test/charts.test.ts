import { describe, expect, it } from 'vitest';
import {
  arcPath,
  donut,
  esc,
  EXIT,
  fillDays,
  hbars,
  linearScale,
  mapDots,
  niceTicks,
  OTHER_PAGES,
  pieAngles,
  sankeyLayout,
  sankeySvg,
  timeChart,
  topSlices,
  visitPaths,
  worldMap,
} from '../src/charts';
import { COUNTRY_POINTS, LAND_PATH, MAP_HEIGHT, MAP_LAT_TOP, MAP_SCALE, MAP_WIDTH, project } from '../src/world';

const NOW = Date.UTC(2027, 0, 2, 15, 0);

describe('scales', () => {
  it('maps a domain linearly onto a range, including inverted ranges', () => {
    const y = linearScale([0, 100], [200, 0]);
    expect(y(0)).toBe(200);
    expect(y(50)).toBe(100);
    expect(y(100)).toBe(0);
    expect(linearScale([5, 5], [10, 20])(7)).toBe(10);
  });

  it('picks round ticks of 1, 2 or 5 × 10^n that reach the maximum', () => {
    expect(niceTicks(17)).toEqual([0, 5, 10, 15, 20]);
    expect(niceTicks(212)).toEqual([0, 100, 200, 300]);
    expect(niceTicks(3)).toEqual([0, 1, 2, 3]);
    expect(niceTicks(0)).toEqual([0, 1]);
    for (const max of [1, 7, 49, 1234, 99999]) {
      const t = niceTicks(max);
      expect(t[0]).toBe(0);
      expect(t[t.length - 1]).toBeGreaterThanOrEqual(max);
    }
  });
});

describe('fillDays and timeChart', () => {
  it('fills every UTC day of the range, ending today, with zeros where there is no row', () => {
    const days = fillDays([{ day: '2027-01-01 00:00:00', visits: 3, pageviews: 9 }], 7, NOW);
    expect(days).toHaveLength(7);
    expect(days[0]?.day).toBe('2026-12-27');
    expect(days[6]).toEqual({ day: '2027-01-02', visits: 0, pageviews: 0 });
    expect(days[5]).toEqual({ day: '2027-01-01', visits: 3, pageviews: 9 });
  });

  it('draws an area, two lines, an end label and a hover title per day', () => {
    const svg = timeChart(fillDays([{ day: '2027-01-02', visits: 4, pageviews: 11 }], 7, NOW));
    expect(svg).toContain('class="area s1"');
    expect(svg.match(/class="line s[12]"/g)).toHaveLength(2);
    expect(svg.match(/<rect class="hit"/g)).toHaveLength(7);
    expect(svg).toContain('<title>2027-01-02: 4 visits, 11 pageviews</title>');
    expect(svg).toMatch(/role="img" aria-labelledby="time-t"/);
  });

  it('asks for a longer range when there is a single day', () => {
    expect(timeChart(fillDays([], 1, NOW))).toContain('7 days or more');
  });
});

describe('pie angles and donuts', () => {
  it('splits the full circle by share, clockwise from the top', () => {
    const a = pieAngles([1, 1, 2]);
    expect(a.map((x) => x.share)).toEqual([0.25, 0.25, 0.5]);
    expect(a[0]?.start).toBe(0);
    expect(a[1]?.start).toBeCloseTo(Math.PI / 2);
    expect(a[2]?.end).toBeCloseTo(2 * Math.PI);
    expect(pieAngles([0, 0]).every((x) => x.share === 0)).toBe(true);
  });

  it('draws arcs that start at 12 o’clock and use the large-arc flag past half a turn', () => {
    const [quarter, half] = pieAngles([1, 3]);
    expect(arcPath(80, 80, 48, 76, quarter!)).toMatch(/^M80 4A76 76 0 0 1 156 80/);
    expect(arcPath(80, 80, 48, 76, half!)).toContain('A76 76 0 1 1');
    // A single slice is drawn just short of a full turn, so the arc is still visible.
    expect(arcPath(80, 80, 48, 76, pieAngles([5])[0]!)).toContain('A76 76 0 1 1');
  });

  it('keeps five slices and folds the rest into Other', () => {
    const slices = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((label, i) => ({ label, value: 10 - i }));
    const top = topSlices(slices);
    expect(top.map((s) => s.label)).toEqual(['a', 'b', 'c', 'd', 'e', 'Other']);
    expect(top[5]?.value).toBe(5 + 4);
    expect(topSlices(slices.slice(0, 6))).toHaveLength(6);
  });

  it('renders a legend with percentages and escapes labels', () => {
    const html = donut(
      'Browsers',
      [
        { label: 'Safari', value: 3 },
        { label: '<b>', value: 1 },
      ],
      'br',
    );
    expect(html).toContain('75%');
    expect(html).toContain('25%');
    expect(html).toContain('&lt;b&gt;');
    expect(html).not.toContain('<b>');
    expect(donut('x', [], 'x')).toContain('No data yet');
  });
});

describe('hbars', () => {
  it('scales bar length to the largest value and labels the tip', () => {
    const svg = hbars(
      'Pages',
      [
        { label: '/', value: 10 },
        { label: '/gallery', value: 5 },
      ],
      'p',
    );
    const widths = [...svg.matchAll(/class="bar s1" d="M200 [\d.]+h([\d.]+)a/g)].map((m) => Number(m[1]));
    expect(widths[0]).toBeCloseTo(2 * (widths[1]! + 4) - 4, 0);
    expect(svg).toContain('<title>/gallery: 5</title>');
  });
});

describe('map projection', () => {
  it('is equirectangular, clamped to the map latitudes', () => {
    expect(project(-180, MAP_LAT_TOP)).toEqual([0, 0]);
    expect(project(0, 0)).toEqual([180 * MAP_SCALE, MAP_LAT_TOP * MAP_SCALE]);
    expect(project(180, -90)).toEqual([MAP_WIDTH, MAP_HEIGHT]);
    expect(project(10, 89)[1]).toBe(0);
  });

  it('has points for the common countries and an outline path', () => {
    for (const c of ['NL', 'GB', 'US', 'DE', 'FR', 'BE', 'SG', 'LU']) expect(COUNTRY_POINTS[c], c).toBeDefined();
    const [x, y] = project(...(COUNTRY_POINTS.NL as [number, number]));
    expect(x).toBeGreaterThan(360);
    expect(y).toBeLessThan(80);
    expect(LAND_PATH).toMatch(/^M\d/);
    expect(LAND_PATH.length).toBeLessThan(30_000);
  });

  it('sizes dots by the square root of visits and drops unknown countries', () => {
    const dots = mapDots([
      { country: 'NL', visits: 100 },
      { country: 'GB', visits: 25 },
      { country: 'XX', visits: 50 },
      { country: '', visits: 9 },
    ]);
    expect(dots.map((d) => d.country)).toEqual(['NL', 'GB']);
    expect(dots[0]?.r).toBe(20);
    expect(dots[1]?.r).toBe(10);
    expect(
      mapDots([
        { country: 'NL', visits: 100 },
        { country: 'BE', visits: 1 },
      ])[1]?.r,
    ).toBe(4);
  });

  it('labels dots with their number and adds a Europe inset when there are European visits', () => {
    const svg = worldMap(
      [
        { country: 'NL', visits: 34 },
        { country: 'US', visits: 3 },
      ],
      (c) => `name-${c}`,
    );
    expect(svg).toContain('<title>name-NL: 34 visits</title>');
    expect(svg).toContain('>34</text>');
    expect(svg).toContain('<use href="#land"/>');
    expect(worldMap([{ country: 'US', visits: 3 }], String)).not.toContain('<use');
  });
});

describe('page flow', () => {
  const rows = (visits: Record<string, string[]>) =>
    Object.entries(visits).flatMap(([visit, paths]) => paths.map((path) => ({ visit, path })));

  it('turns ordered rows into paths without repeats, cut to four pages, ending in exit', () => {
    const paths = visitPaths(
      rows({ a: ['/', '/', '/gallery'], b: ['/about'], c: ['/', '/1', '/2', '/3', '/4', '/5'] }).concat([
        { visit: '', path: '/' },
      ]),
    );
    expect(paths).toEqual([
      ['/', '/gallery', EXIT],
      ['/about', EXIT],
      ['/', '/1', '/2', '/3', EXIT],
    ]);
  });

  it('lays out columns per step, with node heights and link widths on one scale', () => {
    const paths = visitPaths(rows({ a: ['/', '/gallery'], b: ['/', '/gallery'], c: ['/', '/about'], d: ['/gallery'] }));
    const l = sankeyLayout(paths, { width: 400, height: 200, gap: 10 });
    const node = (id: string) => l.nodes.find((n) => n.id === id)!;
    expect(node('0:/').value).toBe(3);
    expect(node('0:/gallery').value).toBe(1);
    expect(node('1:/gallery').value).toBe(2);
    expect(node('2:(exit)').value).toBe(3);
    expect(node('0:/').x).toBe(0);
    expect(node('2:(exit)').x).toBe(390);
    // The busiest column holds 4 visits; the column with most nodes (3) has 2 gaps: k = (200 - 20) / 4.
    expect(node('0:/').h).toBeCloseTo(3 * 45, 1);
    const link = l.links.find((k) => k.source === '0:/' && k.target === '1:/gallery')!;
    expect(link.value).toBe(2);
    expect(link.width).toBeCloseTo(2 * 45, 1);
    // Bands leaving a node stack inside it.
    const out = l.links.filter((k) => k.source === '0:/').sort((a, b) => a.y0 - b.y0);
    expect(out[0]!.y0 - out[0]!.width / 2).toBeCloseTo(node('0:/').y, 1);
    const total = out.reduce((a, k) => a + k.width, 0);
    expect(total).toBeCloseTo(node('0:/').h, 0);
  });

  it('folds pages beyond the top few of a step into Other pages, and exits go last', () => {
    const paths = visitPaths(rows(Object.fromEntries(['/a', '/b', '/c'].map((p, i) => [`v${i}`, [p]]))));
    const l = sankeyLayout(paths, { perStep: 2 });
    expect(l.nodes.filter((n) => n.step === 0).map((n) => n.label)).toEqual(['/a', '/b', OTHER_PAGES]);
    expect(sankeySvg(l)).toContain('Entry page');
    expect(sankeySvg(sankeyLayout([]))).toContain('No visits');
  });
});

describe('esc', () => {
  it('escapes HTML', () => {
    expect(esc(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  });
});
