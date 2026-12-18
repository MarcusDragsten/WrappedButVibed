export type RoundCategory =
  | 'top_song_mystery'
  | 'top_artist'
  | 'minutes_and_age'
  | 'vibe_cards'
  | 'superlatives_genres'
  | 'mystery_profile';

export interface ProfileClue {
  label: string;
  value: string;
  stage: 1 | 2 | 3;
}

export interface ProfileDossier {
  clues: ProfileClue[];
  top_artist?: string | null;
  top_song?: string | null;
  minutes_listened?: number | null;
  avatar_initial?: string | null;
}

export type QuestionMix = 'music_heavy' | 'all_music' | 'balanced';

export const QUESTION_MIX_OPTIONS: { value: QuestionMix; label: string }[] = [
  { value: 'all_music', label: 'Max Songs & Artists (default)' },
  { value: 'music_heavy', label: 'Songs & Artists focus' },
  { value: 'balanced', label: 'Balanced (all 5 categories)' },
];

export const QUESTION_MIX_DESCRIPTIONS: Record<QuestionMix, string> = {
  all_music:
    "Maximizes playable song, artist, and album rounds—prioritizing everyone's #1 tracks and artists first and skipping Superlatives & Genres.",
  music_heavy:
    'Mostly playable song and artist rounds, with a light mix of Superlatives, Vibe Cards, and Minutes & Age sprinkled in for variety.',
  balanced:
    'Even split across all 5 categories: Top Songs, Top Artists, Minutes & Age, Vibe Cards, and Superlatives & Genres.',
};

export type QuestionKind = 'multiple_choice' | 'numeric_guess';

export type GamePhase =
  | 'LOBBY'
  | 'QUESTION_INTRO'
  | 'QUESTION_ACTIVE'
  | 'QUESTION_REVEAL'
  | 'LEADERBOARD'
  | 'PODIUM';

export interface ScoringConfig {
  speed_bonus_enabled: boolean;
  timer_enabled: boolean;
  default_timer_seconds: number;
  base_points: number;
  max_speed_bonus: number;
  numeric_tolerance_pct: number;
}

export interface TrackRef {
  uri: string;
  name: string;
  artist: string;
  album_image_url?: string | null;
  start_ms: number;
  external_url?: string | null;
  album_name?: string | null;
}

export interface Quiz {
  id: string;
  title: string;
  intake_token: string;
  submissions_open: boolean;
  scoring: ScoringConfig;
  created_at: string;
  updated_at: string;
}

export interface Submission {
  id: string;
  quiz_id: string;
  submitted_at: string;
  nickname: string;
  top_songs: string[];
  top_song_play_count?: number | null;
  top_artists: string[];
  top_genres: string[];
  genres_count?: number | null;
  songs_count?: number | null;
  artists_count?: number | null;
  minutes_listened?: number | null;
  top_album?: string | null;
  top_podcast?: string | null;
  intro_track?: string | null;
  listening_age?: number | null;
  sound_status?: string | null;
  listening_place?: string | null;
  year_as_book?: string | null;
  listening_power?: number | null;
  top_artist_rank_pct?: number | null;
  top_artist_global_fan_rank?: number | null;
  audio_twin_location?: string | null;
  audio_twin_gift_song?: string | null;
}

export interface Question {
  id: string;
  quiz_id: string;
  position: number;
  category: RoundCategory;
  kind: QuestionKind;
  prompt: string;
  subtitle?: string | null;
  options: string[];
  correct_option_index?: number | null;
  correct_numeric_value?: number | null;
  numeric_unit?: string | null;
  numeric_min?: number | null;
  numeric_max?: number | null;
  reveal_detail?: string | null;
  spoiler_shield: boolean;
  track?: TrackRef | null;
  timer_seconds?: number | null;
  subject_nickname?: string | null;
  points_multiplier?: number;
  profile_dossier?: ProfileDossier | null;
}

export interface AuthState {
  authenticated: boolean;
  host: {
    host_id: string;
    display_name: string;
    auth_mode: string;
    spotify_connected: boolean;
    spotify_catalog_available: boolean;
  } | null;
  spotify_configured: boolean;
  spotify_catalog_available: boolean;
  dev_login_enabled: boolean;
  signup_invite_required: boolean;
}

export interface SpotifyPlaylist {
  id: string;
  name: string;
  owner: string;
  collaborative: boolean;
  track_count: number;
  image_url?: string | null;
}

export interface ImportPreview {
  headers: string[];
  sample_rows: Record<string, string>[];
  total_rows: number;
  suggested_mapping: Record<string, string>;
}

