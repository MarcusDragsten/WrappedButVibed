import type { Question, Quiz, ScoringConfig, Submission } from '../types/models';

export type QuizStudioTab = 'data' | 'questions' | 'scoring';
export type TourTargetId = 'intake' | 'validate' | 'generate' | 'questions' | 'scoring';
export type TourPlacement = 'bottom' | 'top' | 'right' | 'left';

export const TOUR_STORAGE_KEY = 'wbv_quiz_studio_tour_v1';

export interface TourStep {
  id: TourTargetId;
  tab: QuizStudioTab;
  title: string;
  body: string;
  tip: string;
  preferredPlacement: TourPlacement;
}

export const QUIZ_STUDIO_TOUR_STEPS: readonly TourStep[] = [
  {
    id: 'intake',
    tab: 'data',
    title: "Collect Friends' Wrapped Data",
    body: 'Share this link or project the QR code so friends can submit their Spotify Wrapped 2026 stats directly — no login required. You can also import a CSV or Excel sheet below.',
    tip: 'You need at least 2 submissions to auto-generate a quiz. Use Close Intake once everyone is in.',
    preferredPlacement: 'bottom',
  },
  {
    id: 'validate',
    tab: 'data',
    title: 'Validate Data & Spotify Matches',
    body: 'Before generating, run a quick data check to catch typos, merge spelling variants (notice "sabrina carpenter" vs "Sabrina Carpenter" in the sample list below), and verify Spotify track matches.',
    tip: 'Click any contestant row in the table anytime to inspect all 17 fields or fix an entry.',
    preferredPlacement: 'top',
  },
  {
    id: 'generate',
    tab: 'data',
    title: 'Generate Your Quiz',
    body: 'Choose a Question Mix mode (click or hover the (i) icon to compare modes), set how many questions you want, and click Generate Quiz to auto-build balanced rounds with Spotify tracks attached.',
    tip: 'All mix modes balance team coverage and include 2× Mystery Profile boss rounds.',
    preferredPlacement: 'bottom',
  },
  {
    id: 'questions',
    tab: 'questions',
    title: 'Review & Edit Questions',
    body: 'Review every generated round here. Reorder questions with the arrow buttons, click Edit to adjust prompts, swap Spotify tracks, or toggle Spoiler Shield, or add custom questions from scratch.',
    tip: 'Check Team Coverage above the deck to verify every friend is featured.',
    preferredPlacement: 'bottom',
  },
  {
    id: 'scoring',
    tab: 'scoring',
    title: 'Tune Settings & Host Live',
    body: 'Configure your quiz title, per-question countdown timer, base points, and Kahoot-style speed bonuses. When everyone is ready, click Launch Big Screen in the top bar to host live.',
    tip: 'Players join from their phones using the 6-character room PIN on the Big Screen.',
    preferredPlacement: 'right',
  },
];

export interface TourState {
  active: boolean;
  stepIndex: number;
  returnTab: QuizStudioTab;
}

export function createInitialTourState(): TourState {
  return { active: false, stepIndex: 0, returnTab: 'data' };
}

export function startTour(currentTab: QuizStudioTab): TourState {
  return { active: true, stepIndex: 0, returnTab: currentTab };
}

export function nextTourStep(state: TourState): { state: TourState; completed: boolean } {
  if (!state.active) return { state, completed: false };
  if (state.stepIndex >= QUIZ_STUDIO_TOUR_STEPS.length - 1) {
    return {
      state: { active: false, stepIndex: 0, returnTab: state.returnTab },
      completed: true,
    };
  }
  return {
    state: { ...state, stepIndex: state.stepIndex + 1 },
    completed: false,
  };
}

export function prevTourStep(state: TourState): TourState {
  if (!state.active || state.stepIndex <= 0) return state;
  return { ...state, stepIndex: state.stepIndex - 1 };
}

export function goToTourStep(state: TourState, index: number): TourState {
  if (!state.active) return state;
  const clamped = Math.max(0, Math.min(QUIZ_STUDIO_TOUR_STEPS.length - 1, Math.trunc(index)));
  return { ...state, stepIndex: clamped };
}

export function exitTour(state: TourState): { state: TourState; restoreTab: QuizStudioTab } {
  return {
    state: { active: false, stepIndex: 0, returnTab: state.returnTab },
    restoreTab: state.returnTab,
  };
}

