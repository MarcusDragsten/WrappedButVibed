import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  computePaddedDomain,
  formatCompactNumber,
  layoutDonutSegments,
  layoutExplorerScatter,
  layoutListeningAgePoints,
  scaleLinear,
} from '../src/utils/teamWrappedCharts.ts';
import {
  groupAudioTwinPins,
  lookupLocationCoords,
  MAP_HEIGHT,
  MAP_WIDTH,
  WORLD_LAND_PATHS,
} from '../src/utils/worldMapCoords.ts';

test('computePaddedDomain and scaleLinear never produce NaN on sparse or identical values', () => {
  const same = computePaddedDomain([30, 30]);
  assert.ok(same.max > same.min);
  const mid = scaleLinear(30, same, 0, 100);
  assert.ok(Number.isFinite(mid) && mid > 0 && mid < 100);

  const zeros = computePaddedDomain([0, 0]);
  assert.ok(zeros.max > zeros.min);
  assert.ok(Number.isFinite(scaleLinear(0, zeros, 0, 100)));

  const degenerate = scaleLinear(10, { min: 5, max: 5 }, 0, 100);
  assert.equal(degenerate, 50);
});

test('layoutListeningAgePoints staggers overlapping ages to prevent label collisions', () => {
  const { points, maxStack } = layoutListeningAgePoints(
    [
      { nickname: 'Astrid', listening_age: 29 },
      { nickname: 'Henrik', listening_age: 29 },
      { nickname: 'Nora', listening_age: 29 },
      { nickname: 'Soren', listening_age: 54 },
    ],
    40,
    480,
    50
  );
  assert.equal(points.length, 4);
  assert.equal(maxStack, 2);
  assert.deepEqual(
    points.slice(0, 3).map((p) => p.stackIndex),
    [0, 1, 2]
  );
  assert.ok(points.every((p) => Number.isFinite(p.x)));
});

test('layoutExplorerScatter maps coordinates and flips label alignment near right edge', () => {
  const layout = layoutExplorerScatter(
    [
      {
        nickname: 'LeftPlayer',
        minutes: 10000,
        count: 100,
        ratio_min_per_item: 100,
        quadrant: 'Casual Tuner',
      },
      {
        nickname: 'RightPlayer',
        minutes: 60000,
        count: 2500,
        ratio_min_per_item: 24,
        quadrant: 'Heavy Explorer',
      },
    ],
    1300,
    35000,
    60,
    600,
    30,
    340
  );

  assert.equal(layout.points[0].labelAlign, 'start');
  assert.equal(layout.points[1].labelAlign, 'end');
  assert.ok(layout.medianX !== null && Number.isFinite(layout.medianX));
  assert.ok(layout.medianY !== null && Number.isFinite(layout.medianY));
  assert.ok(layout.points[1].y < layout.points[0].y); // higher minutes -> higher up (smaller SVG y)
});

test('layoutDonutSegments sums to full circumference and handles empty input', () => {
  const empty = layoutDonutSegments([], 60);
  assert.equal(empty.segments.length, 0);

  const { circumference, segments } = layoutDonutSegments(
    [
      { status: 'Single', count: 3, pct: 75, nicknames: ['A', 'B', 'C'] },
      { status: 'Married', count: 1, pct: 25, nicknames: ['D'] },
    ],
    60
  );
  assert.equal(segments.length, 2);
  const sum = segments.reduce((acc, s) => acc + s.dashLength, 0);
  assert.ok(Math.abs(sum - circumference) < 1e-6);
  assert.equal(formatCompactNumber(1500), '1.5k');
  assert.equal(formatCompactNumber(42000), '42k');
});

test('Team Wrapped route and entry buttons are wired in App, HostGamePage, and QuizStudioPage', () => {
  const appSrc = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const hostGameSrc = readFileSync(new URL('../src/pages/HostGamePage.tsx', import.meta.url), 'utf8');
  const studioSrc = readFileSync(new URL('../src/pages/QuizStudioPage.tsx', import.meta.url), 'utf8');

  assert.match(appSrc, /path="\/host\/quizzes\/:quizId\/wrapped"/);
  assert.match(hostGameSrc, /Open Team Wrapped 2026/);
  assert.match(hostGameSrc, /\/host\/quizzes\/\$\{state\.quiz_id\}\/wrapped/);
  assert.match(studioSrc, /Team Wrapped/);
  assert.match(studioSrc, /\/host\/quizzes\/\$\{quiz\.id\}\/wrapped/);
});