export interface LiveTrackPayload {
  uri: string;
  start_ms: number;
  masked: boolean;
  name: string | null;
  artist: string | null;
  album_image_url: string | null;
  external_url: string | null;
}

export interface LiveQuestionPayload {
  id: string;
  index: number;
  total: number;
  category: RoundCategory;
  kind: QuestionKind;
  prompt: string;
  subtitle?: string | null;
  options: string[];
  numeric_unit?: string | null;
  numeric_min?: number | null;
  numeric_max?: number | null;
  spoiler_shield: boolean;
  points_multiplier?: number;
  profile_dossier?: ProfileDossier | null;
  unlocked_clue_stage?: number | null;
  timer_enabled: boolean;
  timer_seconds: number;
  started_at_ms: number | null;
  answered_count: number;
  track: LiveTrackPayload | null;
  correct_option_index?: number | null;
  correct_numeric_value?: number | null;
  reveal_detail?: string | null;
  option_counts?: number[];
  numeric_guesses?: { nickname: string; value: number; points: number }[];
}

export interface LeaderboardEntry {
  player_id: string;
  nickname: string;
  score: number;
  rank: number;
  previous_rank: number | null;
  rank_delta: number;
  streak: number;
  connected: boolean;
}

export interface LiveGameState {
  type: 'state';
  pin: string;
  quiz_id: string;
  quiz_title: string;
  phase: GamePhase;
  question_index: number;
  total_questions: number;
  player_count: number;
  players: { id: string; nickname: string; score: number; connected: boolean }[];
  question: LiveQuestionPayload | null;
  leaderboard: LeaderboardEntry[];
  me?: {
    id: string;
    nickname: string;
    score: number;
    rank: number | null;
    rank_delta: number;
    streak: number;
    has_answered: boolean;
    last_answer: {
      option_index: number | null;
      numeric_value: number | null;
      is_correct: boolean;
      points_awarded: number;
    } | null;
  };
}

export const SOUND_STATUS_CHOICES = [
  'Single',
  'Married',
  'Love Triangle',
  'Open Relationship',
  'Long-Distance Relationship',
  "It's Complicated",
] as const;

export type SubmissionUpdate = Partial<Omit<Submission, 'id' | 'quiz_id' | 'submitted_at'>>;

export interface FuzzyVariant {
  value: string;
  count: number;
  submission_ids: string[];
  nicknames: string[];
}

export interface FuzzyCluster {
  field: string;
  suggested_canonical: string;
  variants: FuzzyVariant[];
  reason: string;
}

export interface FormatHint {
  submission_id: string;
  nickname: string;
  field: string;
  item_index?: number | null;
  raw_value: string;
  hint: string;
}

export type SpotifyCheckStatus = 'matched' | 'spelling_diff' | 'unmatched';

export interface SpotifyCheckItem {
  submission_id: string;
  nickname: string;
  field: string;
  item_index?: number | null;
  raw_value: string;
  status: SpotifyCheckStatus;
  matched_track?: TrackRef | null;
  suggested_value?: string | null;
}

export interface SubmissionAuditReport {
  spotify_connected: boolean;
  rate_limited: boolean;
  fuzzy_clusters: FuzzyCluster[];
  format_hints: FormatHint[];
  spotify_checks: SpotifyCheckItem[];
  matched_count: number;
  spelling_diff_count: number;
  unmatched_count: number;
}

export interface UnifySubmissionsPayload {
  field: string;
  from_values: string[];
  to_value: string;
  submission_ids?: string[] | null;
}

export interface UnifySubmissionsResponse {
  updated_count: number;
  submissions: Submission[];
}

export type CopyDuplicateMode = 'skip' | 'replace';

export interface CopySubmissionsPayload {
  source_quiz_id: string;
  submission_ids: string[];
  on_duplicate?: CopyDuplicateMode;
}

export interface CopySubmissionsResponse {
  copied_count: number;
  updated_count: number;
  skipped_count: number;
  skipped_nicknames: string[];
  submissions: Submission[];
}

export const CATEGORY_LABELS: Record<RoundCategory, string> = {
  top_song_mystery: 'Mystery Song & Intro',
  top_artist: 'Top Artist Card',
  minutes_and_age: 'Minutes & Listening Age',
  vibe_cards: '2026 Vibe Card',
  superlatives_genres: 'Group Superlative',
  mystery_profile: 'Mystery Profile · 2× Boss',
};

export type ExplorerArchetype =
  | 'Obsessive Repeater'
  | 'Heavy Explorer'
  | 'Endless Explorer'
  | 'Casual Tuner';

