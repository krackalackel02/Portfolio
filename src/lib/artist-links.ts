/**
 * An artist's links (artistLinksSchema) as the page shows them: Instagram, website, Spotify, in that
 * order, each with short visible text and a full accessible name naming the artist, so a screen reader
 * hears "Elmiene on Instagram" rather than a bare "instagram" next to a support act's links.
 */
import type { ArtistLinks } from './content-schema';

export interface ArtistLink {
  key: keyof ArtistLinks;
  href: string;
  /** Visible text: "instagram", "website", "spotify". */
  text: string;
  /** Accessible name: "Elmiene on Instagram", "Elmiene's website (el-mean.com)". */
  label: string;
}

/** The host without `www.`, e.g. "el-mean.com". */
export function displayHost(url: string): string {
  return new URL(url).hostname.replace(/^www\./, '');
}

/** The links present, in a fixed order. Empty when the artist has none. */
export function artistLinks(name: string, links: ArtistLinks | undefined): ArtistLink[] {
  if (!links) return [];
  const out: ArtistLink[] = [];
  if (links.instagram) {
    out.push({ key: 'instagram', href: links.instagram, text: 'instagram', label: `${name} on Instagram` });
  }
  if (links.website) {
    const host = displayHost(links.website);
    out.push({ key: 'website', href: links.website, text: 'website', label: `${name}'s website (${host})` });
  }
  if (links.spotify) {
    out.push({ key: 'spotify', href: links.spotify, text: 'spotify', label: `${name} on Spotify` });
  }
  return out;
}
