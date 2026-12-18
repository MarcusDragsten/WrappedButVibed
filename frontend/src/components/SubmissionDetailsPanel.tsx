import { FormEvent, useEffect, useState } from 'react';
import { CopyPlus, Pencil } from 'lucide-react';
import { api } from '../api/client';
import {
  SOUND_STATUS_CHOICES,
  type CopyDuplicateMode,
  type CopySubmissionsResponse,
  type Quiz,
  type Submission,
  type SubmissionUpdate,
} from '../types/models';
import { splitNewlines } from '../utils/listFormatting';

interface Props {
  quizId: string;
  submission: Submission;
  editing: boolean;
  otherQuizzes?: Quiz[];
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaved: (updated: Submission) => void;
  onCopiedToQuiz?: (targetTitle: string, res: CopySubmissionsResponse) => void;
}

interface SubmissionDraft {
  nickname: string;
  top_songs: string;
  top_song_play_count: string;
  intro_track: string;
  top_artists: string;
  top_genres: string;
  genres_count: string;
  songs_count: string;
  artists_count: string;
  minutes_listened: string;
  listening_age: string;
  top_album: string;
  top_podcast: string;
  sound_status: string;
  listening_place: string;
  year_as_book: string;
  listening_power: string;
  top_artist_rank_pct: string;
  top_artist_global_fan_rank: string;
  audio_twin_location: string;
  audio_twin_gift_song: string;
}

function toDraft(s: Submission): SubmissionDraft {
  return {
    nickname: s.nickname,
    top_songs: s.top_songs.join('\n'),
    top_song_play_count: s.top_song_play_count != null ? String(s.top_song_play_count) : '',
    intro_track: s.intro_track ?? '',
    top_artists: s.top_artists.join('\n'),
    top_genres: s.top_genres.join('\n'),
    genres_count: s.genres_count != null ? String(s.genres_count) : '',
    songs_count: s.songs_count != null ? String(s.songs_count) : '',
    artists_count: s.artists_count != null ? String(s.artists_count) : '',
    minutes_listened: s.minutes_listened != null ? String(s.minutes_listened) : '',
    listening_age: s.listening_age != null ? String(s.listening_age) : '',
    top_album: s.top_album ?? '',
    top_podcast: s.top_podcast ?? '',
    sound_status: s.sound_status ?? '',
    listening_place: s.listening_place ?? '',
    year_as_book: s.year_as_book ?? '',
    listening_power: s.listening_power != null ? String(s.listening_power) : '',
    top_artist_rank_pct: s.top_artist_rank_pct != null ? String(s.top_artist_rank_pct) : '',
    top_artist_global_fan_rank:
      s.top_artist_global_fan_rank != null ? String(s.top_artist_global_fan_rank) : '',
    audio_twin_location: s.audio_twin_location ?? '',
    audio_twin_gift_song: s.audio_twin_gift_song ?? '',
  };
}

function parseOptionalNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isNaN(num) ? null : num;
}

function DetailItem({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string | null | undefined;
  mono?: boolean;
}) {
  return (
    <div className="space-y-0.5">
      <dt className="text-xs font-medium text-[#8B9690]">{label}</dt>
      <dd className={`text-sm text-[#F5F7F5] ${mono ? 'tabular-nums-mono' : ''}`}>
        {value ? value : <span className="text-[#8B9690]">—</span>}
      </dd>
    </div>
  );
}

const OTHER_SOUND_STATUS = '__other__';

function isCustomSoundStatus(value: string | null | undefined): boolean {
  return Boolean(value) && !(SOUND_STATUS_CHOICES as readonly string[]).includes(value as string);
}

const inputCls =
  'w-full rounded-lg border border-[#3D474F] bg-[#14171A] px-3 py-2 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none';
const labelCls = 'block text-xs font-medium text-[#B3BDB8] mb-1';

