// Server-side SVG charts for the dashboard. Pure functions: geometry (scales, pie angles, Sankey
// layout, map points) is computed here and unit-tested, and each renderer returns an SVG string with
// no script. Colours are CSS custom properties (--s1 … --s5, --muted, …) set in the dashboard's
// stylesheet, so light and dark themes swap in one place. Hover details use SVG <title>.
import { COUNTRY_POINTS, LAND_PATH, MAP_HEIGHT, MAP_WIDTH, project } from './world';

export function esc(value: unknown): string {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-GB');
const r1 = (n: number) => Math.round(n * 10) / 10;

// ---------------------------------------------------------------------------------------------
// Scales

/** A linear map from [d0, d1] to [r0, r1]. A zero-width domain maps everything to r0. */
export function linearScale(domain: [number, number], range: [number, number]): (v: number) => number {
  const [d0, d1] = domain;
  const [a, b] = range;
  const span = d1 - d0;
  return (v) => (span === 0 ? a : a + ((v - d0) / span) * (b - a));
}

/** Round axis ticks from 0 to at least `max`: steps of 1, 2 or 5 × 10^n, about `count` of them. */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const ticks: number[] = [];
  for (let t = 0; t < max + step; t += step) {
    ticks.push(t);
    if (t >= max) break;
  }
  return ticks;
}

// ---------------------------------------------------------------------------------------------
// Visits over time: area (visits) and line (pageviews) on one count axis

export interface DayPoint {
  day: string; // YYYY-MM-DD
  visits: number;
  pageviews: number;
}

/** One point per UTC day ending today, zero where the query returned nothing. */
export function fillDays(
  rows: ReadonlyArray<{ day: string; visits: number; pageviews: number }>,
  days: number,
  now: number,
): DayPoint[] {
  const by = new Map(rows.map((r) => [r.day.slice(0, 10), r]));
  const out: DayPoint[] = [];
  const today = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate());
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(today - i * 86_400_000).toISOString().slice(0, 10);
    const r = by.get(day);
    out.push({ day, visits: r?.visits ?? 0, pageviews: r?.pageviews ?? 0 });
  }
  return out;
}

const W = 720;

export function timeChart(points: DayPoint[], id = 'time'): string {
  const h = 240;
  const m = { top: 16, right: 44, bottom: 28, left: 44 };
  if (points.length < 2) return '<p class="note">Choose 7 days or more to see the chart.</p>';
  const max = Math.max(1, ...points.map((p) => Math.max(p.visits, p.pageviews)));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1] ?? max;
  const x = linearScale([0, points.length - 1], [m.left, W - m.right]);
  const y = linearScale([0, top], [h - m.bottom, m.top]);
  const line = (key: 'visits' | 'pageviews') =>
    points.map((p, i) => `${i ? 'L' : 'M'}${r1(x(i))} ${r1(y(p[key]))}`).join('');
  const area = `${line('visits')}L${r1(x(points.length - 1))} ${r1(y(0))}L${r1(x(0))} ${r1(y(0))}Z`;
  const grid = ticks
    .map(
      (t) =>
        `<line class="grid" x1="${m.left}" x2="${W - m.right}" y1="${r1(y(t))}" y2="${r1(y(t))}"/><text class="tick" x="${m.left - 6}" y="${r1(y(t)) + 4}" text-anchor="end">${fmt(t)}</text>`,
    )
    .join('');
  const every = Math.max(1, Math.ceil(points.length / 7));
  const xLabels = points
    .map((p, i) =>
      i % every === 0 || i === points.length - 1
        ? `<text class="tick" x="${r1(x(i))}" y="${h - 8}" text-anchor="middle">${esc(p.day.slice(5))}</text>`
        : '',
    )
    .join('');
  const colW = (W - m.left - m.right) / (points.length - 1);
  const hits = points
    .map(
      (p, i) =>
        `<rect class="hit" x="${r1(x(i) - colW / 2)}" y="${m.top}" width="${r1(colW)}" height="${h - m.top - m.bottom}"><title>${esc(p.day)}: ${fmt(p.visits)} visits, ${fmt(p.pageviews)} pageviews</title></rect>`,
    )
    .join('');
  const last = points[points.length - 1] as DayPoint;
  const endLabels = `<circle class="dot s1" cx="${r1(x(points.length - 1))}" cy="${r1(y(last.visits))}" r="4"/><text class="val" x="${r1(x(points.length - 1)) + 8}" y="${r1(y(last.visits)) + 4}">${fmt(last.visits)}</text>`;
  return `<svg viewBox="0 0 ${W} ${h}" role="img" aria-labelledby="${id}-t"><title id="${id}-t">Visits and pageviews per day, ${esc(points[0]?.day)} to ${esc(last.day)}</title>${grid}<line class="axis" x1="${m.left}" x2="${W - m.right}" y1="${r1(y(0))}" y2="${r1(y(0))}"/><path class="area s1" d="${area}"/><path class="line s1" d="${line('visits')}"/><path class="line s2" d="${line('pageviews')}"/>${endLabels}${xLabels}${hits}</svg>`;
}

