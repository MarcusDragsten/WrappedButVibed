import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { formatAlbumEntry } from '../src/utils/listFormatting.ts';

test('formatAlbumEntry formats album title and artist cleanly', () => {
  assert.equal(
    formatAlbumEntry("Hurry Up, We're Dreaming", 'M83'),
    "Hurry Up, We're Dreaming - M83"
  );
  assert.equal(formatAlbumEntry('  After Hours  ', ''), 'After Hours');
  assert.equal(formatAlbumEntry('', '  Daft Punk '), 'Daft Punk');
  assert.equal(formatAlbumEntry('   ', '   '), null);
});

test('IntakePage renders Top Album title + artist inputs and confirmation summary', () => {
  const src = readFileSync(new URL('../src/pages/IntakePage.tsx', import.meta.url), 'utf8');
  assert.match(src, /formatAlbumEntry\(topAlbumTitle,\s*topAlbumArtist\)/);
  assert.match(src, /id="in-album-title"/);
  assert.match(src, /id="in-album-artist"/);
  assert.match(src, /automatically play a top song from that\s+album during the question/i);
  assert.match(src, /preview\.top_album/);
});