export function SubmissionDetailsPanel({
  quizId,
  submission,
  editing,
  otherQuizzes = [],
  onStartEdit,
  onCancelEdit,
  onSaved,
  onCopiedToQuiz,
}: Props) {
  const [draft, setDraft] = useState<SubmissionDraft>(() => toDraft(submission));
  const [soundStatusOther, setSoundStatusOther] = useState<boolean>(() =>
    isCustomSoundStatus(submission.sound_status)
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const [copyOpen, setCopyOpen] = useState(false);
  const [destQuizId, setDestQuizId] = useState('');
  const [copyOnDuplicate, setCopyOnDuplicate] = useState<CopyDuplicateMode>('skip');
  const [copyBusy, setCopyBusy] = useState(false);
  const [copyError, setCopyError] = useState('');

  useEffect(() => {
    if (editing) {
      setDraft(toDraft(submission));
      setSoundStatusOther(isCustomSoundStatus(submission.sound_status));
      setSaveError('');
      setCopyOpen(false);
    }
  }, [editing, submission]);

  async function handleCopyToQuiz(e: FormEvent) {
    e.preventDefault();
    if (!destQuizId || copyBusy) return;
    setCopyBusy(true);
    setCopyError('');
    try {
      const res = await api.copySubmissions(destQuizId, {
        source_quiz_id: quizId,
        submission_ids: [submission.id],
        on_duplicate: copyOnDuplicate,
      });
      const targetTitle = otherQuizzes.find((q) => q.id === destQuizId)?.title ?? 'other quiz';
      setCopyOpen(false);
      onCopiedToQuiz?.(targetTitle, res);
    } catch (err) {
      setCopyError(err instanceof Error ? err.message : 'Could not copy submission.');
    } finally {
      setCopyBusy(false);
    }
  }

  const idPrefix = `sub-${submission.id}`;

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaveError('');

    const payload: SubmissionUpdate = {
      nickname: draft.nickname.trim(),
      top_songs: splitNewlines(draft.top_songs),
      top_song_play_count: parseOptionalNumber(draft.top_song_play_count),
      intro_track: draft.intro_track.trim() || null,
      top_artists: splitNewlines(draft.top_artists),
      top_genres: splitNewlines(draft.top_genres),
      genres_count: parseOptionalNumber(draft.genres_count),
      songs_count: parseOptionalNumber(draft.songs_count),
      artists_count: parseOptionalNumber(draft.artists_count),
      minutes_listened: parseOptionalNumber(draft.minutes_listened),
      listening_age: parseOptionalNumber(draft.listening_age),
      top_album: draft.top_album.trim() || null,
      top_podcast: draft.top_podcast.trim() || null,
      sound_status: draft.sound_status.trim() || null,
      listening_place: draft.listening_place.trim() || null,
      year_as_book: draft.year_as_book.trim() || null,
      listening_power: parseOptionalNumber(draft.listening_power),
      top_artist_rank_pct: parseOptionalNumber(draft.top_artist_rank_pct),
      top_artist_global_fan_rank: parseOptionalNumber(draft.top_artist_global_fan_rank),
      audio_twin_location: draft.audio_twin_location.trim() || null,
      audio_twin_gift_song: draft.audio_twin_gift_song.trim() || null,
    };

    try {
      const updated = await api.updateSubmission(quizId, submission.id, payload);
      onSaved(updated);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save submission.');
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <form
        onSubmit={handleSave}
        className="rounded-xl border border-[#1ED760]/60 bg-[#0B0D0E] p-5 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2A3137] pb-3">
          <h3 className="text-sm font-bold text-[#F5F7F5]">
            Edit Submission — {submission.nickname}
          </h3>
          <span className="text-xs text-[#8B9690]">All 21 Wrapped 2026 fields</span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor={`${idPrefix}-nick`} className={labelCls}>
              Nickname (required)
            </label>
            <input
              id={`${idPrefix}-nick`}
              required
              maxLength={40}
              value={draft.nickname}
              onChange={(e) => setDraft({ ...draft, nickname: e.target.value })}
              className={inputCls}
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor={`${idPrefix}-songs`} className={labelCls}>
              Top 5 Songs (one per line, #1 first — Title - Artist)
            </label>
            <textarea
              id={`${idPrefix}-songs`}
              rows={3}
              value={draft.top_songs}
              onChange={(e) => setDraft({ ...draft, top_songs: e.target.value })}
              placeholder={'Midnight City - M83\nEspresso - Sabrina Carpenter'}
              className={inputCls}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-plays`} className={labelCls}>
              #1 Song Play Count
            </label>
            <input
              id={`${idPrefix}-plays`}
              type="number"
              min={0}
              max={100000}
              value={draft.top_song_play_count}
              onChange={(e) => setDraft({ ...draft, top_song_play_count: e.target.value })}
              className={`tabular-nums-mono ${inputCls}`}
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor={`${idPrefix}-intro`} className={labelCls}>
              Intro Track (Title - Artist)
            </label>
            <input
              id={`${idPrefix}-intro`}
              maxLength={160}
              value={draft.intro_track}
              onChange={(e) => setDraft({ ...draft, intro_track: e.target.value })}
              placeholder="e.g. Midnight City - M83"
              className={inputCls}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-artists`} className={labelCls}>
              Top 5 Artists (one per line, #1 first)
            </label>
            <textarea
              id={`${idPrefix}-artists`}
              rows={3}
              value={draft.top_artists}
              onChange={(e) => setDraft({ ...draft, top_artists: e.target.value })}
              placeholder={'M83\nTyler, The Creator\nDaft Punk'}
              className={inputCls}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-genres`} className={labelCls}>
              Top 5 Genres (one per line)
            </label>
            <textarea
              id={`${idPrefix}-genres`}
              rows={3}
              value={draft.top_genres}
              onChange={(e) => setDraft({ ...draft, top_genres: e.target.value })}
              placeholder={'Synthpop\nIndie Rock\nHouse'}
              className={inputCls}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-genres-count`} className={labelCls}>
              Genres Listened To
            </label>
            <input
              id={`${idPrefix}-genres-count`}
              type="number"
              min={0}
              max={10000}
              value={draft.genres_count}
              onChange={(e) => setDraft({ ...draft, genres_count: e.target.value })}
              className={`tabular-nums-mono ${inputCls}`}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-songs-count`} className={labelCls}>
              Songs Listened To
            </label>
            <input
              id={`${idPrefix}-songs-count`}
              type="number"
              min={0}
              max={500000}
              value={draft.songs_count}
              onChange={(e) => setDraft({ ...draft, songs_count: e.target.value })}
              className={`tabular-nums-mono ${inputCls}`}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-artists-count`} className={labelCls}>
              Artists Listened To
            </label>
            <input
              id={`${idPrefix}-artists-count`}
              type="number"
              min={0}
              max={500000}
              value={draft.artists_count}
              onChange={(e) => setDraft({ ...draft, artists_count: e.target.value })}
              className={`tabular-nums-mono ${inputCls}`}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-minutes`} className={labelCls}>
              Minutes Listened
            </label>
            <input
              id={`${idPrefix}-minutes`}
              type="number"
              min={0}
              max={527040}
              value={draft.minutes_listened}
              onChange={(e) => setDraft({ ...draft, minutes_listened: e.target.value })}
              className={`tabular-nums-mono ${inputCls}`}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-age`} className={labelCls}>
              Listening Age
            </label>
            <input
              id={`${idPrefix}-age`}
              type="number"
              min={5}
              max={120}
              value={draft.listening_age}
              onChange={(e) => setDraft({ ...draft, listening_age: e.target.value })}
              className={`tabular-nums-mono ${inputCls}`}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-album`} className={labelCls}>
              Top Album (Album - Artist)
            </label>
            <input
              id={`${idPrefix}-album`}
              maxLength={160}
              value={draft.top_album}
              onChange={(e) => setDraft({ ...draft, top_album: e.target.value })}
              placeholder="e.g. Hurry Up, We're Dreaming - M83"
              className={inputCls}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-podcast`} className={labelCls}>
              Top Podcast
            </label>
            <input
              id={`${idPrefix}-podcast`}
              maxLength={160}
              value={draft.top_podcast}
              onChange={(e) => setDraft({ ...draft, top_podcast: e.target.value })}
              className={inputCls}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-status`} className={labelCls}>
              Sound Status
            </label>
            <select
              id={`${idPrefix}-status`}
              value={soundStatusOther ? OTHER_SOUND_STATUS : draft.sound_status}
              onChange={(e) => {
                const val = e.target.value;
                if (val === OTHER_SOUND_STATUS) {
                  setSoundStatusOther(true);
                  setDraft({ ...draft, sound_status: '' });
                } else {
                  setSoundStatusOther(false);
                  setDraft({ ...draft, sound_status: val });
                }
              }}
              className={inputCls}
            >
              <option value="">— None —</option>
              {SOUND_STATUS_CHOICES.map((choice) => (
                <option key={choice} value={choice}>
                  {choice}
                </option>
              ))}
              <option value={OTHER_SOUND_STATUS}>Other (type custom)</option>
            </select>
            {soundStatusOther && (
              <input
                id={`${idPrefix}-status-custom`}
                aria-label="Custom Sound Status"
                maxLength={80}
                value={draft.sound_status}
                onChange={(e) => setDraft({ ...draft, sound_status: e.target.value })}
                placeholder="Type custom Sound Status (e.g. Åpent forhold)"
                className={`mt-2 ${inputCls}`}
              />
            )}
          </div>

          <div>
            <label htmlFor={`${idPrefix}-place`} className={labelCls}>
              Listening Place
            </label>
            <input
              id={`${idPrefix}-place`}
              maxLength={120}
              value={draft.listening_place}
              onChange={(e) => setDraft({ ...draft, listening_place: e.target.value })}
              className={inputCls}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-book`} className={labelCls}>
              Your Year as a Book
            </label>
            <input
              id={`${idPrefix}-book`}
              maxLength={160}
              value={draft.year_as_book}
              onChange={(e) => setDraft({ ...draft, year_as_book: e.target.value })}
              className={inputCls}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-power`} className={labelCls}>
              Listening Power (1–1,000)
            </label>
            <input
              id={`${idPrefix}-power`}
              type="number"
              min={1}
              max={1000}
              value={draft.listening_power}
              onChange={(e) => setDraft({ ...draft, listening_power: e.target.value })}
              className={`tabular-nums-mono ${inputCls}`}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-rank`} className={labelCls}>
              Top Artist Global Listener %
            </label>
            <input
              id={`${idPrefix}-rank`}
              type="number"
              step="any"
              min={0.001}
              max={100}
              value={draft.top_artist_rank_pct}
              onChange={(e) => setDraft({ ...draft, top_artist_rank_pct: e.target.value })}
              placeholder="e.g. 0.5"
              className={`tabular-nums-mono ${inputCls}`}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-fan-rank`} className={labelCls}>
              Top Artist Global Fan #
            </label>
            <input
              id={`${idPrefix}-fan-rank`}
              type="number"
              min={1}
              max={500000000}
              value={draft.top_artist_global_fan_rank}
              onChange={(e) =>
                setDraft({ ...draft, top_artist_global_fan_rank: e.target.value })
              }
              placeholder="e.g. 2628758"
              className={`tabular-nums-mono ${inputCls}`}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-twin-loc`} className={labelCls}>
              Audio Twin Location
            </label>
            <input
              id={`${idPrefix}-twin-loc`}
              maxLength={120}
              value={draft.audio_twin_location}
              onChange={(e) => setDraft({ ...draft, audio_twin_location: e.target.value })}
              className={inputCls}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-twin-song`} className={labelCls}>
              Audio Twin Gift Song (Title - Artist)
            </label>
            <input
              id={`${idPrefix}-twin-song`}
              maxLength={160}
              value={draft.audio_twin_gift_song}
              onChange={(e) => setDraft({ ...draft, audio_twin_gift_song: e.target.value })}
              placeholder="e.g. Starlight - Muse"
              className={inputCls}
            />
          </div>
        </div>

        {saveError && (
          <div
            role="alert"
            className="rounded-lg border border-[#E84545] bg-[#14171A] px-3.5 py-2.5 text-xs text-[#E84545]"
          >
            {saveError}
          </div>
        )}

        <div className="flex items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-[#1ED760] px-4 py-2 text-sm font-bold text-[#071A0D] hover:bg-[#19C255] disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onCancelEdit}
            className="rounded-lg border border-[#3D474F] px-4 py-2 text-sm font-semibold text-[#B3BDB8] hover:border-[#F5F7F5] hover:text-[#F5F7F5] disabled:opacity-50"
          >
            Cancel
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="rounded-xl border border-[#2A3137] bg-[#0B0D0E] p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2A3137] pb-3">
        <div>
          <h3 className="text-sm font-bold text-[#F5F7F5]">
            {submission.nickname} — Wrapped 2026 Details
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {otherQuizzes.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setCopyError('');
                setCopyOnDuplicate('skip');
                setDestQuizId((prev) =>
                  otherQuizzes.some((q) => q.id === prev) ? prev : otherQuizzes[0].id
                );
                setCopyOpen((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#3D474F] bg-[#1D2226] px-3 py-1.5 text-xs font-semibold text-[#F5F7F5] hover:border-[#1ED760]"
            >
              <CopyPlus className="h-3.5 w-3.5 text-[#1ED760]" aria-hidden="true" />
              Copy to Another Quiz
            </button>
          )}
          <button
            type="button"
            onClick={onStartEdit}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#3D474F] bg-[#1D2226] px-3 py-1.5 text-xs font-semibold text-[#F5F7F5] hover:border-[#1ED760]"
          >
            <Pencil className="h-3.5 w-3.5 text-[#1ED760]" aria-hidden="true" />
            Edit
          </button>
        </div>
      </div>

      {copyOpen && otherQuizzes.length > 0 && (
        <form
          onSubmit={handleCopyToQuiz}
          className="rounded-xl border border-[#1ED760]/40 bg-[#14171A] p-3.5 space-y-3"
        >
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[200px] flex-1">
              <label htmlFor={`${idPrefix}-copy-dest`} className={labelCls}>
                Copy {submission.nickname} into quiz
              </label>
              <select
                id={`${idPrefix}-copy-dest`}
                value={destQuizId}
                disabled={copyBusy}
                onChange={(e) => setDestQuizId(e.target.value)}
                className={inputCls}
              >
                {otherQuizzes.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-[180px]">
              <label htmlFor={`${idPrefix}-copy-dup`} className={labelCls}>
                If nickname already exists
              </label>
              <select
                id={`${idPrefix}-copy-dup`}
                value={copyOnDuplicate}
                disabled={copyBusy}
                onChange={(e) => setCopyOnDuplicate(e.target.value as CopyDuplicateMode)}
                className={inputCls}
              >
                <option value="skip">Skip</option>
                <option value="replace">Replace existing</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={copyBusy || !destQuizId}
                className="rounded-lg bg-[#1ED760] px-3.5 py-2 text-xs font-bold text-[#071A0D] hover:bg-[#19C255] disabled:opacity-40"
              >
                {copyBusy ? 'Copying...' : 'Copy'}
              </button>
              <button
                type="button"
                disabled={copyBusy}
                onClick={() => setCopyOpen(false)}
                className="rounded-lg border border-[#3D474F] px-3 py-2 text-xs font-semibold text-[#B3BDB8] hover:text-[#F5F7F5] disabled:opacity-40"
              >
                Cancel
              </button>
            </div>
          </div>
          {copyError && (
            <div
              role="alert"
              className="rounded-lg border border-[#E84545] bg-[#0B0D0E] px-3 py-2 text-xs text-[#E84545]"
            >
              {copyError}
            </div>
          )}
        </form>
      )}

      <div className="space-y-4">
        <div>
          <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[#1ED760]">
            Top Tracks, Artists &amp; Listening Time
          </h4>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-0.5 sm:col-span-2 lg:col-span-1">
              <dt className="text-xs font-medium text-[#8B9690]">Top 5 Songs</dt>
              <dd className="text-sm text-[#F5F7F5]">
                {submission.top_songs.length > 0 ? (
                  <ol className="list-decimal list-inside space-y-0.5">
                    {submission.top_songs.map((song, i) => (
                      <li key={i} className="text-[#F5F7F5]">
                        {song}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <span className="text-[#8B9690]">—</span>
                )}
              </dd>
            </div>
            <DetailItem
              label="#1 Song Play Count"
              value={
                submission.top_song_play_count != null
                  ? submission.top_song_play_count.toLocaleString()
                  : null
              }
              mono
            />
            <DetailItem label="Intro Track" value={submission.intro_track} />
            <div className="space-y-0.5">
              <dt className="text-xs font-medium text-[#8B9690]">Top 5 Artists</dt>
              <dd className="text-sm text-[#F5F7F5]">
                {submission.top_artists.length > 0 ? (
                  <ol className="list-decimal list-inside space-y-0.5">
                    {submission.top_artists.map((artist, i) => (
                      <li key={i} className="text-[#F5F7F5]">
                        {artist}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <span className="text-[#8B9690]">—</span>
                )}
              </dd>
            </div>
            <div className="space-y-0.5">
              <dt className="text-xs font-medium text-[#8B9690]">Top 5 Genres</dt>
              <dd className="text-sm text-[#F5F7F5]">
                {submission.top_genres.length > 0 ? (
                  <ol className="list-decimal list-inside space-y-0.5">
                    {submission.top_genres.map((genre, i) => (
                      <li key={i} className="text-[#F5F7F5]">
                        {genre}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <span className="text-[#8B9690]">—</span>
                )}
              </dd>
            </div>
            <DetailItem
              label="Genres Listened To"
              value={
                submission.genres_count != null ? submission.genres_count.toLocaleString() : null
              }
              mono
            />
            <DetailItem
              label="Songs Listened To"
              value={
                submission.songs_count != null ? submission.songs_count.toLocaleString() : null
              }
              mono
            />
            <DetailItem
              label="Artists Listened To"
              value={
                submission.artists_count != null ? submission.artists_count.toLocaleString() : null
              }
              mono
            />
            <DetailItem
              label="Minutes Listened"
              value={
                submission.minutes_listened != null
                  ? submission.minutes_listened.toLocaleString()
                  : null
              }
              mono
            />
            <DetailItem
              label="Listening Age"
              value={submission.listening_age != null ? String(submission.listening_age) : null}
              mono
            />
            <DetailItem label="Top Album" value={submission.top_album} />
            <DetailItem label="Top Podcast" value={submission.top_podcast} />
          </dl>
        </div>

        <div className="border-t border-[#2A3137] pt-4">
          <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[#1ED760]">
            Vibe &amp; Trading Cards
          </h4>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <DetailItem label="Sound Status" value={submission.sound_status} />
            <DetailItem label="Listening Place" value={submission.listening_place} />
            <DetailItem label="Your Year as a Book" value={submission.year_as_book} />
            <DetailItem
              label="Listening Power"
              value={
                submission.listening_power != null
                  ? `${submission.listening_power.toLocaleString()} / 1,000`
                  : null
              }
              mono
            />
            <DetailItem
              label="Top Artist Global Listener %"
              value={
                submission.top_artist_rank_pct != null
                  ? `Top ${submission.top_artist_rank_pct}%`
                  : null
              }
              mono
            />
            <DetailItem
              label="Top Artist Global Fan #"
              value={
                submission.top_artist_global_fan_rank != null
                  ? `#${submission.top_artist_global_fan_rank.toLocaleString()}`
                  : null
              }
              mono
            />
            <DetailItem label="Audio Twin Location" value={submission.audio_twin_location} />
            <DetailItem label="Audio Twin Gift Song" value={submission.audio_twin_gift_song} />
          </dl>
        </div>
      </div>
    </div>
  );
}