export interface TeamTotals {
  member_count: number;
  minutes_member_count: number;
  total_minutes: number;
  total_hours: number;
  total_days: number;
  avg_minutes: number | null;
  total_songs_discovered: number | null;
  total_artists_discovered: number | null;
  total_genres_explored: number | null;
  avg_listening_age: number | null;
}

export interface MinutesRankingEntry {
  nickname: string;
  minutes_listened: number;
  pct_of_max: number;
}

export interface ExplorerPoint {
  nickname: string;
  minutes: number;
  count: number;
  ratio_min_per_item: number | null;
  quadrant: ExplorerArchetype;
}

export interface ListeningAgeEntry {
  nickname: string;
  listening_age: number;
}

export interface SoundStatusSlice {
  status: string;
  count: number;
  pct: number;
  nicknames: string[];
}

export interface SharedItem {
  name: string;
  count: number;
  nicknames: string[];
}

export interface SuperfanEntry {
  nickname: string;
  artist: string | null;
  global_fan_rank: number | null;
  rank_pct: number | null;
  listening_power: number | null;
}

export interface SuperlativeLeader {
  nickname: string;
  value: number;
}

export interface AudioTwinEntry {
  location: string;
  nickname: string;
  gift_song: string | null;
}

export interface MixtapeEntry {
  submission_id: string;
  nickname: string;
  top_song: string | null;
  top_album: string | null;
  top_artist: string | null;
  top_song_play_count: number | null;
}

export interface CompatibilityMatch {
  partner: string;
  score: number;
  shared_artists: string[];
  shared_songs: string[];
  shared_genres: string[];
  shared_album: string | null;
}

export interface CompatibilityOpposite {
  partner: string;
  score: number;
  partner_sample_artists: string[];
  partner_sample_genres: string[];
}

export interface MemberCompatibility {
  nickname: string;
  closest_match: CompatibilityMatch | null;
  biggest_opposite: CompatibilityOpposite | null;
  top_matches: CompatibilityMatch[];
}

export interface ResolvedMixtapeItem {
  submission_id: string;
  nickname: string;
  track: TrackRef | null;
  album_image_url: string | null;
}

export interface ResolveMixtapeResponse {
  spotify_connected: boolean;
  rate_limited: boolean;
  items: ResolvedMixtapeItem[];
}

export interface CreateTeamPlaylistResponse {
  playlist_id: string;
  name: string;
  external_url: string | null;
  track_count: number;
}

export interface TeamWrappedShareStatus {
  enabled: boolean;
  share_token: string | null;
}

export interface TeamWrappedBody {
  quiz_title: string;
  totals: TeamTotals;
  minutes_ranking: {
    entries: MinutesRankingEntry[];
    team_avg_minutes: number | null;
  };
  explorer_vs_repeater: {
    x_metric: 'songs' | 'artists';
    median_minutes: number | null;
    median_count: number | null;
    points: ExplorerPoint[];
  };
  listening_ages: {
    entries: ListeningAgeEntry[];
    avg_age: number | null;
    youngest: ListeningAgeEntry | null;
    oldest: ListeningAgeEntry | null;
  };
  sound_statuses: SoundStatusSlice[];
  awards: {
    musical_soulmates: {
      pair: [string, string];
      shared_artists: string[];
      shared_songs: string[];
      shared_genres: string[];
      shared_album: string | null;
      score: number;
    } | null;
    lone_wolf: {
      nickname: string;
      total_shared_items: number;
      unique_sample: string[];
    } | null;
    team_top_artists: SharedItem[];
    team_top_genres: SharedItem[];
    shared_songs: SharedItem[];
    shared_albums: SharedItem[];
    biggest_superfan: {
      by_global_rank: SuperfanEntry | null;
      by_listening_power: SuperfanEntry | null;
    } | null;
    most_obsessed_loop: {
      nickname: string;
      play_count: number;
      song: string | null;
    } | null;
    most_minutes: SuperlativeLeader | null;
    most_genres: SuperlativeLeader | null;
    most_songs: SuperlativeLeader | null;
    most_artists: SuperlativeLeader | null;
  };
  locations: {
    listening_places: { location: string; nicknames: string[] }[];
    audio_twins: AudioTwinEntry[];
  };
  mixtape_entries: MixtapeEntry[];
  member_compatibilities: MemberCompatibility[];
}

export interface TeamWrappedData extends TeamWrappedBody {
  quiz_id: string;
  share_token?: string | null;
}

export interface SharedTeamWrappedData extends TeamWrappedBody {
  resolved_mixtape?: ResolvedMixtapeItem[];
}