export function getCurrentTourStep(state: TourState): TourStep | null {
  if (!state.active) return null;
  return QUIZ_STUDIO_TOUR_STEPS[state.stepIndex] ?? null;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? globalThis.localStorage
      : null;
  } catch {
    return null;
  }
}

export function hasSeenQuizStudioTour(storage?: StorageLike | null): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    return store.getItem(TOUR_STORAGE_KEY) === 'done';
  } catch {
    return false;
  }
}

export function markQuizStudioTourSeen(storage?: StorageLike | null): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.setItem(TOUR_STORAGE_KEY, 'done');
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function shouldAutoStartQuizStudioTour(storage?: StorageLike | null): boolean {
  return !hasSeenQuizStudioTour(storage);
}

export interface QuizStudioTourDemoData {
  quiz: Pick<Quiz, 'title' | 'intake_token' | 'submissions_open'>;
  scoring: ScoringConfig;
  submissions: Submission[];
  questions: Question[];
}

export function createQuizStudioTourDemo(quizId = 'demo-quiz'): QuizStudioTourDemoData {
  const submittedAt = '2026-12-04T19:00:00Z';

  const submissions: Submission[] = [
    {
      id: 'demo-sub-astrid',
      quiz_id: quizId,
      submitted_at: submittedAt,
      nickname: 'Astrid',
      top_songs: ['Espresso - Sabrina Carpenter', 'Pink Pony Club - Chappell Roan'],
      top_song_play_count: 184,
      top_artists: ['Sabrina Carpenter', 'Chappell Roan', 'Charli xcx'],
      top_genres: ['Pop', 'Synth-Pop', 'Dance Pop'],
      minutes_listened: 64210,
      listening_age: 26,
      sound_status: 'Single',
      top_album: "Short n' Sweet - Sabrina Carpenter",
      listening_place: 'Oslo',
    },
    {
      id: 'demo-sub-henrik',
      quiz_id: quizId,
      submitted_at: submittedAt,
      nickname: 'Henrik',
      top_songs: ['Birds of a Feather - Billie Eilish', 'Lunch - Billie Eilish'],
      top_song_play_count: 142,
      top_artists: ['Billie Eilish', 'Bon Iver', 'Phoebe Bridgers'],
      top_genres: ['Alt Pop', 'Indie Folk', 'Chamber Pop'],
      minutes_listened: 48920,
      listening_age: 31,
      sound_status: 'Married',
      top_album: 'HIT ME HARD AND SOFT - Billie Eilish',
      listening_place: 'Bergen',
    },
    {
      id: 'demo-sub-nora',
      quiz_id: quizId,
      submitted_at: submittedAt,
      nickname: 'Nora',
      top_songs: ['Good Luck, Babe! - Chappell Roan', 'Please Please Please - Sabrina Carpenter'],
      top_song_play_count: 231,
      // Intentional lowercase variant so Step 2 validation makes immediate visual sense.
      top_artists: ['sabrina carpenter', 'Chappell Roan', 'Lorde'],
      top_genres: ['Pop', 'Indie Pop', 'Art Pop'],
      minutes_listened: 81450,
      listening_age: 24,
      sound_status: 'Love Triangle',
      top_album: 'The Rise and Fall of a Midwest Princess - Chappell Roan',
      listening_place: 'Trondheim',
    },
    {
      id: 'demo-sub-soren',
      quiz_id: quizId,
      submitted_at: submittedAt,
      nickname: 'Soren',
      top_songs: ['Midnight City - M83', 'Instant Crush - Daft Punk'],
      top_song_play_count: 97,
      top_artists: ['M83', 'Daft Punk', 'Tame Impala'],
      top_genres: ['Dream Pop', 'Electronic', 'French House'],
      minutes_listened: 39180,
      listening_age: 42,
      sound_status: 'Long-Distance Relationship',
      top_album: "Hurry Up, We're Dreaming - M83",
      listening_place: 'Stockholm',
    },
    {
      id: 'demo-sub-maja',
      quiz_id: quizId,
      submitted_at: submittedAt,
      nickname: 'Maja',
      top_songs: ['Not Like Us - Kendrick Lamar', 'luther - Kendrick Lamar'],
      top_song_play_count: 168,
      top_artists: ['Kendrick Lamar', 'SZA', 'Tyler, The Creator'],
      top_genres: ['Hip-Hop', 'R&B', 'Neo-Soul'],
      minutes_listened: 55740,
      listening_age: 29,
      sound_status: "It's Complicated",
      top_album: 'GNX - Kendrick Lamar',
      listening_place: 'Copenhagen',
    },
  ];

  const questions: Question[] = [
    {
      id: 'demo-q-1',
      quiz_id: quizId,
      position: 0,
      category: 'top_song_mystery',
      kind: 'multiple_choice',
      prompt: 'Whose #1 Song of 2026 is playing right now?',
      subtitle: 'Listen closely — track details are masked until reveal.',
      options: ['Astrid', 'Henrik', 'Nora', 'Maja'],
      correct_option_index: 0,
      reveal_detail: '#1 Song: Espresso - Sabrina Carpenter (184 streams in 2026)',
      spoiler_shield: true,
      track: {
        uri: 'spotify:track:demoEspresso',
        name: 'Espresso',
        artist: 'Sabrina Carpenter',
        start_ms: 30000,
      },
      subject_nickname: 'Astrid',
      points_multiplier: 1,
    },
    {
      id: 'demo-q-2',
      quiz_id: quizId,
      position: 1,
      category: 'top_artist',
      kind: 'multiple_choice',
      prompt: 'Who had "Billie Eilish" as their #1 Artist of 2026?',
      subtitle: 'Top Artist Card',
      options: ['Soren', 'Henrik', 'Astrid', 'Nora'],
      correct_option_index: 1,
      reveal_detail: '#1 Artist: Billie Eilish · 48,920 minutes listened',
      spoiler_shield: false,
      track: {
        uri: 'spotify:track:demoBirdsOfAFeather',
        name: 'Birds of a Feather',
        artist: 'Billie Eilish',
        start_ms: 15000,
      },
      subject_nickname: 'Henrik',
      points_multiplier: 1,
    },
    {
      id: 'demo-q-3',
      quiz_id: quizId,
      position: 2,
      category: 'minutes_and_age',
      kind: 'numeric_guess',
      prompt: 'How many total minutes did Nora listen to Spotify in 2026?',
      subtitle: 'Closest numeric guess wins full points.',
      options: [],
      correct_numeric_value: 81450,
      numeric_unit: 'minutes',
      numeric_min: 10000,
      numeric_max: 120000,
      reveal_detail: 'Nora logged 81,450 minutes — top listener in the group.',
      spoiler_shield: false,
      track: null,
      subject_nickname: 'Nora',
      points_multiplier: 1,
    },
    {
      id: 'demo-q-4',
      quiz_id: quizId,
      position: 3,
      category: 'top_song_mystery',
      kind: 'multiple_choice',
      prompt: 'Whose #1 Track of 2026 had 168 streams?',
      subtitle: 'Track masked until reveal.',
      options: ['Maja', 'Soren', 'Astrid', 'Henrik'],
      correct_option_index: 0,
      reveal_detail: '#1 Song: Not Like Us - Kendrick Lamar (168 streams in 2026)',
      spoiler_shield: true,
      track: {
        uri: 'spotify:track:demoNotLikeUs',
        name: 'Not Like Us',
        artist: 'Kendrick Lamar',
        start_ms: 30000,
      },
      subject_nickname: 'Maja',
      points_multiplier: 1,
    },
    {
      id: 'demo-q-5',
      quiz_id: quizId,
      position: 4,
      category: 'mystery_profile',
      kind: 'multiple_choice',
      prompt: '2× BOSS ROUND: Whose 2026 Wrapped Profile is this?',
      subtitle: 'Clues unlock progressively while the timer runs.',
      options: ['Astrid', 'Nora', 'Soren', 'Maja'],
      correct_option_index: 2,
      reveal_detail: 'Soren · 39,180 min · #1 Artist: M83',
      spoiler_shield: true,
      track: {
        uri: 'spotify:track:demoMidnightCity',
        name: 'Midnight City',
        artist: 'M83',
        start_ms: 45000,
      },
      subject_nickname: 'Soren',
      points_multiplier: 2,
      profile_dossier: {
        clues: [
          { stage: 1, label: 'Listening Age', value: '42' },
          { stage: 2, label: 'Sound Status', value: 'Long-Distance Relationship' },
          { stage: 3, label: 'Top Genre', value: 'Dream Pop' },
        ],
        top_artist: 'M83',
        top_song: 'Midnight City - M83',
        minutes_listened: 39180,
        avatar_initial: 'S',
      },
    },
  ];

  return {
    quiz: {
      title: 'Friday Night Wrapped 2026 (Sample)',
      intake_token: 'demo-wrapped-2026',
      submissions_open: true,
    },
    scoring: {
      timer_enabled: true,
      speed_bonus_enabled: true,
      default_timer_seconds: 30,
      base_points: 1000,
      max_speed_bonus: 500,
      numeric_tolerance_pct: 0.25,
    },
    submissions,
    questions,
  };
}

export interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface Viewport {
  width: number;
  height: number;
}

export interface CoachmarkPosition {
  top: number;
  left: number;
  width: number;
  placement: TourPlacement | 'center';
}

const VIEWPORT_MARGIN = 16;
const BANNER_SAFE_TOP = 64;
const CARD_GAP = 14;

export function computeSpotlightBox(
  target: Rect,
  viewport: Viewport,
  padding = 8
): Rect {
  const edge = 4;
  const maxWidth = Math.max(0, viewport.width - edge * 2);
  const maxHeight = Math.max(0, viewport.height - edge * 2);

  const rawLeft = target.left - padding;
  const rawTop = target.top - padding;
  const rawRight = target.left + target.width + padding;
  const rawBottom = target.top + target.height + padding;

  const left = Math.max(edge, Math.min(rawLeft, viewport.width - edge));
  const top = Math.max(edge, Math.min(rawTop, viewport.height - edge));
  const right = Math.max(left, Math.min(rawRight, viewport.width - edge));
  const bottom = Math.max(top, Math.min(rawBottom, viewport.height - edge));

  return {
    top,
    left,
    width: Math.min(maxWidth, right - left),
    height: Math.min(maxHeight, bottom - top),
  };
}

export function computeCoachmarkPosition(
  target: Rect | null,
  cardSize: { width: number; height: number },
  viewport: Viewport,
  preferred: TourPlacement = 'bottom'
): CoachmarkPosition {
  const width = Math.min(
    cardSize.width,
    Math.max(240, viewport.width - VIEWPORT_MARGIN * 2)
  );
  const height = Math.min(
    cardSize.height,
    Math.max(160, viewport.height - BANNER_SAFE_TOP - VIEWPORT_MARGIN)
  );

  const minLeft = VIEWPORT_MARGIN;
  const maxLeft = Math.max(minLeft, viewport.width - width - VIEWPORT_MARGIN);
  const minTop = Math.min(BANNER_SAFE_TOP, Math.max(VIEWPORT_MARGIN, viewport.height - height - VIEWPORT_MARGIN));
  const maxTop = Math.max(minTop, viewport.height - height - VIEWPORT_MARGIN);

  const clampLeft = (v: number) => Math.max(minLeft, Math.min(maxLeft, Math.round(v)));
  const clampTop = (v: number) => Math.max(minTop, Math.min(maxTop, Math.round(v)));

  if (!target || target.width <= 0 || target.height <= 0) {
    return {
      top: clampTop((viewport.height - height) / 2),
      left: clampLeft((viewport.width - width) / 2),
      width,
      placement: 'center',
    };
  }

  const spot = computeSpotlightBox(target, viewport);
  const spotRight = spot.left + spot.width;
  const spotBottom = spot.top + spot.height;
  const centerX = spot.left + spot.width / 2 - width / 2;
  const centerY = spot.top + spot.height / 2 - height / 2;

  const order: TourPlacement[] = [
    preferred,
    ...(['bottom', 'top', 'right', 'left'] as const).filter((p) => p !== preferred),
  ];

  const fits: Record<TourPlacement, boolean> = {
    bottom: spotBottom + CARD_GAP + height <= viewport.height - VIEWPORT_MARGIN,
    top: spot.top - CARD_GAP - height >= minTop,
    right: spotRight + CARD_GAP + width <= viewport.width - VIEWPORT_MARGIN,
    left: spot.left - CARD_GAP - width >= VIEWPORT_MARGIN,
  };

  const coords: Record<TourPlacement, { top: number; left: number }> = {
    bottom: { top: clampTop(spotBottom + CARD_GAP), left: clampLeft(centerX) },
    top: { top: clampTop(spot.top - CARD_GAP - height), left: clampLeft(centerX) },
    right: { top: clampTop(centerY), left: clampLeft(spotRight + CARD_GAP) },
    left: { top: clampTop(centerY), left: clampLeft(spot.left - CARD_GAP - width) },
  };

  for (const placement of order) {
    if (fits[placement]) {
      return { ...coords[placement], width, placement };
    }
  }

  // Fallback when target fills most of the viewport: dock cleanly inside safe bottom area.
  return {
    top: maxTop,
    left: clampLeft(centerX),
    width,
    placement: 'bottom',
  };
}