// ---------------------------------------------------------------------------------------------
// Donuts

export interface Slice {
  label: string;
  value: number;
}

/** Keeps the `keep` largest slices and folds the rest into "Other". */
export function topSlices(slices: Slice[], keep = 5): Slice[] {
  const sorted = [...slices].filter((s) => s.value > 0).sort((a, b) => b.value - a.value);
  if (sorted.length <= keep + 1) return sorted;
  const rest = sorted.slice(keep).reduce((sum, s) => sum + s.value, 0);
  return [...sorted.slice(0, keep), { label: 'Other', value: rest }];
}

export interface Angle {
  start: number;
  end: number;
  share: number;
}

/** Start and end angles in radians, clockwise from 12 o'clock, and each slice's share of the total. */
export function pieAngles(values: number[]): Angle[] {
  const total = values.reduce((a, b) => a + Math.max(0, b), 0);
  let at = 0;
  return values.map((v) => {
    const share = total > 0 ? Math.max(0, v) / total : 0;
    const start = at;
    at += share * 2 * Math.PI;
    return { start, end: at, share };
  });
}

/** SVG path for a ring segment between radii r0 < r1, centred on (cx, cy). */
export function arcPath(cx: number, cy: number, r0: number, r1v: number, a: Angle): string {
  const sweep = Math.min(a.end - a.start, 2 * Math.PI - 1e-4);
  const end = a.start + sweep;
  const pt = (r: number, t: number) => `${r1(cx + r * Math.sin(t))} ${r1(cy - r * Math.cos(t))}`;
  const large = sweep > Math.PI ? 1 : 0;
  return `M${pt(r1v, a.start)}A${r1v} ${r1v} 0 ${large} 1 ${pt(r1v, end)}L${pt(r0, end)}A${r0} ${r0} 0 ${large} 0 ${pt(r0, a.start)}Z`;
}

export function donut(title: string, slices: Slice[], id: string): string {
  const shown = topSlices(slices);
  if (shown.length === 0) return `<p class="note">No data yet.</p>`;
  const angles = pieAngles(shown.map((s) => s.value));
  const total = shown.reduce((a, s) => a + s.value, 0);
  const cls = (i: number, s: Slice) => (s.label === 'Other' ? 'other' : `s${i + 1}`);
  const arcs = shown
    .map(
      (s, i) =>
        `<path class="seg ${cls(i, s)}" d="${arcPath(80, 80, 48, 76, angles[i] as Angle)}"><title>${esc(s.label)}: ${fmt(s.value)} (${Math.round((angles[i] as Angle).share * 100)}%)</title></path>`,
    )
    .join('');
  const legend = shown
    .map(
      (s, i) =>
        `<li><span class="key ${cls(i, s)}"></span><span class="lab">${esc(s.label)}</span><span class="pct">${Math.round((angles[i] as Angle).share * 100)}%</span></li>`,
    )
    .join('');
  return `<div class="donut"><svg viewBox="0 0 160 160" role="img" aria-labelledby="${id}-t"><title id="${id}-t">${esc(`${title}: ${shown.map((s, i) => `${s.label} ${Math.round((angles[i] as Angle).share * 100)}%`).join(', ')}`)}</title>${arcs}<text class="total" x="80" y="84" text-anchor="middle">${fmt(total)}</text></svg><ul class="legend">${legend}</ul></div>`;
}

// ---------------------------------------------------------------------------------------------
// Horizontal bars: one series, slot 1, value at the tip

