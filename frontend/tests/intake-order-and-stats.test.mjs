import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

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
