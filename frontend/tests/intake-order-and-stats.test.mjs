import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { formatTitleArtist, formatTopSongs } from '../src/utils/listFormatting.ts';

const intakeSrc = readFileSync(new URL('../src/pages/IntakePage.tsx', import.meta.url), 'utf8');

test('IntakePage sections follow exact Spotify Wrapped 2026 story order', () => {
  const sections = [...intakeSrc.matchAll(/<StorySection\b[^>]*?(?:step=\{(\d+)\}\s*)?title="([^"]+)"/gs)].map(
    ([, step, title]) => (step ? `${step}:${title}` : title),
  );

  assert.deepEqual(sections, [
    'Your Name',
    '1:Intro Song',
    '2:Total Minutes',
    '3:Listening Age',
    '4:Genres',
    '5:Sound Status',
    '6:Top Songs',
    '7:Top Album',
    '8:Listening Place',
    '9:Top Artists',
    '10:Audio Twin',
    'Bonus / Optional Cards',
  ]);
});

test('IntakePage includes all 4 new stat inputs in form, payload, and hasAnyStat', () => {
  for (const id of [
    'id="in-genres-count"',
    'id="in-songs-count"',
    'id="in-artists-count"',
    'id="in-global-fan-rank"',
  ]) {
    assert.ok(intakeSrc.includes(id), `Missing input ${id}`);
  }

  for (const field of [
    'genres_count:',
    'songs_count:',
    'artists_count:',
    'top_artist_global_fan_rank:',
  ]) {
    assert.ok(intakeSrc.includes(field), `Missing payload field ${field}`);
  }

  for (const check of [
    'payload.genres_count !== null',
    'payload.songs_count !== null',
    'payload.artists_count !== null',
    'payload.top_artist_global_fan_rank !== null',
  ]) {
    assert.ok(intakeSrc.includes(check), `Missing stat check ${check}`);
  }
});

test('IntakePage includes accessible card-flip GIF helper and valid GIF asset exists', () => {
  assert.match(intakeSrc, /src="\/power-ranking-card-flip\.gif"/);
  assert.match(intakeSrc, /aria-controls="card-flip-helper"/);
  assert.match(intakeSrc, /Front of card:/);
  assert.match(intakeSrc, /Tap card to flip:/);

  const gifBuf = readFileSync(new URL('../public/power-ranking-card-flip.gif', import.meta.url));
  const header = gifBuf.subarray(0, 6).toString('ascii');
  assert.ok(header === 'GIF89a' || header === 'GIF87a', `Expected GIF header, got ${header}`);
  assert.ok(gifBuf.length > 50_000 && gifBuf.length < 1_600_000, `Unexpected GIF size: ${gifBuf.length}`);
});

test('formatTitleArtist formats split song inputs consistently', () => {
  assert.equal(formatTitleArtist('Midnight City', 'M83'), 'Midnight City - M83');
  assert.equal(formatTitleArtist('  Starlight  ', ''), 'Starlight');
  assert.equal(formatTitleArtist('', '  Muse '), 'Muse');
  assert.equal(formatTitleArtist('   ', '   '), null);
  assert.deepEqual(
    formatTopSongs([
      { title: 'Midnight City', artist: 'M83' },
      { title: 'Starlight', artist: '' },
      { title: '   ', artist: '   ' },
    ]),
    ['Midnight City - M83', 'Starlight'],
  );
});

test('IntakePage splits Intro Song and Audio Twin Gift Song into title and artist fields', () => {
  for (const id of [
    'id="in-intro-title"',
    'id="in-intro-artist"',
    'id="in-twin-song-title"',
    'id="in-twin-song-artist"',
  ]) {
    assert.ok(intakeSrc.includes(id), `Missing split input ${id}`);
  }

  assert.ok(!intakeSrc.includes('id="in-intro"'), 'Legacy single intro input should be removed');
  assert.ok(!intakeSrc.includes('id="in-twin-song"'), 'Legacy single gift song input should be removed');

  assert.match(intakeSrc, /intro_track:\s*formatTitleArtist\(introTrackTitle,\s*introTrackArtist\)/);
  assert.match(
    intakeSrc,
    /audio_twin_gift_song:\s*formatTitleArtist\(audioTwinGiftSongTitle,\s*audioTwinGiftSongArtist\)/,
  );
  assert.match(intakeSrc, /aria-label="Intro Song title"/);
  assert.match(intakeSrc, /aria-label="Intro Song artist"/);
  assert.match(intakeSrc, /aria-label="Audio Twin Gift Song title"/);
  assert.match(intakeSrc, /aria-label="Audio Twin Gift Song artist"/);
  assert.match(intakeSrc, /preview\.intro_track/);
  assert.match(intakeSrc, /preview\.audio_twin_gift_song/);
});

test('IntakePage clearly states Spotify is optional and uses inclusive copy', () => {
  assert.match(intakeSrc, /aria-label="No Spotify required"/);
  assert.match(intakeSrc, /No Spotify\? You can still play!/);
  assert.match(intakeSrc, /Apple Music Replay, YouTube Music\s+Recap, Tidal/);
  assert.match(intakeSrc, /Only Nickname is required/);
  assert.match(intakeSrc, /fill out all the fields you have info for/i);
  assert.match(
    intakeSrc,
    /Please fill in at least one music stat \(such as a song, artist, or genre\) before submitting\./,
  );
  assert.match(intakeSrc, /Your 2026 music stats are saved for/);
  assert.ok(
    !intakeSrc.includes('Please fill in at least one Spotify Wrapped 2026 stat'),
    'Validation error should not imply Spotify is required',
  );
});