export function hbars(title: string, rows: Slice[], id: string, max = 8): string {
  const shown = rows.slice(0, max);
  if (shown.length === 0) return '<p class="note">No data yet.</p>';
  // Narrower than the other charts: these sit in half-width cards, so text stays readable.
  const width = 480;
  const labelW = 200;
  const valueW = 44;
  const rowH = 26;
  const bar = 14;
  const h = shown.length * rowH + 4;
  const x = linearScale([0, Math.max(1, ...shown.map((r) => r.value))], [0, width - labelW - valueW]);
  const items = shown
    .map((r, i) => {
      const y = i * rowH + (rowH - bar) / 2;
      const w = Math.max(2, r1(x(r.value)));
      const rad = Math.min(4, w / 2);
      // Square at the baseline, 4px rounded data end.
      const d = `M${labelW} ${y}h${r1(w - rad)}a${rad} ${rad} 0 0 1 ${rad} ${rad}v${bar - 2 * rad}a${rad} ${rad} 0 0 1 -${rad} ${rad}h-${r1(w - rad)}Z`;
      const label = r.label.length > 28 ? `${r.label.slice(0, 27)}…` : r.label;
      return `<g><text class="lab" x="${labelW - 8}" y="${y + bar - 2}" text-anchor="end">${esc(label)}</text><path class="bar s1" d="${d}"/><text class="val" x="${labelW + w + 6}" y="${y + bar - 2}">${fmt(r.value)}</text><rect class="hit" x="0" y="${i * rowH}" width="${width}" height="${rowH}"><title>${esc(r.label)}: ${fmt(r.value)}</title></rect></g>`;
    })
    .join('');
  return `<svg viewBox="0 0 ${width} ${h}" role="img" aria-labelledby="${id}-t"><title id="${id}-t">${esc(title)}</title>${items}</svg>`;
}

// ---------------------------------------------------------------------------------------------
// Map: one dot per country at its label point, area proportional to visits

export interface CountryCount {
  country: string;
  visits: number;
}

export interface MapDot {
  country: string;
  visits: number;
  x: number;
  y: number;
  r: number;
}

/** Dots for countries with a known point, biggest first. Radius grows with the square root of visits. */
export function mapDots(rows: CountryCount[], maxR = 20, minR = 4): MapDot[] {
  const max = Math.max(1, ...rows.map((r) => r.visits));
  return rows
    .filter((r) => r.visits > 0 && COUNTRY_POINTS[r.country])
    .map((r) => {
      const [lon, lat] = COUNTRY_POINTS[r.country] as readonly [number, number];
      const [x, y] = project(lon, lat);
      return { country: r.country, visits: r.visits, x, y, r: Math.max(minR, maxR * Math.sqrt(r.visits / max)) };
    })
    .sort((a, b) => b.visits - a.visits);
}

function dotsSvg(dots: MapDot[], scale: number, names: (code: string) => string): string {
  return dots
    .map((d) => {
      const r = r1(d.r / scale);
      const inside = d.r >= 10;
      const font = r1(11 / scale);
      const label = inside
        ? `<text class="dotlab" x="${r1(d.x)}" y="${r1(d.y + font * 0.35)}" text-anchor="middle" style="font-size:${font}px">${fmt(d.visits)}</text>`
        : `<text class="val" x="${r1(d.x + r + 2 / scale)}" y="${r1(d.y + font * 0.35)}" style="font-size:${font}px">${fmt(d.visits)}</text>`;
      return `<g><circle class="mdot" cx="${r1(d.x)}" cy="${r1(d.y)}" r="${r}" stroke-width="${r1(2 / scale)}"><title>${esc(names(d.country))}: ${fmt(d.visits)} visits</title></circle>${label}</g>`;
    })
    .join('');
}

/** Europe inset bounds (longitude, latitude). */
export const EUROPE = { west: -12, east: 32, north: 62, south: 35 } as const;

export function worldMap(rows: CountryCount[], names: (code: string) => string): string {
  const dots = mapDots(rows);
  const [ex0, ey0] = project(EUROPE.west, EUROPE.north);
  const [ex1, ey1] = project(EUROPE.east, EUROPE.south);
  const inEurope = dots.filter((d) => d.x >= ex0 && d.x <= ex1 && d.y >= ey0 && d.y <= ey1);
  const world = `<svg class="map" viewBox="0 0 ${MAP_WIDTH} ${MAP_HEIGHT}" role="img" aria-labelledby="map-t"><title id="map-t">Visits by country: ${dots
    .slice(0, 8)
    .map((d) => `${names(d.country)} ${fmt(d.visits)}`)
    .join(
      ', ',
    )}</title><path id="land" class="land" d="${LAND_PATH}"/><rect class="inset-box" x="${ex0}" y="${ey0}" width="${ex1 - ex0}" height="${ey1 - ey0}"/>${dotsSvg(dots, 1, names)}</svg>`;
  if (inEurope.length === 0) return world;
  // The inset is drawn at about 4× the world map's scale, so dots and text are scaled back down.
  const zoom = MAP_WIDTH / (ex1 - ex0) / 2;
  const inset = `<svg class="map inset" viewBox="${ex0} ${ey0} ${ex1 - ex0} ${ey1 - ey0}" role="img" aria-labelledby="eu-t"><title id="eu-t">Europe, enlarged</title><use href="#land"/>${dotsSvg(inEurope, zoom, names)}</svg>`;
  return `<div class="maps">${world}<figure class="inset-fig">${inset}<figcaption>Europe</figcaption></figure></div>`;
}

