import { describe, expect, it } from 'vitest';
import * as sql from '../src/sql';
import type { QueryScope } from '../src/sql';

const scope: QueryScope = { dataset: 'portfolio_analytics', days: 7, host: null };
const HOSTS = ['portfolio.paulkallarackel.com', 'dev.portfolio.paulkallarackel.com'];

const builders = [
  sql.dailySql,
  sql.totalsSql,
  sql.topPagesSql,
  sql.topPhotosSql,
  sql.dwellSql,
  sql.sourcesSql,
  sql.placesSql,
  sql.techSql,
  sql.interactionsSql,
  sql.recentEventsSql,
  sql.pageSequenceSql,
  (s: QueryScope) => sql.visitEventsSql(s, '0123456789abcdef'),
];

describe('parsers', () => {
  it('parseRange accepts only the listed ranges', () => {
    expect(sql.parseRange('1')).toBe(1);
    expect(sql.parseRange('30')).toBe(30);
    expect(sql.parseRange('90')).toBe(90);
    for (const bad of [null, '', '0', '8', '365', '7; DROP', '7.0x', '-7']) expect(sql.parseRange(bad)).toBe(7);
  });

  it('parseHost accepts only allowed hosts', () => {
    expect(sql.parseHost('dev.portfolio.paulkallarackel.com', HOSTS)).toBe('dev.portfolio.paulkallarackel.com');
    expect(sql.parseHost('evil.example', HOSTS)).toBeNull();
    expect(sql.parseHost("x' OR '1'='1", HOSTS)).toBeNull();
    expect(sql.parseHost(null, HOSTS)).toBeNull();
  });

  it('parseVisit accepts only 16 hex characters', () => {
    expect(sql.parseVisit('0123456789abcdef')).toBe('0123456789abcdef');
    expect(sql.parseVisit('0123456789ABCDEF')).toBeNull();
    expect(sql.parseVisit("0123456789abcde'")).toBeNull();
    expect(sql.parseVisit(null)).toBeNull();
  });

  it('literal refuses quotes, backslashes and other unsafe characters', () => {
    expect(sql.literal('portfolio.paulkallarackel.com')).toBe("'portfolio.paulkallarackel.com'");
    for (const bad of ["a'b", 'a\\b', 'a;b', 'a\nb', 'a"b']) expect(() => sql.literal(bad)).toThrow('unsafe');
  });
});

describe('builders', () => {
  it.each(builders.map((b) => [b.name || 'visitEventsSql', b]))(
    '%s scopes by time, ends in FORMAT JSON',
    (_n, build) => {
      const q = build(scope);
      expect(q).toMatch(/^SELECT /);
      expect(q).toContain("FROM portfolio_analytics WHERE timestamp > NOW() - INTERVAL '7' DAY");
      expect(q).toMatch(/ FORMAT JSON$/);
      expect(q).not.toContain('blob17');
    },
  );

  it('adds the site filter when a host is chosen', () => {
    for (const build of builders) {
      expect(build({ ...scope, host: 'dev.portfolio.paulkallarackel.com' })).toContain(
        "blob17 = 'dev.portfolio.paulkallarackel.com'",
      );
    }
  });

  it('weights counts by _sample_interval', () => {
    expect(sql.totalsSql(scope)).toContain('SUM(_sample_interval) AS pageviews');
    expect(sql.topPhotosSql(scope)).toContain("sumIf(_sample_interval, blob1 = 'photo_open') AS opens");
    expect(sql.dwellSql(scope)).toContain('quantileExactWeighted(0.5)(double1, _sample_interval)');
  });

  it('daily and pages count pageviews only', () => {
    expect(sql.dailySql(scope)).toContain("blob1 = 'pageview'");
    expect(sql.dailySql(scope)).toContain('toStartOfDay(timestamp) AS day');
    expect(sql.topPagesSql(scope, 5)).toContain('LIMIT 5 ');
  });

  it('visitEventsSql filters one visit, oldest first', () => {
    const q = sql.visitEventsSql(scope, 'abcdefabcdefabcd');
    expect(q).toContain("index1 = 'abcdefabcdefabcd'");
    expect(q).toContain('ORDER BY at_ms ASC');
    expect(() => sql.visitEventsSql(scope, "x' OR 1=1 --")).toThrow('invalid visit');
  });

  it('refuses bad datasets and hosts even if a caller skips the parsers', () => {
    expect(() => sql.totalsSql({ ...scope, dataset: 'x; DROP TABLE y' })).toThrow('invalid dataset');
    expect(() => sql.totalsSql({ ...scope, host: "a' OR 'b" })).toThrow('invalid host');
  });

  it('coerces an out-of-list range back to the default', () => {
    expect(sql.totalsSql({ ...scope, days: 365 as never })).toContain("INTERVAL '7' DAY");
  });
});
