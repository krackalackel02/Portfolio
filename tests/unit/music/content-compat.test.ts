import { describe, expect, expectTypeOf, it } from 'vitest';
import { musicForGig } from '../../../src/lib/artists';
import { artistSchema, type Music } from '../../../src/lib/content-schema';
import { parseMusic, type MusicSource } from '../../../src/music/select';

// An artist file as the content model parses it (content/artists/<slug>.yaml).
const artistFile = artistSchema.parse({
  name: 'Lumen Kid',
  music: {
    tracks: [
      { uri: 'spotify:track:6lo9RZlnRcTkCRulpVcxdu', title: 'derby', artist: 'le gronk' },
      { uri: 'spotify:track:2zEbvOblPwsHVgO4SXniae', title: 'Reminisce' },
      { uri: 'spotify:track:4wdQqzOiebjJeg8dXczVlJ' },
    ],
    playlist: 'spotify:playlist:37i9dQZF1DWWQRwui0ExPn',
  },
});

describe('content model → player', () => {
  it("the content schema's Music type is assignable to the player's MusicSource", () => {
    expectTypeOf<Music>().toExtend<MusicSource>();
  });

  it("an artist file's music passes through parseMusic unchanged", () => {
    const music = musicForGig({ kind: 'gig', artist: 'Lumen Kid' }, [artistFile]);
    expect(music).toBeDefined();
    expect(parseMusic(music)).toEqual(music);
  });

  it('an artist file with only a playlist, or no tracks, passes through too', () => {
    const playlistOnly = artistSchema.parse({
      name: 'X',
      music: { playlist: 'spotify:playlist:37i9dQZF1DWWQRwui0ExPn' },
    });
    expect(parseMusic(playlistOnly.music)).toEqual(playlistOnly.music);
    const empty = artistSchema.parse({ name: 'Y', music: {} });
    expect(parseMusic(empty.music)).toEqual(empty.music);
  });
});