// ---------------------------------------------------------------------------------------------
// Page flow: Sankey of the first pages of each visit, then exit

export const EXIT = '(exit)';
export const OTHER_PAGES = 'Other pages';

export interface FlowNode {
  id: string;
  step: number;
  label: string;
  value: number;
  x: number;
  y: number;
  h: number;
}

export interface FlowLink {
  source: string;
  target: string;
  value: number;
  /** Centre of the band at the source and target, and its thickness. */
  y0: number;
  y1: number;
  width: number;
}

export interface FlowLayout {
  nodes: FlowNode[];
  links: FlowLink[];
  width: number;
  height: number;
}

/**
 * Each visit's pages in order (consecutive repeats removed), cut to `maxSteps` pages, then (exit).
 * Rows must be ordered by visit, then time.
 */
export function visitPaths(rows: ReadonlyArray<Record<string, unknown>>, maxSteps = 4): string[][] {
  const out: string[][] = [];
  let current: string[] | null = null;
  let prev = '';
  for (const r of rows) {
    const visit = String(r.visit ?? '');
    const path = String(r.path ?? '');
    if (!visit || !path) continue;
    if (visit !== prev || !current) {
      current = [];
      out.push(current);
      prev = visit;
    }
    if (current[current.length - 1] !== path) current.push(path);
  }
  return out.map((p) => [...p.slice(0, maxSteps), EXIT]);
}

/**
 * Lays out a left-to-right Sankey. Column k holds the k-th page of visits; each column keeps its
 * `perStep` busiest pages and folds the rest into "Other pages". Node heights and link widths are
 * proportional to visits, using one scale for the whole chart.
 */
export function sankeyLayout(
  paths: string[][],
  opts: { width?: number; height?: number; perStep?: number; nodeW?: number; gap?: number } = {},
): FlowLayout {
  const width = opts.width ?? W;
  const height = opts.height ?? 320;
  const perStep = opts.perStep ?? 5;
  const nodeW = opts.nodeW ?? 10;
  const gap = opts.gap ?? 10;

  const steps = Math.max(0, ...paths.map((p) => p.length));
  // Which labels each column keeps.
  const keep: Array<Set<string>> = [];
  for (let s = 0; s < steps; s++) {
    const count = new Map<string, number>();
    for (const p of paths) if (p[s] && p[s] !== EXIT) count.set(p[s] as string, (count.get(p[s] as string) ?? 0) + 1);
    keep.push(
      new Set(
        [...count.entries()]
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .slice(0, perStep)
          .map(([k]) => k),
      ),
    );
  }
  const label = (s: number, v: string) => (v === EXIT || keep[s]?.has(v) ? v : OTHER_PAGES);

  const nodeValue = new Map<string, { step: number; label: string; value: number }>();
  const linkValue = new Map<string, { source: string; target: string; value: number }>();
  const nid = (s: number, l: string) => `${s}:${l}`;
  for (const p of paths) {
    for (let s = 0; s < p.length; s++) {
      const l = label(s, p[s] as string);
      const id = nid(s, l);
      const n = nodeValue.get(id) ?? { step: s, label: l, value: 0 };
      n.value += 1;
      nodeValue.set(id, n);
      if (s > 0) {
        const src = nid(s - 1, label(s - 1, p[s - 1] as string));
        const key = `${src}>${id}`;
        const lk = linkValue.get(key) ?? { source: src, target: id, value: 0 };
        lk.value += 1;
        linkValue.set(key, lk);
      }
    }
  }

  const columns: Array<Array<{ id: string; step: number; label: string; value: number }>> = [];
  for (const [id, n] of nodeValue) (columns[n.step] ??= []).push({ id, ...n });
  for (const col of columns) {
    col?.sort((a, b) => {
      const rank = (l: string) => (l === EXIT ? 2 : l === OTHER_PAGES ? 1 : 0);
      return rank(a.label) - rank(b.label) || b.value - a.value || a.label.localeCompare(b.label);
    });
  }
  const maxNodes = Math.max(1, ...columns.map((c) => c?.length ?? 0));
  const maxTotal = Math.max(1, ...columns.map((c) => (c ?? []).reduce((a, n) => a + n.value, 0)));
  const k = (height - gap * (maxNodes - 1)) / maxTotal;
  const colX = linearScale([0, Math.max(1, steps - 1)], [0, width - nodeW]);

  const nodes: FlowNode[] = [];
  const byId = new Map<string, FlowNode>();
  columns.forEach((col, s) => {
    let y = 0;
    for (const n of col ?? []) {
      const node: FlowNode = { ...n, x: r1(colX(s)), y: r1(y), h: r1(Math.max(1, n.value * k)) };
      nodes.push(node);
      byId.set(n.id, node);
      y += n.value * k + gap;
    }
  });

  // Stack each node's outgoing and incoming bands in the order of the node at the other end.
  const links = [...linkValue.values()].map((l) => ({ ...l, y0: 0, y1: 0, width: r1(l.value * k) }));
  const outOff = new Map<string, number>();
  const inOff = new Map<string, number>();
  const ny = (id: string) => byId.get(id)?.y ?? 0;
  for (const l of [...links].sort((a, b) => ny(a.target) - ny(b.target))) {
    const o = outOff.get(l.source) ?? 0;
    l.y0 = r1(ny(l.source) + o + (l.value * k) / 2);
    outOff.set(l.source, o + l.value * k);
  }
  for (const l of [...links].sort((a, b) => ny(a.source) - ny(b.source))) {
    const o = inOff.get(l.target) ?? 0;
    l.y1 = r1(ny(l.target) + o + (l.value * k) / 2);
    inOff.set(l.target, o + l.value * k);
  }
  return { nodes, links, width, height };
}