test('lookupLocationCoords resolves English/Norwegian countries, Nordic cities, US cities, and handles unknown fallback', () => {
  const oslo = lookupLocationCoords('Oslo, Norge');
  assert.ok(oslo && oslo.lat > 59 && oslo.lon > 10);

  const tromso = lookupLocationCoords('Tromsø');
  assert.ok(tromso && tromso.lat > 69 && tromso.lon > 18);

  const austriaNo = lookupLocationCoords('Østerrike');
  assert.ok(austriaNo && austriaNo.lat > 46 && austriaNo.lat < 49);

  const tokyo = lookupLocationCoords('Tokyo, Japan');
  assert.ok(tokyo && tokyo.lat > 35 && tokyo.lon > 139);

  const austin = lookupLocationCoords('Austin, Texas');
  assert.ok(austin && austin.lat > 29 && austin.lon < -97);

  // Unknown custom locations safely return null
  assert.equal(lookupLocationCoords('Atlantis Undersea Dome'), null);
  assert.equal(lookupLocationCoords('   '), null);
});

test('groupAudioTwinPins clusters shared cities, preserves unmapped entries, and projects inside SVG bounds', () => {
  assert.ok(WORLD_LAND_PATHS.length >= 10);
  assert.ok(WORLD_LAND_PATHS.every((d) => d.startsWith('M') && d.endsWith('Z')));

  const { pins, unmapped } = groupAudioTwinPins([
    { location: 'Oslo, Norway', nickname: 'Astrid', gift_song: 'Midnight City - M83' },
    { location: 'oslo, norge', nickname: 'Henrik', gift_song: 'Take On Me - a-ha' },
    { location: 'Tokyo, Japan', nickname: 'Nora', gift_song: 'Plastic Love' },
    { location: 'Moon Base Alpha', nickname: 'Soren', gift_song: 'Space Oddity' },
  ]);

  assert.equal(pins.length, 2);
  const osloPin = pins.find((p) => p.label.toLowerCase().includes('oslo'));
  assert.ok(osloPin);
  assert.equal(osloPin.entries.length, 2);
  assert.deepEqual(
    osloPin.entries.map((e) => e.nickname),
    ['Astrid', 'Henrik']
  );

  for (const pin of pins) {
    assert.ok(pin.x >= 0 && pin.x <= MAP_WIDTH);
    assert.ok(pin.y >= 0 && pin.y <= MAP_HEIGHT);
  }

  assert.equal(unmapped.length, 1);
  assert.equal(unmapped[0].nickname, 'Soren');
});

test('Shared Team Wrapped public route and host Share controls stay isolated and URL-safe', () => {
  const appSrc = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const pageSrc = readFileSync(new URL('../src/pages/TeamWrappedPage.tsx', import.meta.url), 'utf8');

  // Public route wired independently from /host/*
  assert.match(appSrc, /path="\/wrapped\/:token"\s+element=\{<SharedTeamWrappedPage\s*\/>\}/);

  // Host view exposes Share dialog with QR code and HTTPS URL allowlisting helpers
  assert.match(pageSrc, /function ShareTeamWrappedDialog/);
  assert.match(pageSrc, /<QrCodeBox\s+url=\{shareUrl\}/);
  assert.match(pageSrc, /safeSpotifyImageUrl\(/);
  assert.match(pageSrc, /spotifyOpenLink\(/);

  // Extract SharedTeamWrappedPage implementation and verify strict isolation from host controls/APIs
  const sharedStart = pageSrc.indexOf('export function SharedTeamWrappedPage()');
  assert.ok(sharedStart > 0, 'SharedTeamWrappedPage must be exported');
  const sharedSrc = pageSrc.slice(sharedStart);

  assert.match(sharedSrc, /api\s*\.getSharedTeamWrapped\(/);
  assert.match(sharedSrc, /defaultMode="overview"/);
  assert.match(sharedSrc, /readOnly:\s*true/);

  for (const forbidden of [
    'useSpotifyPlayer',
    'getAuthMe',
    'resolveTeamMixtape',
    'createTeamPlaylist',
    'enableTeamWrappedShare',
    'disableTeamWrappedShare',
    '/host/',
    'Quiz Studio',
  ]) {
    assert.equal(
      sharedSrc.includes(forbidden),
      false,
      `SharedTeamWrappedPage must not reference ${forbidden}`
    );
  }
});

