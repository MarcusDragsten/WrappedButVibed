import { FormEvent, KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, ChevronDown, Disc3, HelpCircle, Loader2, Music } from 'lucide-react';
import { api } from '../api/client';
import {
  formatAlbumEntry,
  formatRankedList,
  formatTitleArtist,
  formatTopSongs,
  type SongRow,
} from '../utils/listFormatting';

const WAKEUP_NOTICE_DELAY_MS = 3500;
const WAKEUP_NOTICE_TEXT =
  'Waking up server, hang tight — this can take ~30–60 seconds after idle...';
const OTHER_SOUND_STATUS = '__other__';

const emptySongRows = (): SongRow[] =>
  Array.from({ length: 5 }, () => ({ title: '', artist: '' }));
const emptyRankedRows = (): string[] => Array.from({ length: 5 }, () => '');

const inputCls =
  'w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none';
const compactInputCls =
  'w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none';
const labelCls = 'block text-sm font-medium text-[#B3BDB8] mb-1.5';

function StorySection({
  step,
  title,
  hint,
  children,
}: {
  step?: number;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-[#2A3137] bg-[#14171A] p-6 space-y-4">
      <div className="space-y-1">
        <div className="flex items-center gap-2.5">
          {step != null && (
            <span className="tabular-nums-mono inline-flex h-6 min-w-[2rem] items-center justify-center rounded-md border border-[#1ED760]/40 bg-[#0B0D0E] px-1.5 text-xs font-bold text-[#1ED760]">
              {String(step).padStart(2, '0')}
            </span>
          )}
          <h2 className="text-lg font-bold text-[#F5F7F5]">{title}</h2>
        </div>
        {hint && <p className="text-xs text-[#8B9690]">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

export function IntakePage() {
  const { token = '' } = useParams();
  const [quizTitle, setQuizTitle] = useState('');
  const [open, setOpen] = useState(true);
  const [soundChoices, setSoundChoices] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [submittedName, setSubmittedName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [wakingUp, setWakingUp] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const submitAbortRef = useRef<AbortController | null>(null);
  const submitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelConfirmBtnRef = useRef<HTMLButtonElement | null>(null);

  const [nickname, setNickname] = useState('');
  const [topSongs, setTopSongs] = useState<SongRow[]>(emptySongRows);
  const [topSongPlayCount, setTopSongPlayCount] = useState('');
  const [topArtists, setTopArtists] = useState<string[]>(emptyRankedRows);
  const [topGenres, setTopGenres] = useState<string[]>(emptyRankedRows);
  const [genresCount, setGenresCount] = useState('');
  const [songsCount, setSongsCount] = useState('');
  const [artistsCount, setArtistsCount] = useState('');
  const [minutesListened, setMinutesListened] = useState('');
  const [topAlbumTitle, setTopAlbumTitle] = useState('');
  const [topAlbumArtist, setTopAlbumArtist] = useState('');
  const [topPodcast, setTopPodcast] = useState('');
  const [introTrackTitle, setIntroTrackTitle] = useState('');
  const [introTrackArtist, setIntroTrackArtist] = useState('');
  const [listeningAge, setListeningAge] = useState('');
  const [soundStatus, setSoundStatus] = useState('');
  const [soundStatusOther, setSoundStatusOther] = useState(false);
  const [listeningPlace, setListeningPlace] = useState('');
  const [yearAsBook, setYearAsBook] = useState('');
  const [listeningPower, setListeningPower] = useState('');
  const [topArtistRankPct, setTopArtistRankPct] = useState('');
  const [topArtistGlobalFanRank, setTopArtistGlobalFanRank] = useState('');
  const [showCardFlipHelp, setShowCardFlipHelp] = useState(false);
  const [audioTwinLocation, setAudioTwinLocation] = useState('');
  const [audioTwinGiftSongTitle, setAudioTwinGiftSongTitle] = useState('');
  const [audioTwinGiftSongArtist, setAudioTwinGiftSongArtist] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    setWakingUp(false);

    const wakeupTimer = setTimeout(() => setWakingUp(true), WAKEUP_NOTICE_DELAY_MS);

    api
      .getIntakeInfo(token, {
        signal: controller.signal,
        onWakeupRetry: () => setWakingUp(true),
      })
      .then((info) => {
        if (controller.signal.aborted) return;
        setQuizTitle(info.quiz_title);
        setOpen(info.submissions_open);
        setSoundChoices(info.sound_status_choices);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load intake form.');
      })
      .finally(() => {
        clearTimeout(wakeupTimer);
        if (controller.signal.aborted) return;
        setWakingUp(false);
        setLoading(false);
      });

    return () => {
      clearTimeout(wakeupTimer);
      controller.abort();
    };
  }, [token, loadAttempt]);

  useEffect(() => {
    return () => {
      if (submitTimerRef.current !== null) clearTimeout(submitTimerRef.current);
      submitAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!confirmOpen) return;
    cancelConfirmBtnRef.current?.focus();
    if (submitting) return;
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') {
        setConfirmOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmOpen, submitting]);

  function buildPayload() {
    return {
      nickname: nickname.trim(),
      top_songs: formatTopSongs(topSongs),
      top_song_play_count: topSongPlayCount ? Number(topSongPlayCount) : null,
      top_artists: formatRankedList(topArtists),
      top_genres: formatRankedList(topGenres),
      genres_count: genresCount ? Number(genresCount) : null,
      songs_count: songsCount ? Number(songsCount) : null,
      artists_count: artistsCount ? Number(artistsCount) : null,
      minutes_listened: minutesListened ? Number(minutesListened) : null,
      top_album: formatAlbumEntry(topAlbumTitle, topAlbumArtist),
      top_podcast: topPodcast.trim() || null,
      intro_track: formatTitleArtist(introTrackTitle, introTrackArtist),
      listening_age: listeningAge ? Number(listeningAge) : null,
      sound_status: soundStatus.trim() || null,
      listening_place: listeningPlace.trim() || null,
      year_as_book: yearAsBook.trim() || null,
      listening_power: listeningPower ? Number(listeningPower) : null,
      top_artist_rank_pct: topArtistRankPct ? Number(topArtistRankPct) : null,
      top_artist_global_fan_rank: topArtistGlobalFanRank
        ? Number(topArtistGlobalFanRank)
        : null,
      audio_twin_location: audioTwinLocation.trim() || null,
      audio_twin_gift_song: formatTitleArtist(audioTwinGiftSongTitle, audioTwinGiftSongArtist),
    };
  }

  function hasAnyStat(payload: ReturnType<typeof buildPayload>): boolean {
    return Boolean(
      payload.top_songs.length ||
        payload.top_artists.length ||
        payload.top_genres.length ||
        payload.genres_count !== null ||
        payload.songs_count !== null ||
        payload.artists_count !== null ||
        payload.minutes_listened !== null ||
        payload.top_album ||
        payload.top_podcast ||
        payload.intro_track ||
        payload.listening_age !== null ||
        payload.sound_status ||
        payload.listening_place ||
        payload.year_as_book ||
        payload.listening_power !== null ||
        payload.top_artist_global_fan_rank !== null ||
        payload.audio_twin_location ||
        payload.audio_twin_gift_song
    );
  }

  function countOtherStats(payload: ReturnType<typeof buildPayload>): number {
    return [
      payload.genres_count !== null,
      payload.songs_count !== null,
      payload.artists_count !== null,
      payload.top_song_play_count !== null,
      payload.minutes_listened !== null,
      payload.listening_age !== null,
      payload.top_podcast !== null,
      payload.sound_status !== null,
      payload.listening_place !== null,
      payload.year_as_book !== null,
      payload.listening_power !== null,
      payload.top_artist_rank_pct !== null,
      payload.top_artist_global_fan_rank !== null,
      payload.audio_twin_location !== null,
    ].filter(Boolean).length;
  }

  function handleFormKeyDown(e: KeyboardEvent<HTMLFormElement>) {
    if (
      e.key === 'Enter' &&
      (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)
    ) {
      e.preventDefault();
    }
  }

  function handleRequestConfirm(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const payload = buildPayload();
    if (!payload.nickname) {
      setSubmitError('Please enter your nickname.');
      return;
    }
    if (!hasAnyStat(payload)) {
      setSubmitError(
        'Please fill in at least one music stat (such as a song, artist, or genre) before submitting.'
      );
      return;
    }
    setSubmitError('');
    setConfirmOpen(true);
  }

  async function handleConfirmedSubmit() {
    if (submitting) return;

    const controller = new AbortController();
    submitAbortRef.current = controller;
    setSubmitError('');
    setSubmitting(true);
    setWakingUp(false);

    submitTimerRef.current = setTimeout(() => setWakingUp(true), WAKEUP_NOTICE_DELAY_MS);

    try {
      const res = await api.submitIntake(token, buildPayload(), {
        signal: controller.signal,
        onWakeupRetry: () => setWakingUp(true),
      });
      if (controller.signal.aborted) return;
      setConfirmOpen(false);
      setSubmittedName(res.nickname);
    } catch (err) {
      if (controller.signal.aborted) return;
      setSubmitError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      if (submitTimerRef.current !== null) {
        clearTimeout(submitTimerRef.current);
        submitTimerRef.current = null;
      }
      if (submitAbortRef.current === controller) {
        submitAbortRef.current = null;
      }
      if (!controller.signal.aborted) {
        setWakingUp(false);
        setSubmitting(false);
      }
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#0B0D0E] px-6 text-center space-y-3 text-[#B3BDB8]">
        <Loader2 className="h-7 w-7 animate-spin text-[#1ED760]" aria-hidden="true" />
        <p>Loading 2026 music intake form...</p>
        {wakingUp && (
          <p role="status" className="max-w-md text-sm text-[#1ED760]">
            {WAKEUP_NOTICE_TEXT}
          </p>
        )}
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#0B0D0E] px-6 text-center space-y-4">
        <h1 className="text-3xl font-bold">Submission link unavailable</h1>
        <p className="text-[#B3BDB8]">{loadError}</p>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setLoadAttempt((n) => n + 1)}
            className="rounded-lg bg-[#1ED760] px-4 py-2 text-sm font-bold text-[#071A0D] hover:bg-[#19C255]"
          >
            Try Again
          </button>
          <Link to="/" className="text-sm font-semibold text-[#1ED760] hover:underline">
            Back to home
          </Link>
        </div>
      </div>
    );
  }

  if (submittedName) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#0B0D0E] px-6 text-center space-y-5">
        <CheckCircle2 className="h-14 w-14 text-[#1ED760]" aria-hidden="true" />
        <h1 className="text-3xl font-bold">Locked in, {submittedName}!</h1>
        <p className="max-w-md text-[#B3BDB8]">
          Your 2026 music stats are saved for <strong>{quizTitle}</strong>. Your host will share
          the 6-letter room PIN when it&apos;s game time.
        </p>
        <Link
          to="/join"
          className="rounded-lg bg-[#1ED760] px-6 py-3 text-sm font-bold text-[#071A0D] hover:bg-[#19C255]"
        >
          Go to Join Page
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0D0E] px-6 py-10">
      <div className="mx-auto max-w-2xl space-y-8">
        <header className="space-y-2 border-b border-[#2A3137] pb-6">
          <div className="flex items-center gap-2 text-[#1ED760]">
            <Disc3 className="h-5 w-5" aria-hidden="true" />
            <span className="text-sm font-semibold">WrappedButVibed · 2026 Music Intake</span>
          </div>
          <h1 className="text-3xl font-extrabold">{quizTitle}</h1>
          <p className="text-sm text-[#B3BDB8]">
            Sections follow Spotify Wrapped 2026 story order so Spotify users can tap straight
            through. Only your nickname is stored.
          </p>
        </header>

        {!open ? (
          <div className="rounded-xl border border-[#2A3137] bg-[#14171A] p-6">
            <h2 className="text-xl font-bold">Submissions are closed</h2>
            <p className="mt-2 text-sm text-[#B3BDB8]">
              The host has closed new entries for this quiz.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            <aside
              aria-label="No Spotify required"
              className="flex items-start gap-3.5 rounded-xl border border-[#1ED760]/35 bg-[#14171A] p-5"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1ED760]/30 bg-[#1ED760]/10 text-[#1ED760]">
                <Music className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="space-y-1.5 text-sm">
                <p className="font-bold text-[#F5F7F5]">No Spotify? You can still play!</p>
                <p className="text-[#B3BDB8]">
                  You don&apos;t need Spotify to join — use Apple Music Replay, YouTube Music
                  Recap, Tidal, another service, or just enter your favorite songs, artists, and
                  albums from memory.
                </p>
                <p className="text-[#B3BDB8]">
                  <strong className="font-semibold text-[#F5F7F5]">
                    Only Nickname is required
                  </strong>{' '}
                  — fill out all the fields you have info for and skip any cards that don&apos;t
                  apply to you.
                </p>
              </div>
            </aside>

            <form
              onSubmit={handleRequestConfirm}
              onKeyDown={handleFormKeyDown}
              className="space-y-6"
            >
            <StorySection title="Your Name">
              <div>
                <label htmlFor="in-nick" className={labelCls}>
                  Nickname (required)
                </label>
                <input
                  id="in-nick"
                  required
                  maxLength={40}
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="How your friends know you"
                  className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-3 text-base text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                />
              </div>
            </StorySection>

            <StorySection step={1} title="Intro Song">
              <fieldset className="space-y-2">
                <legend className="block text-sm font-medium text-[#B3BDB8]">
                  First song of 2026 (song title and artist)
                </legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    id="in-intro-title"
                    aria-label="Intro Song title"
                    maxLength={100}
                    value={introTrackTitle}
                    onChange={(e) => setIntroTrackTitle(e.target.value)}
                    placeholder="Song title (e.g. Midnight City)"
                    className={inputCls}
                  />
                  <input
                    id="in-intro-artist"
                    aria-label="Intro Song artist"
                    maxLength={57}
                    value={introTrackArtist}
                    onChange={(e) => setIntroTrackArtist(e.target.value)}
                    placeholder="Artist (e.g. M83)"
                    className={inputCls}
                  />
                </div>
              </fieldset>
            </StorySection>

            <StorySection step={2} title="Total Minutes">
              <div>
                <label htmlFor="in-minutes" className={labelCls}>
                  Total Minutes Listened
                </label>
                <input
                  id="in-minutes"
                  type="number"
                  min={0}
                  max={527040}
                  value={minutesListened}
                  onChange={(e) => setMinutesListened(e.target.value)}
                  placeholder="e.g. 42500"
                  className={`tabular-nums-mono ${inputCls}`}
                />
              </div>
            </StorySection>

            <StorySection step={3} title="Listening Age">
              <div>
                <label htmlFor="in-age" className={labelCls}>
                  Listening Age
                </label>
                <input
                  id="in-age"
                  type="number"
                  min={5}
                  max={120}
                  value={listeningAge}
                  onChange={(e) => setListeningAge(e.target.value)}
                  placeholder="e.g. 34"
                  className={`tabular-nums-mono ${inputCls}`}
                />
              </div>
            </StorySection>

            <StorySection step={4} title="Genres">
              <div className="space-y-4">
                <div>
                  <label htmlFor="in-genres-count" className={labelCls}>
                    Number of genres listened to
                  </label>
                  <input
                    id="in-genres-count"
                    type="number"
                    min={0}
                    max={10000}
                    value={genresCount}
                    onChange={(e) => setGenresCount(e.target.value)}
                    placeholder="e.g. 142"
                    className={`tabular-nums-mono ${inputCls}`}
                  />
                </div>
                <fieldset className="space-y-2.5">
                  <legend className="block text-sm font-medium text-[#B3BDB8]">
                    Top 5 Genres (#1 first)
                  </legend>
                  <div className="space-y-2">
                    {topGenres.map((genre, idx) => (
                      <div key={idx} className="grid grid-cols-[2rem_1fr] items-center gap-2">
                        <span className="tabular-nums-mono text-xs font-bold text-[#1ED760]">
                          #{idx + 1}
                        </span>
                        <input
                          id={`in-genre-${idx + 1}`}
                          aria-label={`Top genre #${idx + 1}`}
                          value={genre}
                          onChange={(e) =>
                            setTopGenres((prev) =>
                              prev.map((item, i) => (i === idx ? e.target.value : item))
                            )
                          }
                          placeholder={
                            idx === 0 ? '#1 Genre (e.g. Synthpop)' : `#${idx + 1} Genre`
                          }
                          className={compactInputCls}
                        />
                      </div>
                    ))}
                  </div>
                </fieldset>
              </div>
            </StorySection>

            <StorySection step={5} title="Sound Status">
              <div>
                <label htmlFor="in-status" className={labelCls}>
                  Sound Status
                </label>
                <select
                  id="in-status"
                  value={soundStatusOther ? OTHER_SOUND_STATUS : soundStatus}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === OTHER_SOUND_STATUS) {
                      setSoundStatusOther(true);
                      setSoundStatus('');
                    } else {
                      setSoundStatusOther(false);
                      setSoundStatus(val);
                    }
                  }}
                  className={inputCls}
                >
                  <option value="">Select Sound Status</option>
                  {soundChoices.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  <option value={OTHER_SOUND_STATUS}>Other (type custom)</option>
                </select>
                {soundStatusOther && (
                  <input
                    id="in-status-custom"
                    aria-label="Custom Sound Status"
                    maxLength={80}
                    value={soundStatus}
                    onChange={(e) => setSoundStatus(e.target.value)}
                    placeholder="Type your Sound Status (e.g. Åpent forhold)"
                    className={`mt-2 ${inputCls}`}
                  />
                )}
              </div>
            </StorySection>

            <StorySection step={6} title="Top Songs">
              <div className="space-y-4">
                <div>
                  <label htmlFor="in-songs-count" className={labelCls}>
                    Number of songs listened to
                  </label>
                  <input
                    id="in-songs-count"
                    type="number"
                    min={0}
                    max={500000}
                    value={songsCount}
                    onChange={(e) => setSongsCount(e.target.value)}
                    placeholder="e.g. 1840"
                    className={`tabular-nums-mono ${inputCls}`}
                  />
                </div>
                <fieldset className="space-y-2.5">
                  <legend className="block text-sm font-medium text-[#B3BDB8]">
                    Top 5 Songs (#1 first — song title and artist)
                  </legend>
                  <div className="space-y-2">
                    {topSongs.map((row, idx) => (
                      <div key={idx} className="grid grid-cols-[2rem_1fr_1fr] items-center gap-2">
                        <span className="tabular-nums-mono text-xs font-bold text-[#1ED760]">
                          #{idx + 1}
                        </span>
                        <input
                          id={`in-song-title-${idx + 1}`}
                          aria-label={`Song #${idx + 1} title`}
                          value={row.title}
                          onChange={(e) =>
                            setTopSongs((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, title: e.target.value } : item
                              )
                            )
                          }
                          placeholder={
                            idx === 0 ? 'Song title (e.g. Midnight City)' : 'Song title'
                          }
                          className={compactInputCls}
                        />
                        <input
                          id={`in-song-artist-${idx + 1}`}
                          aria-label={`Song #${idx + 1} artist`}
                          value={row.artist}
                          onChange={(e) =>
                            setTopSongs((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, artist: e.target.value } : item
                              )
                            )
                          }
                          placeholder={idx === 0 ? 'Artist (e.g. M83)' : 'Artist'}
                          className={compactInputCls}
                        />
                      </div>
                    ))}
                  </div>
                </fieldset>
                <div>
                  <label htmlFor="in-plays" className={labelCls}>
                    #1 Song Play Count
                  </label>
                  <input
                    id="in-plays"
                    type="number"
                    min={0}
                    max={100000}
                    value={topSongPlayCount}
                    onChange={(e) => setTopSongPlayCount(e.target.value)}
                    placeholder="e.g. 184"
                    className={`tabular-nums-mono ${inputCls}`}
                  />
                </div>
              </div>
            </StorySection>

            <StorySection
              step={7}
              title="Top Album"
              hint="Adding the artist for Top Album helps automatically play a top song from that album during the question."
            >
              <fieldset className="space-y-2">
                <legend className="block text-sm font-medium text-[#B3BDB8]">
                  Top Album (album title and artist)
                </legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    id="in-album-title"
                    aria-label="Top Album title"
                    maxLength={100}
                    value={topAlbumTitle}
                    onChange={(e) => setTopAlbumTitle(e.target.value)}
                    placeholder="Album title (e.g. Hurry Up, We're Dreaming)"
                    className={inputCls}
                  />
                  <input
                    id="in-album-artist"
                    aria-label="Top Album artist"
                    maxLength={57}
                    value={topAlbumArtist}
                    onChange={(e) => setTopAlbumArtist(e.target.value)}
                    placeholder="Artist (e.g. M83)"
                    className={inputCls}
                  />
                </div>
              </fieldset>
            </StorySection>

            <StorySection step={8} title="Listening Place">
              <div>
                <label htmlFor="in-place" className={labelCls}>
                  Listening Place
                </label>
                <input
                  id="in-place"
                  value={listeningPlace}
                  onChange={(e) => setListeningPlace(e.target.value)}
                  placeholder="e.g. Rainy Vinyl Basement"
                  className={inputCls}
                />
              </div>
            </StorySection>

            <StorySection step={9} title="Top Artists">
              <div className="space-y-5">
                <div>
                  <label htmlFor="in-artists-count" className={labelCls}>
                    Number of artists listened to
                  </label>
                  <input
                    id="in-artists-count"
                    type="number"
                    min={0}
                    max={500000}
                    value={artistsCount}
                    onChange={(e) => setArtistsCount(e.target.value)}
                    placeholder="e.g. 640"
                    className={`tabular-nums-mono ${inputCls}`}
                  />
                </div>

                <fieldset className="space-y-2.5">
                  <legend className="block text-sm font-medium text-[#B3BDB8]">
                    Top 5 Artists (#1 first)
                  </legend>
                  <div className="space-y-2">
                    {topArtists.map((artist, idx) => (
                      <div key={idx} className="grid grid-cols-[2rem_1fr] items-center gap-2">
                        <span className="tabular-nums-mono text-xs font-bold text-[#1ED760]">
                          #{idx + 1}
                        </span>
                        <input
                          id={`in-artist-${idx + 1}`}
                          aria-label={`Top artist #${idx + 1}`}
                          value={artist}
                          onChange={(e) =>
                            setTopArtists((prev) =>
                              prev.map((item, i) => (i === idx ? e.target.value : item))
                            )
                          }
                          placeholder={
                            idx === 0 ? '#1 Artist (e.g. M83)' : `#${idx + 1} Artist`
                          }
                          className={compactInputCls}
                        />
                      </div>
                    ))}
                  </div>
                </fieldset>

                <div className="border-t border-[#2A3137] pt-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#F5F7F5]">
                      #1 Artist Trading Card
                    </h3>
                    <button
                      type="button"
                      aria-expanded={showCardFlipHelp}
                      aria-controls="card-flip-helper"
                      onClick={() => setShowCardFlipHelp((openHelp) => !openHelp)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-1.5 text-xs font-semibold text-[#1ED760] hover:border-[#1ED760]"
                    >
                      <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {showCardFlipHelp
                          ? 'Hide card flip example'
                          : 'Where do I find these? Show card flip example'}
                      </span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${
                          showCardFlipHelp ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>

                  {showCardFlipHelp && (
                    <div
                      id="card-flip-helper"
                      className="flex flex-col items-center gap-4 rounded-xl border border-[#2A3137] bg-[#0B0D0E] p-4 sm:flex-row sm:items-start"
                    >
                      <img
                        src="/power-ranking-card-flip.gif"
                        alt="Animated Spotify Wrapped 2026 Top Artist Trading Card flipping from front (Top Listener % and Global Fan #) to back (Listening Power out of 1,000)"
                        loading="lazy"
                        width={280}
                        height={548}
                        className="w-44 shrink-0 rounded-lg border border-[#2A3137]"
                      />
                      <div className="space-y-3 text-sm text-[#B3BDB8]">
                        <p className="font-semibold text-[#F5F7F5]">
                          Tap your #1 Artist Trading Card in Spotify Wrapped to flip it over:
                        </p>
                        <ul className="space-y-2 text-xs leading-relaxed">
                          <li>
                            <strong className="text-[#F5F7F5]">Front of card:</strong> Top Listener
                            % (e.g. <span className="tabular-nums-mono text-[#1ED760]">2%</span>)
                            and Global Fan # (e.g.{' '}
                            <span className="tabular-nums-mono text-[#1ED760]">2,628,758</span>).
                          </li>
                          <li>
                            <strong className="text-[#F5F7F5]">Tap card to flip:</strong> Listening
                            Power out of 1,000 (e.g.{' '}
                            <span className="tabular-nums-mono text-[#1ED760]">595/1000</span>).
                          </li>
                        </ul>
                      </div>
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-3">
                    <div>
                      <label htmlFor="in-rank" className={labelCls}>
                        Top Listener %
                      </label>
                      <input
                        id="in-rank"
                        type="number"
                        step="any"
                        min={0.001}
                        max={100}
                        value={topArtistRankPct}
                        onChange={(e) => setTopArtistRankPct(e.target.value)}
                        placeholder="e.g. 2 or 0.5"
                        className={`tabular-nums-mono ${inputCls}`}
                      />
                    </div>
                    <div>
                      <label htmlFor="in-global-fan-rank" className={labelCls}>
                        Global Fan #
                      </label>
                      <input
                        id="in-global-fan-rank"
                        type="number"
                        min={1}
                        max={500000000}
                        value={topArtistGlobalFanRank}
                        onChange={(e) => setTopArtistGlobalFanRank(e.target.value)}
                        placeholder="e.g. 2628758"
                        className={`tabular-nums-mono ${inputCls}`}
                      />
                    </div>
                    <div>
                      <label htmlFor="in-power" className={labelCls}>
                        Listening Power (1–1,000)
                      </label>
                      <input
                        id="in-power"
                        type="number"
                        min={1}
                        max={1000}
                        value={listeningPower}
                        onChange={(e) => setListeningPower(e.target.value)}
                        placeholder="e.g. 595"
                        className={`tabular-nums-mono ${inputCls}`}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </StorySection>

            <StorySection step={10} title="Audio Twin">
              <div className="space-y-4">
                <div>
                  <label htmlFor="in-twin-loc" className={labelCls}>
                    Audio Twin (Country / City)
                  </label>
                  <input
                    id="in-twin-loc"
                    value={audioTwinLocation}
                    onChange={(e) => setAudioTwinLocation(e.target.value)}
                    placeholder="e.g. Reykjavik, Iceland"
                    className={inputCls}
                  />
                </div>
                <fieldset className="space-y-2">
                  <legend className="block text-sm font-medium text-[#B3BDB8]">
                    Audio Twin Gift Song (song title and artist)
                  </legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      id="in-twin-song-title"
                      aria-label="Audio Twin Gift Song title"
                      maxLength={100}
                      value={audioTwinGiftSongTitle}
                      onChange={(e) => setAudioTwinGiftSongTitle(e.target.value)}
                      placeholder="Song title (e.g. Starlight)"
                      className={inputCls}
                    />
                    <input
                      id="in-twin-song-artist"
                      aria-label="Audio Twin Gift Song artist"
                      maxLength={57}
                      value={audioTwinGiftSongArtist}
                      onChange={(e) => setAudioTwinGiftSongArtist(e.target.value)}
                      placeholder="Artist (e.g. Muse)"
                      className={inputCls}
                    />
                  </div>
                </fieldset>
              </div>
            </StorySection>

            <StorySection
              title="Bonus / Optional Cards"
              hint="Not everyone gets these cards — skip anything that doesn't apply to you."
            >
              <div className="space-y-4">
                <div>
                  <label htmlFor="in-podcast" className={labelCls}>
                    Top Podcast (optional — title only)
                  </label>
                  <input
                    id="in-podcast"
                    value={topPodcast}
                    onChange={(e) => setTopPodcast(e.target.value)}
                    placeholder="Podcast title only"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="in-book" className={labelCls}>
                    Your Year as a Book (audiobooks only — optional)
                  </label>
                  <input
                    id="in-book"
                    value={yearAsBook}
                    onChange={(e) => setYearAsBook(e.target.value)}
                    placeholder="e.g. Electric Dreams at 2 AM"
                    className={inputCls}
                  />
                  <p className="mt-1 text-xs text-[#8B9690]">
                    Only appears for Spotify audiobook listeners — leave blank if you didn&apos;t
                    get this card or don&apos;t use Spotify.
                  </p>
                </div>
              </div>
            </StorySection>

            {submitError && !confirmOpen && (
              <div
                role="alert"
                className="rounded-lg border border-[#E84545] bg-[#14171A] p-4 text-sm text-[#E84545]"
              >
                {submitError}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-[#1ED760] px-6 py-4 text-base font-bold text-[#071A0D] hover:bg-[#19C255] disabled:opacity-50"
            >
              Submit My 2026 Music Stats
            </button>
          </form>
          </div>
        )}

        {confirmOpen &&
          (() => {
            const preview = buildPayload();
            const otherStatCount = countOtherStats(preview);
            return (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 py-6"
                role="presentation"
                onClick={() => {
                  if (!submitting) setConfirmOpen(false);
                }}
              >
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="confirm-submit-title"
                  className="w-full max-w-md rounded-2xl border border-[#3D474F] bg-[#14171A] p-6 space-y-5 shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="space-y-1.5">
                    <h2 id="confirm-submit-title" className="text-xl font-extrabold text-[#F5F7F5]">
                      Ready to submit your stats?
                    </h2>
                    <p className="text-sm text-[#B3BDB8]">
                      Double-check your entries before sending them to the host.
                    </p>
                  </div>

                  <dl className="divide-y divide-[#2A3137] rounded-xl border border-[#2A3137] bg-[#0B0D0E] px-4 text-sm">
                    <div className="flex items-center justify-between gap-4 py-2.5">
                      <dt className="text-[#8B9690]">Nickname</dt>
                      <dd className="font-bold text-[#F5F7F5] truncate">{preview.nickname}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-2.5">
                      <dt className="text-[#8B9690]">Top Songs</dt>
                      <dd className="tabular-nums-mono font-semibold text-[#F5F7F5]">
                        {preview.top_songs.length} / 5
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-2.5">
                      <dt className="text-[#8B9690]">Top Artists</dt>
                      <dd className="tabular-nums-mono font-semibold text-[#F5F7F5]">
                        {preview.top_artists.length} / 5
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-2.5">
                      <dt className="text-[#8B9690]">Top Genres</dt>
                      <dd className="tabular-nums-mono font-semibold text-[#F5F7F5]">
                        {preview.top_genres.length} / 5
                      </dd>
                    </div>
                    {preview.intro_track && (
                      <div className="flex items-center justify-between gap-4 py-2.5">
                        <dt className="text-[#8B9690] shrink-0">Intro Song</dt>
                        <dd className="font-semibold text-[#F5F7F5] truncate">
                          {preview.intro_track}
                        </dd>
                      </div>
                    )}
                    {preview.top_album && (
                      <div className="flex items-center justify-between gap-4 py-2.5">
                        <dt className="text-[#8B9690] shrink-0">Top Album</dt>
                        <dd className="font-semibold text-[#F5F7F5] truncate">
                          {preview.top_album}
                        </dd>
                      </div>
                    )}
                    {preview.audio_twin_gift_song && (
                      <div className="flex items-center justify-between gap-4 py-2.5">
                        <dt className="text-[#8B9690] shrink-0">Gift Song</dt>
                        <dd className="font-semibold text-[#F5F7F5] truncate">
                          {preview.audio_twin_gift_song}
                        </dd>
                      </div>
                    )}
                    {(preview.genres_count !== null ||
                      preview.songs_count !== null ||
                      preview.artists_count !== null) && (
                      <div className="flex items-center justify-between gap-4 py-2.5">
                        <dt className="text-[#8B9690] shrink-0">Totals</dt>
                        <dd className="tabular-nums-mono font-semibold text-[#F5F7F5] truncate">
                          {[
                            preview.genres_count !== null
                              ? `${preview.genres_count.toLocaleString()} genres`
                              : null,
                            preview.songs_count !== null
                              ? `${preview.songs_count.toLocaleString()} songs`
                              : null,
                            preview.artists_count !== null
                              ? `${preview.artists_count.toLocaleString()} artists`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </dd>
                      </div>
                    )}
                    {preview.top_artist_global_fan_rank !== null && (
                      <div className="flex items-center justify-between gap-4 py-2.5">
                        <dt className="text-[#8B9690] shrink-0">Global Fan #</dt>
                        <dd className="tabular-nums-mono font-semibold text-[#F5F7F5]">
                          #{preview.top_artist_global_fan_rank.toLocaleString()}
                        </dd>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-4 py-2.5">
                      <dt className="text-[#8B9690]">Other stats filled</dt>
                      <dd className="tabular-nums-mono font-semibold text-[#F5F7F5]">
                        {otherStatCount}
                      </dd>
                    </div>
                  </dl>

                  {submitting && wakingUp && (
                    <div
                      role="status"
                      className="flex items-center gap-2.5 rounded-lg border border-[#1ED760]/50 bg-[#0B0D0E] p-3.5 text-sm text-[#1ED760]"
                    >
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                      <span>{WAKEUP_NOTICE_TEXT}</span>
                    </div>
                  )}

                  {submitError && (
                    <div
                      role="alert"
                      className="rounded-lg border border-[#E84545] bg-[#0B0D0E] p-3.5 text-sm text-[#E84545]"
                    >
                      {submitError}
                    </div>
                  )}

                  <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
                    <button
                      ref={cancelConfirmBtnRef}
                      type="button"
                      disabled={submitting}
                      onClick={() => setConfirmOpen(false)}
                      className="rounded-lg border border-[#3D474F] bg-[#1D2226] px-4 py-2.5 text-sm font-semibold text-[#F5F7F5] hover:border-[#F5F7F5] disabled:opacity-50"
                    >
                      Go back &amp; edit
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleConfirmedSubmit}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1ED760] px-5 py-2.5 text-sm font-bold text-[#071A0D] hover:bg-[#19C255] disabled:opacity-50"
                    >
                      {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                      {submitting
                        ? wakingUp
                          ? 'Waking up server...'
                          : 'Submitting...'
                        : 'Yes, submit my stats'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}

        <footer className="border-t border-[#2A3137] pt-5 text-center text-xs text-[#8B9690]">
          <Link to="/privacy" className="underline underline-offset-4 hover:text-[#F5F7F5]">
            Privacy Notice
          </Link>{' '}
          — your music stats are stored privately for this quiz host only.
        </footer>
      </div>
    </div>
  );
}
