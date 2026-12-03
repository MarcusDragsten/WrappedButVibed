import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, Disc3, Loader2 } from 'lucide-react';
import { api } from '../api/client';

const WAKEUP_NOTICE_DELAY_MS = 3500;
const WAKEUP_NOTICE_TEXT =
  'Waking up server, hang tight — this can take ~30–60 seconds after idle...';
const OTHER_SOUND_STATUS = '__other__';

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

  const submitAbortRef = useRef<AbortController | null>(null);
  const submitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [nickname, setNickname] = useState('');
  const [topSongs, setTopSongs] = useState('');
  const [topSongPlayCount, setTopSongPlayCount] = useState('');
  const [topArtists, setTopArtists] = useState('');
  const [topGenres, setTopGenres] = useState('');
  const [minutesListened, setMinutesListened] = useState('');
  const [topAlbum, setTopAlbum] = useState('');
  const [topPodcast, setTopPodcast] = useState('');
  const [introTrack, setIntroTrack] = useState('');
  const [listeningAge, setListeningAge] = useState('');
  const [soundStatus, setSoundStatus] = useState('');
  const [soundStatusOther, setSoundStatusOther] = useState(false);
  const [listeningPlace, setListeningPlace] = useState('');
  const [yearAsBook, setYearAsBook] = useState('');
  const [listeningPower, setListeningPower] = useState('');
  const [topArtistRankPct, setTopArtistRankPct] = useState('');
  const [audioTwinLocation, setAudioTwinLocation] = useState('');
  const [audioTwinGiftSong, setAudioTwinGiftSong] = useState('');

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

  function splitLinesOrCommas(raw: string): string[] {
    return raw
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 5);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;

    const controller = new AbortController();
    submitAbortRef.current = controller;
    setSubmitError('');
    setSubmitting(true);
    setWakingUp(false);

    submitTimerRef.current = setTimeout(() => setWakingUp(true), WAKEUP_NOTICE_DELAY_MS);

    try {
      const res = await api.submitIntake(
        token,
        {
          nickname: nickname.trim(),
          top_songs: splitLinesOrCommas(topSongs),
          top_song_play_count: topSongPlayCount ? Number(topSongPlayCount) : null,
          top_artists: splitLinesOrCommas(topArtists),
          top_genres: splitLinesOrCommas(topGenres),
          minutes_listened: minutesListened ? Number(minutesListened) : null,
          top_album: topAlbum.trim() || null,
          top_podcast: topPodcast.trim() || null,
          intro_track: introTrack.trim() || null,
          listening_age: listeningAge ? Number(listeningAge) : null,
          sound_status: soundStatus.trim() || null,
          listening_place: listeningPlace.trim() || null,
          year_as_book: yearAsBook.trim() || null,
          listening_power: listeningPower ? Number(listeningPower) : null,
          top_artist_rank_pct: topArtistRankPct ? Number(topArtistRankPct) : null,
          audio_twin_location: audioTwinLocation.trim() || null,
          audio_twin_gift_song: audioTwinGiftSong.trim() || null,
        },
        {
          signal: controller.signal,
          onWakeupRetry: () => setWakingUp(true),
        }
      );
      if (controller.signal.aborted) return;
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
        <p>Loading Wrapped 2026 intake form...</p>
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
          Your Spotify Wrapped 2026 stats are saved for <strong>{quizTitle}</strong>. Your host will
          share the 6-letter room PIN when it&apos;s game time.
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
            <span className="text-sm font-semibold">WrappedButVibed · Wrapped 2026 Intake</span>
          </div>
          <h1 className="text-3xl font-extrabold">{quizTitle}</h1>
          <p className="text-sm text-[#B3BDB8]">
            Fill in your nickname plus whichever Spotify Wrapped 2026 stats you want in the quiz. No
            Spotify login or email required — only your nickname is stored.
          </p>
        </header>

        {!open ? (
          <div className="rounded-xl border border-[#2A3137] bg-[#14171A] p-6">
            <h2 className="text-xl font-bold">Submissions are closed</h2>
            <p className="mt-2 text-sm text-[#B3BDB8]">
              The host has closed new Wrapped entries for this quiz.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-8">
            <section className="rounded-xl border border-[#2A3137] bg-[#14171A] p-6 space-y-4">
              <h2 className="text-xl font-bold">Your Name</h2>
              <div>
                <label htmlFor="in-nick" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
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
            </section>

            <section className="rounded-xl border border-[#2A3137] bg-[#14171A] p-6 space-y-5">
              <h2 className="text-xl font-bold">Top Tracks, Artists &amp; Listening Time</h2>
              <div className="grid gap-5 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label htmlFor="in-songs" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
                    Top 5 Songs — include title and artist (one per line or comma-separated, #1 first)
                  </label>
                  <textarea
                    id="in-songs"
                    rows={3}
                    value={topSongs}
                    onChange={(e) => setTopSongs(e.target.value)}
                    placeholder={`Midnight City - M83\nEspresso - Sabrina Carpenter\nBlinding Lights - The Weeknd`}
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-3 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="in-plays" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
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
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="in-intro" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
                    Intro Track (first song of 2026 — title and artist)
                  </label>
                  <input
                    id="in-intro"
                    value={introTrack}
                    onChange={(e) => setIntroTrack(e.target.value)}
                    placeholder="e.g. Midnight City - M83"
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="in-artists" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
                    Top 5 Artists (comma separated, #1 first)
                  </label>
                  <input
                    id="in-artists"
                    value={topArtists}
                    onChange={(e) => setTopArtists(e.target.value)}
                    placeholder="M83, The Weeknd, Daft Punk"
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="in-genres" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
                    Top 5 Genres (comma separated)
                  </label>
                  <input
                    id="in-genres"
                    value={topGenres}
                    onChange={(e) => setTopGenres(e.target.value)}
                    placeholder="Synthpop, Indie Rock, House"
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="in-minutes" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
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
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="in-age" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
                    Listening Age 2.0
                  </label>
                  <input
                    id="in-age"
                    type="number"
                    min={5}
                    max={120}
                    value={listeningAge}
                    onChange={(e) => setListeningAge(e.target.value)}
                    placeholder="e.g. 34"
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="in-album" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
                    Top Album
                  </label>
                  <input
                    id="in-album"
                    value={topAlbum}
                    onChange={(e) => setTopAlbum(e.target.value)}
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="in-podcast" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
                    Top Podcast
                  </label>
                  <input
                    id="in-podcast"
                    value={topPodcast}
                    onChange={(e) => setTopPodcast(e.target.value)}
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                  />
                </div>
              </div>
            </section>

            <section className="rounded-xl border border-[#2A3137] bg-[#14171A] p-6 space-y-5">
              <div>
                <h2 className="text-xl font-bold">Wrapped 2026 Vibe &amp; Trading Cards</h2>
                <p className="mt-1 text-xs text-[#8B9690]">
                  Not everyone gets every Wrapped 2026 card — skip any that didn&apos;t appear in
                  your Wrapped.
                </p>
              </div>
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="in-status" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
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
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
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
                      className="mt-2 w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                    />
                  )}
                </div>
                <div>
                  <label htmlFor="in-place" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
                    Listening Place
                  </label>
                  <input
                    id="in-place"
                    value={listeningPlace}
                    onChange={(e) => setListeningPlace(e.target.value)}
                    placeholder="e.g. Rainy Vinyl Basement"
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="in-book" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
                    Your Year as a Book (Title — optional)
                  </label>
                  <input
                    id="in-book"
                    value={yearAsBook}
                    onChange={(e) => setYearAsBook(e.target.value)}
                    placeholder="e.g. Electric Dreams at 2 AM"
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                  />
                  <p className="mt-1 text-xs text-[#8B9690]">
                    Only appears if you listened to audiobooks on Spotify — leave blank if you
                    didn&apos;t get this card.
                  </p>
                </div>
                <div>
                  <label htmlFor="in-power" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
                    Top Artist Trading Card: Listening Power (1–1,000)
                  </label>
                  <input
                    id="in-power"
                    type="number"
                    min={1}
                    max={1000}
                    value={listeningPower}
                    onChange={(e) => setListeningPower(e.target.value)}
                    placeholder="e.g. 890"
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="in-rank" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
                    Top Artist Global Listener % (e.g. 0.5)
                  </label>
                  <input
                    id="in-rank"
                    type="number"
                    step="0.01"
                    min={0.001}
                    max={100}
                    value={topArtistRankPct}
                    onChange={(e) => setTopArtistRankPct(e.target.value)}
                    placeholder="e.g. 0.5"
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="in-twin-loc" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
                    Audio Twin (Country / City)
                  </label>
                  <input
                    id="in-twin-loc"
                    value={audioTwinLocation}
                    onChange={(e) => setAudioTwinLocation(e.target.value)}
                    placeholder="e.g. Reykjavik, Iceland"
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="in-twin-song" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
                    Audio Twin Gift Song (title and artist)
                  </label>
                  <input
                    id="in-twin-song"
                    value={audioTwinGiftSong}
                    onChange={(e) => setAudioTwinGiftSong(e.target.value)}
                    placeholder="e.g. Starlight - Muse"
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                  />
                </div>
              </div>
            </section>

            {submitting && wakingUp && (
              <div
                role="status"
                className="flex items-center gap-2.5 rounded-lg border border-[#1ED760]/50 bg-[#14171A] p-4 text-sm text-[#1ED760]"
              >
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                <span>{WAKEUP_NOTICE_TEXT}</span>
              </div>
            )}

            {submitError && (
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
              {submitting
                ? wakingUp
                  ? 'Waking up server...'
                  : 'Submitting...'
                : 'Submit My Wrapped 2026 Stats'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
