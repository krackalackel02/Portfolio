// Content collections (build spec §5). Schemas live in src/lib/content-schema.ts so tests can use them
// directly; the loaders add file-name and cross-collection checks (config/content-loaders.ts).
import { defineCollection } from 'astro:content';
import { checkedGlob, CONTENT_DIR, SERIES_DIR } from '../config/content-loaders';
import { eventSchema, pageSchema, seriesSchema, siteSchema } from './lib/content-schema';

/** content/series/<slug>.yaml: series and gigs. Entry id = slug = file name = R2 folder. */
const series = defineCollection({
  loader: checkedGlob({ pattern: '*.{yaml,yml}', base: SERIES_DIR }),
  schema: seriesSchema,
});

/** content/events/<name>.yaml. An event's `series` must be an existing series slug. */
const events = defineCollection({
  loader: checkedGlob({ pattern: '*.{yaml,yml}', base: `${CONTENT_DIR}/events`, checkSeriesLinks: true }),
  schema: eventSchema,
});

/** content/site.yaml: a single entry with id `site`. */
const site = defineCollection({
  loader: checkedGlob({ pattern: 'site.yaml', base: CONTENT_DIR }),
  schema: siteSchema,
});

/** content/pages/*.md: markdown pages (licensing). */
const pages = defineCollection({
  loader: checkedGlob({ pattern: '*.md', base: `${CONTENT_DIR}/pages` }),
  schema: pageSchema,
});

export const collections = { series, events, site, pages };