export function sankeySvg(layout: FlowLayout, id = 'flow'): string {
  if (layout.nodes.length === 0) return '<p class="note">No visits in this range.</p>';
  const nodeW = 10;
  const pad = { left: 8, right: 8, top: 24 };
  const byId = new Map(layout.nodes.map((n) => [n.id, n]));
  const steps = Math.max(...layout.nodes.map((n) => n.step)) + 1;
  const links = layout.links
    .map((l) => {
      const s = byId.get(l.source) as FlowNode;
      const t = byId.get(l.target) as FlowNode;
      const x0 = s.x + nodeW;
      const x1 = t.x;
      const mx = (x0 + x1) / 2;
      const cls = t.label === EXIT ? 'flow exit' : 'flow';
      return `<path class="${cls}" d="M${x0} ${l.y0}C${r1(mx)} ${l.y0} ${r1(mx)} ${l.y1} ${x1} ${l.y1}" stroke-width="${Math.max(1, l.width)}"><title>${esc(s.label)} → ${esc(t.label)}: ${fmt(l.value)} visits</title></path>`;
    })
    .join('');
  const nodes = layout.nodes
    .map((n) => {
      const last = n.step === steps - 1;
      const anchor = last ? 'end' : 'start';
      const tx = last ? n.x - 6 : n.x + nodeW + 6;
      const cls = n.label === EXIT ? 'node exit' : n.label === OTHER_PAGES ? 'node other' : 'node s1';
      const text =
        n.h >= 14
          ? `<text class="lab halo" x="${tx}" y="${r1(n.y + n.h / 2 + 4)}" text-anchor="${anchor}">${esc(n.label.length > 22 ? `${n.label.slice(0, 21)}…` : n.label)} <tspan class="num">${fmt(n.value)}</tspan></text>`
          : '';
      return `<g><rect class="${cls}" x="${n.x}" y="${n.y}" width="${nodeW}" height="${n.h}" rx="2"><title>Step ${n.step + 1}, ${esc(n.label)}: ${fmt(n.value)} visits</title></rect>${text}</g>`;
    })
    .join('');
  const heads = Array.from({ length: steps }, (_, s) => {
    const x = layout.nodes.find((n) => n.step === s)?.x ?? 0;
    const last = s === steps - 1;
    return `<text class="tick" x="${last ? x + nodeW : x}" y="-10" text-anchor="${last ? 'end' : 'start'}">${s === 0 ? 'Entry page' : `Page ${s + 1}`}</text>`;
  }).join('');
  return `<svg viewBox="${-pad.left} ${-pad.top} ${layout.width + pad.left + pad.right} ${layout.height + pad.top + 8}" role="img" aria-labelledby="${id}-t"><title id="${id}-t">How visits move between pages, from the entry page to exit</title>${heads}${links}${nodes}</svg>`;
}
