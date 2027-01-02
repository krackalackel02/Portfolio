import { describe, expect, it } from 'vitest';
import { artistLinks, displayHost } from '../../src/lib/artist-links';
import { artistLinksSchema, artistSchema } from '../../src/lib/content-schema';

const problems = (data: unknown) => {
  const r = artistLinksSchema.safeParse(data);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

describe('artistLinksSchema', () => {
  it('accepts an Instagram profile, any https website and a Spotify artist page', () => {
    expect(
      problems({
        instagram: 'https://www.instagram.com/lumen.kid_/',
        website: 'https://lumenkid.example',
        spotify: 'https://open.spotify.com/artist/0123456789abcdefghijkl',
      }),
    ).toEqual([]);
    expect(problems({ instagram: 'https://instagram.com/lumenkid' })).toEqual([]);
  });

  it('rejects links to the wrong host or the wrong kind of page', () => {
    expect(problems({ instagram: 'https://www.instagram.evil.example/lumenkid/' }).join()).toMatch(/Instagram profile/);
    expect(problems({ instagram: 'https://www.instagram.com/p/abc123/' }).join()).toMatch(/Instagram profile/);
    expect(problems({ spotify: 'https://open.spotify.com/track/0123456789abcdefghijkl' }).join()).toMatch(
      /Spotify artist/,
    );
    expect(problems({ spotify: 'https://spotify.com/artist/0123456789abcdefghijkl' }).join()).toMatch(/Spotify artist/);
  });

  it('rejects http, TODO and unknown keys', () => {
    expect(problems({ website: 'http://lumenkid.example' }).join()).toMatch(/https/);
    expect(problems({ website: 'https://example.com/TODO' }).join()).toMatch(/TODO/);
    expect(problems({ tiktok: 'https://www.tiktok.com/@lumenkid' }).join()).toMatch(/tiktok|Unrecognized|unrecognized/);
  });

  it('is optional on an artist file, and a file may hold just a name and links', () => {
    expect(artistSchema.parse({ name: 'Opening Act' }).links).toBeUndefined();
    expect(
      artistSchema.parse({ name: 'Opening Act', links: { instagram: 'https://www.instagram.com/openingact/' } }).links,
    ).toEqual({ instagram: 'https://www.instagram.com/openingact/' });
  });
});

describe('artistLinks', () => {
  it('lists the links present in a fixed order, naming the artist in each label', () => {
    expect(
      artistLinks('Lumen Kid', {
        spotify: 'https://open.spotify.com/artist/0123456789abcdefghijkl',
        website: 'https://www.lumenkid.example/',
        instagram: 'https://www.instagram.com/lumenkid/',
      }),
    ).toEqual([
      {
        key: 'instagram',
        href: 'https://www.instagram.com/lumenkid/',
        text: 'instagram',
        label: 'Lumen Kid on Instagram',
      },
      {
        key: 'website',
        href: 'https://www.lumenkid.example/',
        text: 'website',
        label: "Lumen Kid's website (lumenkid.example)",
      },
      {
        key: 'spotify',
        href: 'https://open.spotify.com/artist/0123456789abcdefghijkl',
        text: 'spotify',
        label: 'Lumen Kid on Spotify',
      },
    ]);
  });

  it('is empty with no links', () => {
    expect(artistLinks('Lumen Kid', undefined)).toEqual([]);
    expect(artistLinks('Lumen Kid', {})).toEqual([]);
  });

  it('shows the host without www', () => {
    expect(displayHost('https://www.example.com/path')).toBe('example.com');
  });
});
