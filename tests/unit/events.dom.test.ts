import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import EventList from '../../src/components/EventList.astro';
import { eventSchema, type Event } from '../../src/lib/content-schema';
import { FIXTURES, readDir } from './content/fixtures';

let container: AstroContainer;
let fixtureEvents: { id: string; data: Event }[];

beforeAll(async () => {
  container = await AstroContainer.create();
  // Made-up fixtures (tests/fixtures/content/events/), parsed like the build does.
  const raw = await readDir(new URL('events/', FIXTURES));
  fixtureEvents = raw.map((entry) => ({ id: entry.id, data: eventSchema.parse(entry.data) }));
});

const render = async (events: { id: string; data: Event }[]) => {
  const html = await container.renderToString(EventList, { props: { events } });
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
};

describe('EventList', () => {
  it('shows the empty state when there are no events', async () => {
    const root = await render([]);
    expect(root.textContent?.trim()).toBe('No events yet.');
    expect(root.querySelector('article')).toBeNull();
  });

  it('renders each fixture event as an article, dated events first', async () => {
    const root = await render(fixtureEvents);
    const titles = [...root.querySelectorAll('article h2')].map((h) => h.textContent?.trim());
    expect(titles).toEqual(['Harbour Walk, opening night', 'Zine launch']);
  });

  it('puts the date in a <time> with an ISO datetime', async () => {
    const root = await render(fixtureEvents);
    const time = root.querySelector('article time');
    expect(time?.getAttribute('datetime')).toBe('2026-05-10');
    expect(time?.textContent).toBe('10 May 2026');
    expect(root.querySelector('article')?.textContent).toContain('Exampleport');
  });

  it('links to the series page only when the event has one', async () => {
    const root = await render(fixtureEvents);
    const [withSeries, without] = root.querySelectorAll('article');
    const link = withSeries.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/gallery/2026-05-02-harbour-walk');
    expect(link?.textContent?.replace(/\s+/g, ' ').trim()).toBe('See the photos from Harbour Walk, opening night');
    expect(without.querySelector('a')).toBeNull();
    expect(without.querySelector('time')).toBeNull();
  });

  it('sorts newest first', async () => {
    const root = await render([
      { id: 'older', data: { title: 'Older', date: new Date('2025-01-01'), tags: [] } },
      { id: 'undated', data: { title: 'Undated', tags: [] } },
      { id: 'newer', data: { title: 'Newer', date: new Date('2026-06-01'), tags: [] } },
    ]);
    const titles = [...root.querySelectorAll('article h2')].map((h) => h.textContent?.trim());
    expect(titles).toEqual(['Newer', 'Older', 'Undated']);
  });

  it('has no axe violations', async () => {
    const root = await render(fixtureEvents);
    document.body.replaceChildren(Object.assign(document.createElement('main'), { innerHTML: root.innerHTML }));
    expect(await axe(document.body, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
  });
});
