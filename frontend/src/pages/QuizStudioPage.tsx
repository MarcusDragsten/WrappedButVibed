import {
  ChangeEvent,
  FormEvent,
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  Copy,
  CopyPlus,
  Crown,
  Disc3,
  ExternalLink,
  Info,
  ListMusic,
  Music,
  Play,
  Plus,
  SearchCheck,
  Shield,
  ShieldOff,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { CopySubmissionsModal } from '../components/CopySubmissionsModal';
import { QrCodeBox } from '../components/QrCodeBox';
import { QuizStudioTour } from '../components/QuizStudioTour';
import { SpotifyTrackPicker } from '../components/SpotifyTrackPicker';
import { SubmissionAuditPanel } from '../components/SubmissionAuditPanel';
import { usePreviewAudioPlayer } from '../hooks/usePreviewAudioPlayer';
import { useSpotifyPlayer } from '../hooks/useSpotifyPlayer';
import { formatCopySubmissionsNotice } from '../utils/copySubmissions';
import {
  createInitialTourState,
  createQuizStudioTourDemo,
  exitTour,
  getCurrentTourStep,
  goToTourStep,
  markQuizStudioTourSeen,
  nextTourStep,
  prevTourStep,
  shouldAutoStartQuizStudioTour,
  startTour,
  type TourState,
} from '../utils/quizStudioTour';
import {
  clampCueSeconds,
  CUE_OFFSET_PRESETS_SEC,
  safePreviewAudioUrl,
  spotifyOpenLink,
} from '../utils/spotifyPlayback';
import {
  mergeSpotifyAuditBatch,
  runBatchedSubmissionAudit,
  type SpotifyAuditProgress,
} from '../utils/submissionAudit';
import {
  createInitialSubmissionInspectState,
  getSubmissionsHelperText,
  openSubmissionForEdit,
  removeSubmissionFromInspectState,
  setSubmissionSpoilerShield,
  toggleSubmissionRowExpanded,
} from '../utils/submissionSpoilerShield';
import { SubmissionDetailsPanel } from '../components/SubmissionDetailsPanel';
import {
  CATEGORY_LABELS,
  QUESTION_MIX_DESCRIPTIONS,
  QUESTION_MIX_OPTIONS,
  type AuthState,
  type CopySubmissionsResponse,
  type FuzzyCluster,
  type ImportPreview,
  type Question,
  type QuestionKind,
  type QuestionMix,
  type Quiz,
  type RoundCategory,
  type ScoringConfig,
  type SpotifyCheckItem,
  type SpotifyPlaylist,
  type Submission,
  type SubmissionAuditReport,
  type TrackRef,
} from '../types/models';

const IMPORT_FIELDS: { key: string; label: string }[] = [
  { key: 'nickname', label: 'Nickname (required)' },
  { key: 'intro_track', label: 'Intro Track (Title - Artist)' },
  { key: 'minutes_listened', label: 'Minutes Listened' },
  { key: 'listening_age', label: 'Listening Age' },
  { key: 'genres_count', label: 'Number of Genres Listened To' },
  { key: 'top_genres', label: 'Top 5 Genres' },
  { key: 'sound_status', label: 'Sound Status' },
  { key: 'songs_count', label: 'Number of Songs Listened To' },
  { key: 'top_songs', label: 'Top 5 Songs (Title - Artist)' },
  { key: 'top_song_play_count', label: '#1 Song Play Count' },
  { key: 'top_album', label: 'Top Album (Album - Artist)' },
  { key: 'listening_place', label: 'Listening Place' },
  { key: 'artists_count', label: 'Number of Artists Listened To' },
  { key: 'top_artists', label: 'Top 5 Artists' },
  { key: 'top_artist_rank_pct', label: 'Top Artist Listener %' },
  { key: 'top_artist_global_fan_rank', label: 'Top Artist Global Fan #' },
  { key: 'listening_power', label: 'Listening Power (1-1000)' },
  { key: 'audio_twin_location', label: 'Audio Twin Location' },
  { key: 'audio_twin_gift_song', label: 'Audio Twin Gift Song (Title - Artist)' },
  { key: 'top_podcast', label: 'Top Podcast' },
  { key: 'year_as_book', label: 'Your Year as a Book (audiobooks only)' },
];

function isTopAlbumQuestion(q: Pick<Question, 'prompt' | 'subtitle'>): boolean {
  return (
    Boolean(q.subtitle?.startsWith('Top Album')) ||
    Boolean(q.subtitle?.startsWith('Album & track masked')) ||
    q.prompt.startsWith('Whose #1 Album of 2026 was "') ||
    q.prompt.includes('#1 Album of 2026')
  );
}

function isSongPlaybackQuestion(
  q: Pick<Question, 'category' | 'spoiler_shield' | 'prompt' | 'subtitle'>
): boolean {
  if (q.spoiler_shield) return true;
  if (q.category === 'mystery_profile') return true;
  if (isTopAlbumQuestion(q)) return true;
  if (q.category === 'top_song_mystery' && q.subtitle !== 'Pick the right #1 track') {
    return true;
  }
  return q.category === 'top_artist' && q.subtitle !== 'Name the #1 Artist';
}

function extractExpectedSong(q: Pick<Question, 'subtitle' | 'reveal_detail'>): string | null {
  const sub = q.subtitle?.trim() ?? '';
  const subMatch = sub.match(/^(?:Mystery #1 Track|First song of 2026|Top 5 Track):\s*"(.+)"$/);
  if (subMatch?.[1]) return subMatch[1].trim();

  const detail = q.reveal_detail?.trim() ?? '';
  const detailMatch =
    detail.match(
      /^(?:#1 Song|Intro Track|.+?'s Top 5 Song|.+?'s Top Album|.+?'s Top 5 Artist):\s*(.+?)(?:\s*\([\d,]+\s+streams in 2026\))?$/
    ) ??
    detail.match(/^#1 Artist:\s*(.+?)(?:\s*·.*)?$/) ??
    detail.match(/^.+?\s+streamed\s+(.+?)\s+[\d,]+\s+times in 2026\.$/) ??
    detail.match(/^Shared (?:track|artist|#1 Album) "(.+?)":/) ??
    detail.match(/^.+?\s+had\s+(.+?)\s+at #\d+\s+vs\s+/) ??
    detail.match(/Gift song:\s*"(.+)"$/) ??
    detail.match(/Audio Twin gift:\s*(.+)$/);
  return detailMatch?.[1]?.trim() || null;
}

function maskSpoilerSubtitle(subtitle: string | null | undefined, spoilerShield: boolean): string | null | undefined {
  if (!spoilerShield || !subtitle) return subtitle;
  if (subtitle.startsWith('Mystery #1 Track:')) {
    return 'Listen closely — track details are masked until reveal.';
  }
  if (subtitle.startsWith('First song of 2026:') || subtitle.startsWith('Top 5 Track:')) {
    return 'Track masked until reveal.';
  }
  return subtitle;
}

function MaskedStatPill({ widthClass }: { widthClass: string }) {
  return (
    <span className="inline-flex items-center">
      <span
        aria-hidden="true"
        className={`inline-block h-3.5 ${widthClass} select-none rounded-full border border-[#F5B82E]/20 bg-[#1D2226]`}
      />
      <span className="sr-only">Hidden by Spoiler Shield</span>
    </span>
  );
}

type PendingDestructiveAction =
  | { kind: 'purge' }
  | { kind: 'delete_submission'; submission: Submission }
  | { kind: 'delete_question'; question: Question };

export function QuizStudioPage() {
  const { quizId = '' } = useParams();
  const navigate = useNavigate();

  const [auth, setAuth] = useState<AuthState | null>(null);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [otherQuizzes, setOtherQuizzes] = useState<Quiz[]>([]);
  const [realSubmissions, setSubmissions] = useState<Submission[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [playlists, setPlaylists] = useState<SpotifyPlaylist[]>([]);
  const [tab, setTab] = useState<'data' | 'questions' | 'scoring'>('data');
  const [copyModalOpen, setCopyModalOpen] = useState(false);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  // Import state
  const [importFile, setImportFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [importErrors, setImportErrors] = useState<{ row: number; nickname: string; error: string }[]>([]);

  // Generator options
  const [maxGen, setMaxGen] = useState(15);
  const maxGenEdited = useRef(false);
  const [genPlaylistId, setGenPlaylistId] = useState('');
  const [playlistOverrideOpen, setPlaylistOverrideOpen] = useState(false);
  const [questionMix, setQuestionMix] = useState<QuestionMix>('all_music');
  const [mixInfoPinned, setMixInfoPinned] = useState(false);
  const [mixInfoHovered, setMixInfoHovered] = useState(false);
  const [mixInfoFocused, setMixInfoFocused] = useState(false);
  const mixInfoRef = useRef<HTMLDivElement | null>(null);
  const mixInfoOpen = mixInfoPinned || mixInfoHovered || mixInfoFocused;

  const closeMixInfo = useCallback(() => {
    setMixInfoPinned(false);
    setMixInfoHovered(false);
    setMixInfoFocused(false);
  }, []);

  useEffect(() => {
    if (!mixInfoOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMixInfo();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (mixInfoRef.current && !mixInfoRef.current.contains(e.target as Node)) {
        closeMixInfo();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [mixInfoOpen, closeMixInfo]);

  // Submission inspect/edit & spoiler shield state
  const [submissionInspect, setSubmissionInspect] = useState(createInitialSubmissionInspectState);
  const { expandedSubIds, editingSubId } = submissionInspect;

  // Data check & Spotify verify state
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [auditReport, setAuditReport] = useState<SubmissionAuditReport | null>(null);
  const [auditRunId, setAuditRunId] = useState(0);
  const [auditBusyKey, setAuditBusyKey] = useState<string | null>(null);
  const [auditSpotifyProgress, setAuditSpotifyProgress] = useState<SpotifyAuditProgress | null>(
    null
  );
  const [auditSpotifyError, setAuditSpotifyError] = useState<string | null>(null);
  const activeAuditRunRef = useRef(0);

  // Question editor + track picker + preview player
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Omit<Question, 'id' | 'quiz_id'> | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const spotify = useSpotifyPlayer();
  const {
    activate: spotifyActivate,
    playTrack: spotifyPlayTrack,
    pause: spotifyPause,
    unlockAudio: spotifyUnlockAudio,
  } = spotify;
  const previewPlayer = usePreviewAudioPlayer();
  const {
    unlockAudio: previewUnlockAudio,
    playUrl: previewPlayUrl,
    stop: previewStop,
  } = previewPlayer;
  const [previewMeta, setPreviewMeta] = useState<{ uri: string; startMs: number } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const previewReqIdRef = useRef(0);

  // Scoring form state
  const [scoring, setScoring] = useState<ScoringConfig | null>(null);
  const [titleInput, setTitleInput] = useState('');

  // Destructive action confirmation state
  const [pendingAction, setPendingAction] = useState<PendingDestructiveAction | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Interactive first-timer tour state (100% client-side demo overlay)
  const [tourState, setTourState] = useState<TourState>(createInitialTourState);
  const tourAutoCheckedRef = useRef(false);
  const tourActive = tourState.active;
  const activeTourStep = getCurrentTourStep(tourState);
  const tourDemo = useMemo(
    () => createQuizStudioTourDemo(quiz?.id ?? (quizId || 'demo-quiz')),
    [quiz?.id, quizId]
  );
  const submissions = tourActive ? tourDemo.submissions : realSubmissions;
  const submissionsShielded = tourActive ? false : submissionInspect.shielded;

  const loadAll = useCallback(async () => {
    const [me, qz, allQuizzes, subs, qs] = await Promise.all([
      api.getAuthMe(),
      api.getQuiz(quizId),
      api.listQuizzes(),
      api.listSubmissions(quizId),
      api.listQuestions(quizId),
    ]);
    setAuth(me);
    setQuiz(qz);
    setOtherQuizzes(allQuizzes.filter((q) => q.id !== quizId));
    setTitleInput(qz.title);
    setScoring(qz.scoring);
    setSubmissions(subs);
    setQuestions(qs);
    if (me.host?.spotify_connected) {
      api.listPlaylists().then(setPlaylists).catch(() => {});
    }
  }, [quizId]);

  useEffect(() => {
    loadAll().catch((err: Error) => setError(err.message));
  }, [loadAll]);

  useEffect(() => {
    if (!maxGenEdited.current && realSubmissions.length > 0) {
      setMaxGen(Math.min(60, Math.max(15, realSubmissions.length)));
    }
  }, [realSubmissions.length]);

  const stopTrackPreview = useCallback(() => {
    previewReqIdRef.current += 1;
    setPreviewMeta(null);
    setPreviewBusy(false);
    setPreviewError('');
    previewStop();
    void spotifyPause();
  }, [spotifyPause, previewStop]);

  const handlePlayTrackPreview = useCallback(async () => {
    if (!draft?.track) return;
    const { uri, start_ms, name, artist } = draft.track;
    const reqId = ++previewReqIdRef.current;
    setPreviewError('');
    setPreviewBusy(true);

    if (auth?.host?.spotify_connected) {
      spotifyUnlockAudio();
      try {
        const deviceId = await spotifyActivate();
        if (previewReqIdRef.current !== reqId) {
          if (deviceId) void spotifyPause();
          return;
        }
        if (!deviceId) {
          setPreviewMeta(null);
          return;
        }
        const started = await spotifyPlayTrack(uri, start_ms, deviceId);
        if (previewReqIdRef.current !== reqId) {
          if (started) void spotifyPause();
          return;
        }
        setPreviewMeta(started ? { uri, startMs: start_ms } : null);
      } finally {
        if (previewReqIdRef.current === reqId) {
          setPreviewBusy(false);
        }
      }
      return;
    }

    previewUnlockAudio();
    try {
      const res = await api.getAudioPreview(name, artist);
      if (previewReqIdRef.current !== reqId) return;
      const safeUrl = safePreviewAudioUrl(res.preview_url);
      if (!safeUrl) {
        setPreviewMeta(null);
        setPreviewError('No 30s preview clip found for this track — use Open in Spotify.');
        return;
      }
      const started = await previewPlayUrl(safeUrl);
      if (previewReqIdRef.current !== reqId) {
        if (started) previewStop();
        return;
      }
      setPreviewMeta(started ? { uri, startMs: 0 } : null);
    } catch {
      if (previewReqIdRef.current === reqId) {
        setPreviewMeta(null);
        setPreviewError('Could not load 30s preview — use Open in Spotify.');
      }
    } finally {
      if (previewReqIdRef.current === reqId) {
        setPreviewBusy(false);
      }
    }
  }, [
    draft?.track,
    auth?.host?.spotify_connected,
    spotifyUnlockAudio,
    spotifyActivate,
    spotifyPlayTrack,
    spotifyPause,
    previewUnlockAudio,
    previewPlayUrl,
    previewStop,
  ]);

  const closeQuestionEditor = useCallback(() => {
    stopTrackPreview();
    setEditingId(null);
    setDraft(null);
    setPickerOpen(false);
  }, [stopTrackPreview]);

  useEffect(() => {
    if (!draft) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy && !pickerOpen) {
        e.preventDefault();
        closeQuestionEditor();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [draft, busy, pickerOpen, closeQuestionEditor]);

  useEffect(() => {
    if (!quiz || !scoring || tourAutoCheckedRef.current) return;
    tourAutoCheckedRef.current = true;
    if (shouldAutoStartQuizStudioTour()) {
      setTourState(startTour(tab));
    }
  }, [quiz, scoring, tab]);

  useEffect(() => {
    if (activeTourStep && tab !== activeTourStep.tab) {
      setTab(activeTourStep.tab);
    }
  }, [activeTourStep, tab]);

  const handleStartTour = useCallback(() => {
    closeMixInfo();
    setCopyModalOpen(false);
    setPendingAction(null);
    closeQuestionEditor();
    activeAuditRunRef.current += 1;
    setAuditOpen(false);
    setAuditing(false);
    setAuditSpotifyProgress(null);
    setTourState(startTour(tab));
  }, [closeMixInfo, closeQuestionEditor, tab]);

  const handleExitTour = useCallback(() => {
    const { state, restoreTab } = exitTour(tourState);
    setTourState(state);
    markQuizStudioTourSeen();
    setTab(restoreTab);
  }, [tourState]);

  const handleNextTourStep = useCallback(() => {
    const { state, completed } = nextTourStep(tourState);
    setTourState(state);
    if (completed) {
      markQuizStudioTourSeen();
      setTab(state.returnTab);
    }
  }, [tourState]);

  const handlePrevTourStep = useCallback(() => {
    setTourState((prev) => prevTourStep(prev));
  }, []);

  const handleJumpTourStep = useCallback((index: number) => {
    setTourState((prev) => goToTourStep(prev, index));
  }, []);

  const displayIntakeToken = tourActive
    ? tourDemo.quiz.intake_token
    : (quiz?.intake_token ?? '');
  const intakeUrl = quiz ? `${window.location.origin}/submit/${displayIntakeToken}` : '';

  async function copyIntakeLink() {
    if (!intakeUrl || tourActive) return;
    await navigator.clipboard.writeText(intakeUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function toggleIntakeOpen() {
    if (!quiz || tourActive) return;
    const updated = await api.updateQuiz(quiz.id, { submissions_open: !quiz.submissions_open });
    setQuiz(updated);
  }

  useEffect(() => {
    return () => {
      activeAuditRunRef.current += 1;
    };
  }, []);

  async function handleConfirmDestructiveAction() {
    if (!quiz || !pendingAction || tourActive) return;
    setError('');
    setConfirmBusy(true);
    try {
      if (pendingAction.kind === 'purge') {
        const res = await api.purgeSubmissions(quiz.id);
        activeAuditRunRef.current += 1;
        setSubmissions([]);
        setSubmissionInspect((prev) => ({ ...prev, expandedSubIds: {}, editingSubId: null }));
        setAuditReport(null);
        setAuditOpen(false);
        setAuditing(false);
        setAuditSpotifyProgress(null);
        setAuditSpotifyError(null);
        setNotice(`Purged ${res.deleted} contestant submission(s) from the database.`);
      } else if (pendingAction.kind === 'delete_submission') {
        const { submission } = pendingAction;
        await api.deleteSubmission(quiz.id, submission.id);
        setSubmissions((prev) => prev.filter((item) => item.id !== submission.id));
        setSubmissionInspect((prev) => removeSubmissionFromInspectState(prev, submission.id));
      } else if (pendingAction.kind === 'delete_question') {
        const { question } = pendingAction;
        await api.deleteQuestion(quiz.id, question.id);
        setQuestions((prev) => prev.filter((item) => item.id !== question.id));
        if (editingId === question.id) {
          setEditingId(null);
          setDraft(null);
        }
      }
      setPendingAction(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
      setPendingAction(null);
    } finally {
      setConfirmBusy(false);
    }
  }

  function handleCloseAudit() {
    activeAuditRunRef.current += 1;
    setAuditOpen(false);
    setAuditing(false);
    setAuditSpotifyProgress(null);
  }

  function handleSubmissionsCopied(res: CopySubmissionsResponse) {
    setSubmissions(res.submissions);
    if (res.copied_count > 0 || res.updated_count > 0) {
      activeAuditRunRef.current += 1;
      setAuditReport(null);
      setAuditOpen(false);
      setAuditing(false);
      setAuditSpotifyProgress(null);
      setAuditSpotifyError(null);
    }
    setError('');
    setNotice(formatCopySubmissionsNotice(res));
  }

  async function handleRunAudit() {
    if (!quiz || tourActive) return;
    const myRun = activeAuditRunRef.current + 1;
    activeAuditRunRef.current = myRun;
    const isCancelled = () => activeAuditRunRef.current !== myRun;

    setAuditOpen(true);
    setAuditing(true);
    setAuditSpotifyProgress(null);
    setAuditSpotifyError(null);
    setError('');
    try {
      await runBatchedSubmissionAudit({
        runAudit: (req) => api.auditSubmissions(quiz.id, req),
        submissionIds: submissions.map((s) => s.id),
        isCancelled,
        onLocalReport: (localReport) => {
          setAuditReport(localReport);
          setAuditRunId((n) => n + 1);
        },
        onSpotifyBatch: (batchReport) => {
          setAuditReport((prev) =>
            prev ? mergeSpotifyAuditBatch(prev, batchReport) : batchReport
          );
        },
        onProgress: (progress) => setAuditSpotifyProgress(progress),
        onSpotifyError: (msg) => setAuditSpotifyError(msg),
      });
    } catch (err) {
      if (!isCancelled()) {
        setError(err instanceof Error ? err.message : 'Data check failed.');
      }
    } finally {
      if (!isCancelled()) {
        setAuditing(false);
      }
    }
  }

  async function handleUnifyCluster(cluster: FuzzyCluster, toValue: string) {
    if (!quiz) return;
    const key = `${cluster.field}:${cluster.variants.map((v) => v.value).join('|')}`;
    setAuditBusyKey(key);
    setError('');
    try {
      const res = await api.unifySubmissions(quiz.id, {
        field: cluster.field,
        from_values: cluster.variants.map((v) => v.value),
        to_value: toValue,
      });
      setSubmissions(res.submissions);
      setAuditReport((prev) =>
        prev
          ? {
              ...prev,
              fuzzy_clusters: prev.fuzzy_clusters.filter(
                (c) =>
                  `${c.field}:${c.variants.map((v) => v.value).join('|')}` !== key
              ),
            }
          : prev
      );
      setNotice(
        `Unified ${res.updated_count} submission${res.updated_count === 1 ? '' : 's'} to "${toValue}".`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unify values.');
    } finally {
      setAuditBusyKey(null);
    }
  }

  async function handleApplySpotifySpelling(item: SpotifyCheckItem) {
    if (!quiz || !item.suggested_value) return;
    const key = `${item.submission_id}:${item.field}:${item.item_index ?? 'scalar'}`;
    setAuditBusyKey(key);
    setError('');
    try {
      const res = await api.unifySubmissions(quiz.id, {
        field: item.field,
        from_values: [item.raw_value],
        to_value: item.suggested_value,
        submission_ids: [item.submission_id],
      });
      setSubmissions(res.submissions);
      setAuditReport((prev) => {
        if (!prev) return prev;
        const nextChecks = prev.spotify_checks.map((c) =>
          `${c.submission_id}:${c.field}:${c.item_index ?? 'scalar'}` === key
            ? {
                ...c,
                raw_value: item.suggested_value as string,
                status: 'matched' as const,
                suggested_value: null,
              }
            : c
        );
        return {
          ...prev,
          spotify_checks: nextChecks,
          matched_count: nextChecks.filter((c) => c.status === 'matched').length,
          spelling_diff_count: nextChecks.filter((c) => c.status === 'spelling_diff').length,
          unmatched_count: nextChecks.filter((c) => c.status === 'unmatched').length,
        };
      });
      setNotice(`Updated ${item.nickname}'s entry to "${item.suggested_value}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not apply Spotify spelling.');
    } finally {
      setAuditBusyKey(null);
    }
  }

  function handleEditSubmissionFromAudit(submissionId: string) {
    setError('');
    setNotice('');
    setSubmissionInspect((prev) => openSubmissionForEdit(prev, submissionId));
    requestAnimationFrame(() => {
      document
        .getElementById(`sub-row-${submissionId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  function toggleSubmissionExpanded(subId: string) {
    setSubmissionInspect((prev) => toggleSubmissionRowExpanded(prev, subId));
  }

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !quiz) return;
    setError('');
    setNotice('');
    setImportErrors([]);
    setImportFile(file);
    try {
      const pv = await api.previewImport(quiz.id, file);
      setPreview(pv);
      setMapping(pv.suggested_mapping);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed.');
    }
  }

  async function handleCommitImport() {
    if (!quiz || !importFile) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.commitImport(quiz.id, importFile, mapping);
      setNotice(`Imported ${res.imported_count} contestant(s).`);
      setImportErrors(res.row_errors);
      setPreview(null);
      setImportFile(null);
      setSubmissions(await api.listSubmissions(quiz.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerate() {
    if (!quiz || tourActive) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const qs = await api.generateQuestions(quiz.id, {
        max_questions: Math.min(60, Math.max(1, maxGen)),
        replace_existing: true,
        playlist_id: genPlaylistId || null,
        auto_search_spotify: true,
        question_mix: questionMix,
      });
      setQuestions(qs);
      const songQs = qs.filter(isSongPlaybackQuestion);
      const matchedSongQs = songQs.filter((q) => Boolean(q.track)).length;
      const missingSongQs = songQs.length - matchedSongQs;
      const artistQs = qs.filter(
        (q) => q.category === 'top_artist' && q.prompt.startsWith('Who had "')
      );
      const matchedArtistQs = artistQs.filter((q) => Boolean(q.track)).length;
      let summary = `Generated ${qs.length} Wrapped 2026 questions`;
      const matchParts: string[] = [];
      if (songQs.length > 0) {
        matchParts.push(`${matchedSongQs}/${songQs.length} songs`);
      }
      if (matchedArtistQs > 0) {
        matchParts.push(`${matchedArtistQs}/${artistQs.length} artist tracks`);
      }
      if (matchParts.length > 0) {
        summary += ` · Matched ${matchParts.join(', ')}`;
        if (missingSongQs > 0) {
          summary += ` (${missingSongQs} missing ${missingSongQs === 1 ? 'song' : 'songs'})`;
        }
      }
      setNotice(`${summary}.`);
      setTab('questions');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Generation failed.');
    } finally {
      setBusy(false);
    }
  }

  function startNewQuestion() {
    setEditingId('NEW');
    setDraft({
      position: questions.length,
      category: 'top_song_mystery',
      kind: 'multiple_choice',
      prompt: '',
      subtitle: '',
      options: ['', '', '', ''],
      correct_option_index: 0,
      correct_numeric_value: null,
      numeric_unit: null,
      numeric_min: null,
      numeric_max: null,
      reveal_detail: '',
      spoiler_shield: true,
      track: null,
      timer_seconds: null,
      subject_nickname: null,
      points_multiplier: 1,
      profile_dossier: null,
    });
  }

  function startEditQuestion(q: Question) {
    setEditingId(q.id);
    setDraft({
      position: q.position,
      category: q.category,
      kind: q.kind,
      prompt: q.prompt,
      subtitle: q.subtitle ?? '',
      options: q.options.length ? [...q.options] : ['', ''],
      correct_option_index: q.correct_option_index ?? 0,
      correct_numeric_value: q.correct_numeric_value ?? null,
      numeric_unit: q.numeric_unit ?? '',
      numeric_min: q.numeric_min ?? null,
      numeric_max: q.numeric_max ?? null,
      reveal_detail: q.reveal_detail ?? '',
      spoiler_shield: q.spoiler_shield,
      track: q.track ?? null,
      timer_seconds: q.timer_seconds ?? null,
      subject_nickname: q.subject_nickname ?? null,
      points_multiplier: q.points_multiplier ?? 1,
      profile_dossier: q.profile_dossier ?? null,
    });
  }

  async function saveDraft(e: FormEvent) {
    e.preventDefault();
    if (!quiz || !draft) return;
    setError('');
    setBusy(true);
    try {
      const cleaned: Omit<Question, 'id' | 'quiz_id'> = {
        ...draft,
        options:
          draft.kind === 'multiple_choice'
            ? draft.options.map((o) => o.trim()).filter(Boolean)
            : [],
        correct_option_index:
          draft.kind === 'multiple_choice' ? draft.correct_option_index ?? 0 : null,
        correct_numeric_value:
          draft.kind === 'numeric_guess' ? draft.correct_numeric_value ?? 0 : null,
      };
      if (editingId === 'NEW') {
        await api.addQuestion(quiz.id, cleaned);
      } else if (editingId) {
        await api.updateQuestion(quiz.id, editingId, cleaned);
      }
      closeQuestionEditor();
      setQuestions(await api.listQuestions(quiz.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function moveQuestion(index: number, delta: -1 | 1) {
    if (!quiz) return;
    const target = index + delta;
    if (target < 0 || target >= questions.length) return;
    const next = [...questions];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    setQuestions(next);
    const updated = await api.reorderQuestions(
      quiz.id,
      next.map((q) => q.id)
    );
    setQuestions(updated);
  }

  async function saveScoring(e: FormEvent) {
    e.preventDefault();
    if (!quiz || !scoring || tourActive) return;
    setError('');
    setBusy(true);
    try {
      const updated = await api.updateQuiz(quiz.id, { title: titleInput.trim(), scoring });
      setQuiz(updated);
      setNotice('Quiz settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save settings.');
    } finally {
      setBusy(false);
    }
  }

  async function launchGame() {
    if (!quiz || tourActive) return;
    setError('');
    try {
      const game = await api.createGame(quiz.id);
      sessionStorage.setItem(`wbv_host_${game.pin}`, game.host_token);
      navigate(`/host/game/${game.pin}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not launch game.');
    }
  }

  if (!quiz || !scoring) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B0D0E] text-[#B3BDB8]">
        {error ? error : 'Loading Quiz Studio...'}
      </div>
    );
  }

  const displayTitle = tourActive ? tourDemo.quiz.title : quiz.title;
  const displaySubmissionsOpen = tourActive
    ? tourDemo.quiz.submissions_open
    : quiz.submissions_open;
  const displayQuestions = tourActive ? tourDemo.questions : questions;
  const displayScoring = tourActive ? tourDemo.scoring : scoring;
  const displayTitleInput = tourActive ? tourDemo.quiz.title : titleInput;

  const memberCounts = new Map<string, number>();
  for (const q of displayQuestions) {
    if (q.subject_nickname) {
      memberCounts.set(q.subject_nickname, (memberCounts.get(q.subject_nickname) ?? 0) + 1);
    }
  }
  const uniqueMembers = Array.from(new Set(submissions.map((s) => s.nickname)));
  const coveredMembers = uniqueMembers.filter((nick) => (memberCounts.get(nick) ?? 0) > 0);
  const uncoveredMembers = uniqueMembers.filter((nick) => (memberCounts.get(nick) ?? 0) === 0);
  const allCovered = uniqueMembers.length > 0 && uncoveredMembers.length === 0;
  const songQuestions = displayQuestions.filter(isSongPlaybackQuestion);
  const matchedSongCount = songQuestions.filter((q) => Boolean(q.track)).length;
  const missingSongCount = songQuestions.length - matchedSongCount;
  const selectedPlaylist = playlists.find((pl) => pl.id === genPlaylistId) ?? null;

  return (
    <div className="min-h-screen bg-[#0B0D0E] text-[#F5F7F5]">
      <header className="border-b border-[#2A3137] bg-[#14171A]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-4">
            <Link
              to="/host"
              className="inline-flex items-center gap-1.5 text-sm text-[#B3BDB8] hover:text-[#F5F7F5]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Quizzes
            </Link>
            <div className="flex items-center gap-2">
              <Disc3 className="h-5 w-5 text-[#1ED760]" aria-hidden="true" />
              <h1 className="text-xl font-bold">{displayTitle}</h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleStartTour}
              aria-label="Start interactive Quiz Studio tour"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A3137] bg-[#1D2226] px-3.5 py-2.5 text-sm font-medium text-[#B3BDB8] hover:border-[#1ED760]/60 hover:text-[#F5F7F5]"
            >
              <Compass className="h-4 w-4 text-[#1ED760]" aria-hidden="true" />
              Quick Tour
            </button>
            {submissions.length > 0 ? (
              <Link
                to={`/host/quizzes/${quiz.id}/wrapped`}
                className="inline-flex items-center gap-2 rounded-lg border border-[#1ED760]/40 bg-[#1ED760]/10 px-4 py-2.5 text-sm font-bold text-[#1ED760] hover:bg-[#1ED760]/20"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                Team Wrapped
              </Link>
            ) : (
              <button
                type="button"
                disabled
                className="inline-flex items-center gap-2 rounded-lg border border-[#2A3137] bg-[#0B0D0E] px-4 py-2.5 text-sm font-bold text-[#8B9690] opacity-50"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                Team Wrapped
              </button>
            )}
            <button
              type="button"
              onClick={launchGame}
              disabled={displayQuestions.length === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1ED760] px-5 py-2.5 text-sm font-bold text-[#071A0D] hover:bg-[#19C255] disabled:opacity-40"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              Launch Big Screen ({displayQuestions.length} Qs)
            </button>
          </div>
        </div>

        <nav className="mx-auto flex max-w-6xl gap-1 px-6">
          {(
            [
              ['data', `1. Contestant Data (${submissions.length})`],
              ['questions', `2. Quiz Questions (${displayQuestions.length})`],
              ['scoring', '3. Scoring & Settings'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`border-b-2 px-4 py-3 text-sm font-semibold ${
                tab === id
                  ? 'border-[#1ED760] text-[#F5F7F5]'
                  : 'border-transparent text-[#B3BDB8] hover:text-[#F5F7F5]'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8 space-y-6">
        {!tourActive && error && (
          <div role="alert" className="rounded-lg border border-[#E84545] bg-[#14171A] p-4 text-sm text-[#E84545]">
            {error}
          </div>
        )}
        {!tourActive && notice && (
          <div className="rounded-lg border border-[#1ED760] bg-[#14171A] p-4 text-sm text-[#1ED760]">
            {notice}
          </div>
        )}

        {tab === 'data' && (
          <div className="space-y-8">
            <section
              data-tour="intake"
              className="grid gap-8 rounded-2xl border border-[#2A3137] bg-[#14171A] p-6 lg:grid-cols-12"
            >
              <div className="space-y-4 lg:col-span-8">
                <h2 className="text-2xl font-bold">Share Wrapped 2026 Intake Link</h2>
                <p className="text-sm text-[#B3BDB8]">
                  Send this link or show the QR code so contestants can enter their Spotify Wrapped
                  2026 stats directly. No accounts or logins required.
                </p>
                <div className="flex flex-wrap gap-2">
                  <input
                    readOnly
                    value={intakeUrl}
                    aria-label="Shareable intake URL"
                    className="tabular-nums-mono flex-1 rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2.5 text-sm text-[#F5F7F5]"
                  />
                  <button
                    type="button"
                    onClick={copyIntakeLink}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#1D2226] border border-[#3D474F] px-4 py-2.5 text-sm font-semibold hover:border-[#1ED760]"
                  >
                    {copied ? <Check className="h-4 w-4 text-[#1ED760]" /> : <Copy className="h-4 w-4" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    onClick={toggleIntakeOpen}
                    className="rounded-lg border border-[#3D474F] bg-[#1D2226] px-4 py-2.5 text-sm font-semibold hover:border-[#F5B82E]"
                  >
                    {displaySubmissionsOpen ? 'Close Intake' : 'Re-open Intake'}
                  </button>
                </div>
              </div>
              <div className="flex justify-center lg:col-span-4">
                <QrCodeBox url={intakeUrl} size={160} label="Wrapped 2026 intake QR code" />
              </div>
            </section>

            <section className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-bold">Import CSV / Excel (Microsoft Forms)</h2>
                  <p className="text-sm text-[#B3BDB8]">
                    Upload a <code>.csv</code> or <code>.xlsx</code> export, verify column mapping,
                    and import.
                  </p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#1D2226] border border-[#3D474F] px-4 py-2.5 text-sm font-semibold hover:border-[#1ED760]">
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  Choose .csv or .xlsx
                  <input
                    type="file"
                    accept=".csv,.xlsx"
                    onChange={handleFileSelect}
                    className="sr-only"
                  />
                </label>
              </div>

              {!tourActive && preview && (
                <div className="space-y-4 border-t border-[#2A3137] pt-4">
                  <p className="text-sm font-semibold text-[#1ED760]">
                    Detected {preview.total_rows} row(s) and {preview.headers.length} column(s). Map
                    columns below:
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {IMPORT_FIELDS.map((f) => (
                      <div key={f.key}>
                        <label
                          htmlFor={`map-${f.key}`}
                          className="block text-xs font-medium text-[#B3BDB8] mb-1"
                        >
                          {f.label}
                        </label>
                        <select
                          id={`map-${f.key}`}
                          value={mapping[f.key] ?? ''}
                          onChange={(e) =>
                            setMapping((prev) => ({ ...prev, [f.key]: e.target.value }))
                          }
                          className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                        >
                          <option value="">— Ignore —</option>
                          {preview.headers.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleCommitImport}
                    disabled={busy || !mapping.nickname}
                    className="rounded-lg bg-[#1ED760] px-5 py-2.5 text-sm font-bold text-[#071A0D] hover:bg-[#19C255] disabled:opacity-40"
                  >
                    {busy ? 'Importing...' : `Import ${preview.total_rows} Rows`}
                  </button>
                </div>
              )}

              {!tourActive && importErrors.length > 0 && (
                <div className="rounded-lg border border-[#F5B82E] bg-[#0B0D0E] p-4 text-sm space-y-1">
                  <p className="font-semibold text-[#F5B82E]">
                    {importErrors.length} row(s) skipped due to validation errors:
                  </p>
                  {importErrors.map((re) => (
                    <p key={re.row} className="text-[#B3BDB8]">
                      Row {re.row} ({re.nickname || 'blank'}): {re.error}
                    </p>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-6 space-y-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <h2 className="text-2xl font-bold">
                    Collected Submissions ({submissions.length})
                  </h2>
                  <p className="text-sm text-[#B3BDB8]">
                    {getSubmissionsHelperText(submissionsShielded)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={submissionsShielded}
                    onClick={() =>
                      setSubmissionInspect((prev) =>
                        setSubmissionSpoilerShield(prev, !prev.shielded)
                      )
                    }
                    className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5B82E] ${
                      submissionsShielded
                        ? 'border-[#F5B82E]/50 bg-[#F5B82E]/12 text-[#F5B82E] hover:border-[#F5B82E]/80 hover:bg-[#F5B82E]/18'
                        : 'border-[#2A3137] bg-[#1D2226] text-[#B3BDB8] hover:border-[#3D474F] hover:bg-[#23292E] hover:text-[#F5F7F5]'
                    }`}
                  >
                    {submissionsShielded ? (
                      <Shield className="h-4 w-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <ShieldOff className="h-4 w-4 shrink-0 text-[#8B9690]" aria-hidden="true" />
                    )}
                    <span>Spoiler Shield</span>
                    <span
                      aria-hidden="true"
                      className={`rounded px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
                        submissionsShielded
                          ? 'bg-[#F5B82E]/20 text-[#F5B82E]'
                          : 'bg-[#0B0D0E]/80 text-[#8B9690]'
                      }`}
                    >
                      {submissionsShielded ? 'On' : 'Off'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setNotice('');
                      setCopyModalOpen(true);
                    }}
                    className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#2A3137] bg-[#1D2226] px-3.5 text-sm font-medium text-[#F5F7F5] hover:border-[#3D474F] hover:bg-[#23292E]"
                  >
                    <CopyPlus className="h-4 w-4 text-[#B3BDB8]" aria-hidden="true" />
                    Copy from Another Quiz
                  </button>
                  {submissions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPendingAction({ kind: 'purge' })}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-transparent px-3 text-sm font-medium text-[#E84545] hover:border-[#E84545]/40 hover:bg-[#E84545]/10"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      Purge Data
                    </button>
                  )}
                </div>
              </div>

              <div
                data-tour="generate"
                aria-label="Quiz generation controls"
                className="rounded-xl border border-[#2A3137] bg-[#0B0D0E]/80 p-4 space-y-3"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="flex w-full flex-col gap-1.5 sm:w-auto">
                      <div className="relative flex items-center gap-1.5">
                        <label
                          htmlFor="gen-question-mix"
                          className="text-[11px] font-semibold uppercase tracking-wider text-[#8B9690]"
                        >
                          Question mix
                        </label>
                        <div
                          ref={mixInfoRef}
                          onMouseEnter={() => setMixInfoHovered(true)}
                          onMouseLeave={() => setMixInfoHovered(false)}
                          onFocus={() => setMixInfoFocused(true)}
                          onBlur={(e) => {
                            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                              setMixInfoFocused(false);
                            }
                          }}
                        >
                          <button
                            type="button"
                            aria-label="Explain question mix modes"
                            aria-expanded={mixInfoOpen}
                            aria-controls="gen-question-mix-info"
                            onClick={() => {
                              if (mixInfoPinned) {
                                closeMixInfo();
                              } else {
                                setMixInfoPinned(true);
                              }
                            }}
                            className={`inline-flex h-5 w-5 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1ED760] ${
                              mixInfoOpen
                                ? 'bg-[#1ED760]/15 text-[#1ED760]'
                                : 'text-[#8B9690] hover:bg-[#1D2226] hover:text-[#F5F7F5]'
                            }`}
                          >
                            <Info className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          {mixInfoOpen && (
                            <div
                              id="gen-question-mix-info"
                              role="region"
                              aria-label="Question mix modes"
                              className="absolute left-0 top-full z-30 w-full pt-2 sm:w-[26rem]"
                            >
                              <div className="space-y-2 rounded-xl border border-[#3D474F] bg-[#14171A] p-3 shadow-2xl shadow-black/60">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#B3BDB8]">
                                    Question Mix Modes
                                  </p>
                                  {mixInfoPinned && (
                                    <button
                                      type="button"
                                      aria-label="Close question mix info"
                                      onClick={closeMixInfo}
                                      className="rounded p-0.5 text-[#8B9690] hover:bg-[#1D2226] hover:text-[#F5F7F5]"
                                    >
                                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                  )}
                                </div>
                                <ul className="space-y-1.5">
                                  {QUESTION_MIX_OPTIONS.map((opt) => {
                                    const isSelected = questionMix === opt.value;
                                    return (
                                      <li
                                        key={opt.value}
                                        className={`rounded-lg border px-2.5 py-2 ${
                                          isSelected
                                            ? 'border-[#1ED760]/40 bg-[#1ED760]/10'
                                            : 'border-[#2A3137] bg-[#0B0D0E]/70'
                                        }`}
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <span className="text-xs font-semibold text-[#F5F7F5]">
                                            {opt.label}
                                          </span>
                                          {isSelected && (
                                            <span className="shrink-0 rounded bg-[#1ED760]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#1ED760]">
                                              Selected
                                            </span>
                                          )}
                                        </div>
                                        <p className="mt-0.5 text-xs leading-snug text-[#B3BDB8]">
                                          {QUESTION_MIX_DESCRIPTIONS[opt.value]}
                                        </p>
                                      </li>
                                    );
                                  })}
                                </ul>
                                <p className="border-t border-[#2A3137] pt-2 text-[11px] leading-snug text-[#8B9690]">
                                  All modes balance team coverage and include Mystery Profile boss
                                  rounds.
                                </p>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                      <select
                        id="gen-question-mix"
                        value={questionMix}
                        onChange={(e) => setQuestionMix(e.target.value as QuestionMix)}
                        className="h-10 w-full rounded-lg border border-[#3D474F] bg-[#14171A] px-3 text-sm text-[#F5F7F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1ED760] sm:w-auto"
                      >
                        {QUESTION_MIX_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="gen-max-questions"
                        className="flex h-5 items-center text-[11px] font-semibold uppercase tracking-wider text-[#8B9690]"
                      >
                        Questions
                      </label>
                      <input
                        id="gen-max-questions"
                        type="number"
                        min={3}
                        max={60}
                        value={maxGen}
                        onChange={(e) => {
                          maxGenEdited.current = true;
                          setMaxGen(Number(e.target.value) || 15);
                        }}
                        aria-label="Number of questions to generate"
                        className="tabular-nums-mono h-10 w-20 rounded-lg border border-[#3D474F] bg-[#14171A] px-3 text-sm text-[#F5F7F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1ED760]"
                      />
                    </div>

                    {playlists.length > 0 && (
                      <button
                        type="button"
                        aria-expanded={playlistOverrideOpen}
                        aria-controls="gen-playlist-override"
                        onClick={() => setPlaylistOverrideOpen((open) => !open)}
                        className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap ${
                          selectedPlaylist
                            ? 'border-[#1ED760]/40 bg-[#1ED760]/10 text-[#1ED760] hover:bg-[#1ED760]/15'
                            : 'border-[#2A3137] bg-[#14171A] text-[#B3BDB8] hover:border-[#3D474F] hover:text-[#F5F7F5]'
                        }`}
                      >
                        <ListMusic className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Playlist override</span>
                        {selectedPlaylist && (
                          <span className="max-w-[10rem] truncate rounded bg-[#0B0D0E]/70 px-1.5 py-0.5 text-[11px] font-semibold text-[#F5F7F5]">
                            {selectedPlaylist.name}
                          </span>
                        )}
                        <ChevronDown
                          className={`h-3.5 w-3.5 shrink-0 transition-transform ${
                            playlistOverrideOpen ? 'rotate-180' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col gap-2.5 border-t border-[#2A3137] pt-3 sm:flex-row sm:flex-wrap sm:items-center lg:shrink-0 lg:border-t-0 lg:pt-0">
                    <button
                      type="button"
                      data-tour="validate"
                      onClick={handleRunAudit}
                      disabled={auditing || submissions.length === 0}
                      className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-[#3D474F] bg-[#1D2226] px-4 py-2 text-sm font-semibold whitespace-nowrap text-[#F5F7F5] hover:border-[#1ED760] disabled:opacity-40 sm:w-auto"
                    >
                      <SearchCheck className="h-4 w-4 shrink-0 text-[#1ED760]" aria-hidden="true" />
                      {auditing
                        ? 'Checking...'
                        : tourActive ||
                            auth?.host?.spotify_catalog_available ||
                            auth?.host?.spotify_connected
                          ? 'Check Data & Spotify'
                          : 'Check Data'}
                    </button>
                    <button
                      type="button"
                      onClick={handleGenerate}
                      disabled={busy || submissions.length < 2}
                      className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#1ED760] px-5 py-2 text-sm font-bold whitespace-nowrap text-[#071A0D] hover:bg-[#19C255] disabled:opacity-40 sm:w-auto"
                    >
                      <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {busy ? 'Generating...' : 'Generate Quiz'}
                    </button>
                  </div>
                </div>

                {playlists.length > 0 && playlistOverrideOpen && (
                  <div
                    id="gen-playlist-override"
                    className="flex flex-col gap-2 border-t border-[#2A3137] pt-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                      <label
                        htmlFor="gen-playlist-select"
                        className="shrink-0 text-xs font-medium text-[#B3BDB8]"
                      >
                        Playlist track override
                      </label>
                      <select
                        id="gen-playlist-select"
                        aria-label="Match Spotify playlist tracks"
                        value={genPlaylistId}
                        onChange={(e) => setGenPlaylistId(e.target.value)}
                        className="h-9 w-full max-w-md rounded-lg border border-[#3D474F] bg-[#14171A] px-3 text-sm text-[#F5F7F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1ED760]"
                      >
                        <option value="">Auto-match via Spotify catalog (default)</option>
                        {playlists.map((pl) => (
                          <option key={pl.id} value={pl.id}>
                            {pl.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-center gap-3">
                      {genPlaylistId ? (
                        <button
                          type="button"
                          onClick={() => setGenPlaylistId('')}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#B3BDB8] hover:bg-[#1D2226] hover:text-[#F5F7F5]"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          Reset to auto-match
                        </button>
                      ) : (
                        <span className="text-xs text-[#8B9690]">
                          Optional: prefer tracks from one of your Spotify playlists.
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {!tourActive && auditOpen && (
                <SubmissionAuditPanel
                  report={auditReport}
                  runId={auditRunId}
                  loading={auditing}
                  spotifyProgress={auditSpotifyProgress}
                  spotifyError={auditSpotifyError}
                  busyKey={auditBusyKey}
                  spotifyConfigured={Boolean(auth?.spotify_configured)}
                  onRerun={handleRunAudit}
                  onClose={handleCloseAudit}
                  onUnifyCluster={handleUnifyCluster}
                  onApplySpotifySpelling={handleApplySpotifySpelling}
                  onEditSubmission={handleEditSubmissionFromAudit}
                />
              )}

              {submissions.length === 0 ? (
                <p className="text-sm text-[#8B9690]">
                  No contestant submissions yet. Share the intake link above, import a CSV/XLSX
                  sheet, or copy submissions from another quiz (at least 2 submissions needed to
                  auto-generate).
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[#2A3137] text-[#8B9690]">
                      <tr>
                        <th className="py-2 pr-4">Nickname</th>
                        <th className="py-2 pr-4">#1 Song</th>
                        <th className="py-2 pr-4">#1 Artist</th>
                        <th className="py-2 pr-4">Minutes</th>
                        <th className="py-2 pr-4">Age</th>
                        <th className="py-2 pr-4">Sound Status</th>
                        <th className="py-2">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2A3137]">
                      {submissions.map((s) => {
                        const isExpanded =
                          !tourActive && !submissionsShielded && Boolean(expandedSubIds[s.id]);
                        const panelId = `sub-details-${s.id}`;
                        return (
                          <Fragment key={s.id}>
                            <tr
                              id={`sub-row-${s.id}`}
                              onClick={
                                submissionsShielded
                                  ? undefined
                                  : () => toggleSubmissionExpanded(s.id)
                              }
                              className={
                                submissionsShielded
                                  ? 'hover:bg-[#1D2226]/30'
                                  : `cursor-pointer hover:bg-[#1D2226]/60 ${
                                      isExpanded ? 'bg-[#1D2226]/40' : ''
                                    }`
                              }
                            >
                              <td className="py-3 pr-4 font-semibold">
                                {submissionsShielded ? (
                                  <span className="text-[#F5F7F5]">{s.nickname}</span>
                                ) : (
                                  <button
                                    type="button"
                                    aria-expanded={isExpanded}
                                    aria-controls={panelId}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleSubmissionExpanded(s.id);
                                    }}
                                    className="inline-flex items-center gap-2 rounded text-left font-semibold text-[#F5F7F5] hover:text-[#1ED760] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1ED760]"
                                  >
                                    {isExpanded ? (
                                      <ChevronDown
                                        className="h-4 w-4 shrink-0 text-[#1ED760]"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <ChevronRight
                                        className="h-4 w-4 shrink-0 text-[#8B9690]"
                                        aria-hidden="true"
                                      />
                                    )}
                                    <span>{s.nickname}</span>
                                  </button>
                                )}
                              </td>
                              <td className="py-3 pr-4 text-[#B3BDB8]">
                                {submissionsShielded ? (
                                  <MaskedStatPill widthClass="w-28" />
                                ) : (
                                  (s.top_songs[0] ?? '—')
                                )}
                              </td>
                              <td className="py-3 pr-4 text-[#B3BDB8]">
                                {submissionsShielded ? (
                                  <MaskedStatPill widthClass="w-24" />
                                ) : (
                                  (s.top_artists[0] ?? '—')
                                )}
                              </td>
                              <td className="tabular-nums-mono py-3 pr-4 text-[#B3BDB8]">
                                {submissionsShielded ? (
                                  <MaskedStatPill widthClass="w-14" />
                                ) : (
                                  (s.minutes_listened?.toLocaleString() ?? '—')
                                )}
                              </td>
                              <td className="tabular-nums-mono py-3 pr-4 text-[#B3BDB8]">
                                {submissionsShielded ? (
                                  <MaskedStatPill widthClass="w-10" />
                                ) : (
                                  (s.listening_age ?? '—')
                                )}
                              </td>
                              <td className="py-3 pr-4 text-[#B3BDB8]">
                                {submissionsShielded ? (
                                  <MaskedStatPill widthClass="w-24" />
                                ) : (
                                  (s.sound_status ?? '—')
                                )}
                              </td>
                              <td className="py-3">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPendingAction({
                                      kind: 'delete_submission',
                                      submission: s,
                                    });
                                  }}
                                  aria-label={`Remove ${s.nickname}`}
                                  className="text-[#8B9690] hover:text-[#E84545]"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr id={panelId}>
                                <td colSpan={7} className="py-3">
                                  <SubmissionDetailsPanel
                                    quizId={quiz.id}
                                    submission={s}
                                    editing={editingSubId === s.id}
                                    otherQuizzes={otherQuizzes}
                                    onStartEdit={() => {
                                      setError('');
                                      setNotice('');
                                      setSubmissionInspect((prev) => ({
                                        ...prev,
                                        editingSubId: s.id,
                                      }));
                                    }}
                                    onCancelEdit={() =>
                                      setSubmissionInspect((prev) => ({
                                        ...prev,
                                        editingSubId: null,
                                      }))
                                    }
                                    onSaved={(updated) => {
                                      setSubmissions((prev) =>
                                        prev.map((item) => (item.id === updated.id ? updated : item))
                                      );
                                      setSubmissionInspect((prev) => ({
                                        ...prev,
                                        editingSubId: null,
                                      }));
                                      setNotice(`Saved changes for ${updated.nickname}.`);
                                    }}
                                    onCopiedToQuiz={(targetTitle, res) => {
                                      setError('');
                                      setNotice(formatCopySubmissionsNotice(res, targetTitle));
                                    }}
                                  />
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'questions' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-2xl font-bold">Question Deck ({displayQuestions.length})</h2>
                {songQuestions.length > 0 &&
                  (missingSongCount > 0 ? (
                    <span className="inline-flex items-center gap-1.5 rounded border border-[#F5B82E]/60 bg-[#F5B82E]/15 px-2.5 py-1 text-xs font-semibold text-[#F5B82E]">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      {matchedSongCount}/{songQuestions.length} songs matched · {missingSongCount}{' '}
                      missing {missingSongCount === 1 ? 'song' : 'songs'}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded border border-[#1ED760]/40 bg-[#1D2226] px-2.5 py-1 text-xs font-semibold text-[#1ED760]">
                      <Music className="h-3.5 w-3.5" aria-hidden="true" />
                      {matchedSongCount}/{songQuestions.length} songs matched
                    </span>
                  ))}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <select
                  aria-label="Question mix"
                  value={questionMix}
                  onChange={(e) => setQuestionMix(e.target.value as QuestionMix)}
                  className="rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                >
                  {QUESTION_MIX_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleGenerate}
                  disabled={busy || submissions.length < 2}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#3D474F] bg-[#1D2226] px-4 py-2.5 text-sm font-semibold hover:border-[#1ED760] disabled:opacity-40"
                >
                  <Sparkles className="h-4 w-4 text-[#1ED760]" aria-hidden="true" />
                  {busy ? 'Generating...' : 'Regenerate from Stats'}
                </button>
                <button
                  type="button"
                  onClick={startNewQuestion}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1ED760] px-4 py-2.5 text-sm font-bold text-[#071A0D] hover:bg-[#19C255]"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add Custom Question
                </button>
              </div>
            </div>

            {submissions.length > 0 && (
              <section
                aria-label="Team coverage"
                className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Users className="h-4 w-4 text-[#1ED760]" aria-hidden="true" />
                    <span className="text-sm font-semibold text-[#F5F7F5]">Team Coverage</span>
                    <span className="tabular-nums-mono text-sm text-[#B3BDB8]">
                      {coveredMembers.length} / {uniqueMembers.length} team members featured
                    </span>
                  </div>
                  {allCovered ? (
                    <span className="inline-flex items-center gap-1.5 rounded border border-[#1ED760]/40 bg-[#1D2226] px-2.5 py-1 text-xs font-semibold text-[#1ED760]">
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Everyone included
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded border border-[#F5B82E]/50 bg-[#1D2226] px-2.5 py-1 text-xs font-semibold text-[#F5B82E]">
                      {uncoveredMembers.length} not yet featured
                    </span>
                  )}
                </div>

                {uncoveredMembers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-xs font-medium text-[#8B9690]">Missing:</span>
                    {uncoveredMembers.map((nick) => (
                      <span
                        key={nick}
                        className="rounded border border-[#F5B82E]/50 bg-[#0B0D0E] px-2 py-0.5 text-xs font-medium text-[#F5B82E]"
                      >
                        {nick}
                      </span>
                    ))}
                  </div>
                )}

                {coveredMembers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-[#2A3137] pt-3">
                    <span className="mr-1 text-xs font-medium text-[#8B9690]">Featured:</span>
                    {coveredMembers.map((nick) => (
                      <span
                        key={nick}
                        className="inline-flex items-center gap-1 rounded bg-[#1D2226] px-2 py-0.5 text-xs text-[#B3BDB8]"
                      >
                        <span>{nick}</span>
                        <span className="tabular-nums-mono text-[#1ED760]">
                          ×{memberCounts.get(nick)}
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </section>
            )}

            {displayQuestions.length === 0 ? (
              <div
                data-tour="questions"
                className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-8 text-center text-sm text-[#B3BDB8]"
              >
                No questions yet. Add contestant submissions and click <strong>Generate Quiz</strong>,
                or create custom questions above.
              </div>
            ) : (
              <div className="divide-y divide-[#2A3137] rounded-2xl border border-[#2A3137] bg-[#14171A]">
                {displayQuestions.map((q, idx) => {
                  const isSongQ = isSongPlaybackQuestion(q);
                  const missingSong = !q.track && isSongQ;
                  const expectedSong = missingSong ? extractExpectedSong(q) : null;
                  return (
                    <div
                      key={q.id}
                      data-tour={idx === 0 ? 'questions' : undefined}
                      className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                          <span className="tabular-nums-mono rounded bg-[#1D2226] px-2 py-0.5 text-[#1ED760]">
                            Q{idx + 1}
                          </span>
                          <span className="rounded bg-[#1D2226] px-2 py-0.5 text-[#B3BDB8]">
                            {CATEGORY_LABELS[q.category]}
                          </span>
                          {(q.points_multiplier ?? 1) > 1 && (
                            <span className="inline-flex items-center gap-1 rounded bg-[#F5B82E] px-2 py-0.5 font-extrabold text-[#1A1202]">
                              <Crown className="h-3 w-3" aria-hidden="true" />
                              {q.points_multiplier}× Boss
                            </span>
                          )}
                          {q.spoiler_shield && (
                            <span className="inline-flex items-center gap-1 rounded bg-[#1D2226] px-2 py-0.5 text-[#F5B82E]">
                              <Shield className="h-3 w-3" aria-hidden="true" />
                              Spoiler Shield
                            </span>
                          )}
                          {q.track ? (
                            <span className="inline-flex items-center gap-1 rounded bg-[#1D2226] px-2 py-0.5 text-[#1ED760]">
                              <Music className="h-3 w-3 shrink-0" aria-hidden="true" />
                              {q.track.name}
                              {q.track.artist ? ` — ${q.track.artist}` : ''} (
                              {Math.floor(q.track.start_ms / 1000)}s)
                            </span>
                          ) : missingSong ? (
                            <span className="inline-flex items-center gap-1 rounded border border-[#F5B82E]/60 bg-[#F5B82E]/15 px-2 py-0.5 text-[#F5B82E]">
                              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                              Missing song
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded border border-[#2A3137] bg-[#0B0D0E] px-2 py-0.5 font-medium text-[#8B9690]">
                              No song
                            </span>
                          )}
                        </div>
                        <p className="text-base font-bold text-[#F5F7F5]">{q.prompt}</p>
                        {q.profile_dossier && q.profile_dossier.clues.length > 0 && (
                          <p className="text-xs text-[#B3BDB8]">
                            <span className="font-semibold text-[#F5B82E]">Clues:</span>{' '}
                            {q.profile_dossier.clues
                              .map((c) => `S${c.stage} ${c.label}: ${c.value}`)
                              .join(' · ')}
                          </p>
                        )}
                        {expectedSong && (
                          <p className="text-xs text-[#F5B82E]">
                            Expected song:{' '}
                            <span className="font-medium text-[#F5F7F5]">{expectedSong}</span>
                          </p>
                        )}
                        <p className="text-sm text-[#8B9690]">
                          {q.kind === 'multiple_choice'
                            ? `Answer: ${q.options[q.correct_option_index ?? 0] ?? '—'} · Options: ${q.options.join(' / ')}`
                            : `Closest guess target: ${q.correct_numeric_value} ${q.numeric_unit ?? ''}`}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => moveQuestion(idx, -1)}
                          disabled={idx === 0}
                          aria-label="Move question up"
                          className="rounded-lg border border-[#2A3137] p-2 text-[#B3BDB8] hover:border-[#3D474F] disabled:opacity-30"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveQuestion(idx, 1)}
                          disabled={idx === displayQuestions.length - 1}
                          aria-label="Move question down"
                          className="rounded-lg border border-[#2A3137] p-2 text-[#B3BDB8] hover:border-[#3D474F] disabled:opacity-30"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => startEditQuestion(q)}
                          className="rounded-lg border border-[#3D474F] bg-[#1D2226] px-3 py-2 text-sm font-semibold hover:border-[#1ED760]"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingAction({ kind: 'delete_question', question: q })
                          }
                          aria-label="Delete question"
                          className="rounded-lg border border-[#2A3137] p-2 text-[#8B9690] hover:border-[#E84545] hover:text-[#E84545]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'scoring' && (
          <form
            data-tour="scoring"
            onSubmit={saveScoring}
            className="max-w-2xl rounded-2xl border border-[#2A3137] bg-[#14171A] p-6 space-y-6"
          >
            <h2 className="text-2xl font-bold">Quiz &amp; Scoring Settings</h2>
            <div>
              <label htmlFor="s-title" className="block text-sm text-[#B3BDB8] mb-1">
                Quiz Title
              </label>
              <input
                id="s-title"
                required
                value={displayTitleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-base text-[#F5F7F5]"
              />
            </div>

            <div className="space-y-3 border-t border-[#2A3137] pt-4">
              <label className="flex items-center gap-3 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={displayScoring.timer_enabled}
                  onChange={(e) => setScoring({ ...scoring, timer_enabled: e.target.checked })}
                  className="h-4 w-4 accent-[#1ED760]"
                />
                Enable per-question countdown timer
              </label>
              <label className="flex items-center gap-3 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={displayScoring.speed_bonus_enabled}
                  onChange={(e) =>
                    setScoring({ ...scoring, speed_bonus_enabled: e.target.checked })
                  }
                  className="h-4 w-4 accent-[#1ED760]"
                />
                Enable Kahoot-style speed bonus for faster correct answers
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="s-sec" className="block text-sm text-[#B3BDB8] mb-1">
                  Default Timer (seconds)
                </label>
                <input
                  id="s-sec"
                  type="number"
                  min={5}
                  max={120}
                  value={displayScoring.default_timer_seconds}
                  onChange={(e) =>
                    setScoring({ ...scoring, default_timer_seconds: Number(e.target.value) || 30 })
                  }
                  className="tabular-nums-mono w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                />
              </div>
              <div>
                <label htmlFor="s-base" className="block text-sm text-[#B3BDB8] mb-1">
                  Base Points per Correct Answer
                </label>
                <input
                  id="s-base"
                  type="number"
                  min={100}
                  max={10000}
                  step={100}
                  value={displayScoring.base_points}
                  onChange={(e) =>
                    setScoring({ ...scoring, base_points: Number(e.target.value) || 1000 })
                  }
                  className="tabular-nums-mono w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                />
              </div>
              <div>
                <label htmlFor="s-bonus" className="block text-sm text-[#B3BDB8] mb-1">
                  Max Speed Bonus Points
                </label>
                <input
                  id="s-bonus"
                  type="number"
                  min={0}
                  max={5000}
                  step={50}
                  value={displayScoring.max_speed_bonus}
                  onChange={(e) =>
                    setScoring({ ...scoring, max_speed_bonus: Number(e.target.value) || 0 })
                  }
                  className="tabular-nums-mono w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                />
              </div>
              <div>
                <label htmlFor="s-tol" className="block text-sm text-[#B3BDB8] mb-1">
                  Numeric Guess Tolerance (e.g. 0.25 = 25%)
                </label>
                <input
                  id="s-tol"
                  type="number"
                  step={0.05}
                  min={0.05}
                  max={1}
                  value={displayScoring.numeric_tolerance_pct}
                  onChange={(e) =>
                    setScoring({
                      ...scoring,
                      numeric_tolerance_pct: Number(e.target.value) || 0.25,
                    })
                  }
                  className="tabular-nums-mono w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#1ED760] px-6 py-3 text-sm font-bold text-[#071A0D] hover:bg-[#19C255]"
            >
              Save Scoring Config
            </button>
          </form>
        )}
      </main>

      {draft && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-[#0B0D0E]/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="question-editor-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy && !pickerOpen) {
              closeQuestionEditor();
            }
          }}
        >
          <form
            onSubmit={saveDraft}
            className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[#1ED760] bg-[#14171A] p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-4">
              <h3 id="question-editor-title" className="text-xl font-bold text-[#F5F7F5]">
                {editingId === 'NEW' ? 'New Question' : 'Edit Question'}
              </h3>
              <button
                type="button"
                onClick={closeQuestionEditor}
                disabled={busy}
                aria-label="Close question editor"
                className="rounded-lg p-1.5 text-[#8B9690] hover:bg-[#1D2226] hover:text-[#F5F7F5]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="q-cat" className="block text-sm text-[#B3BDB8] mb-1">
                  Category
                </label>
                <select
                  id="q-cat"
                  value={draft.category}
                  onChange={(e) =>
                    setDraft({ ...draft, category: e.target.value as RoundCategory })
                  }
                  className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                >
                  {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="q-kind" className="block text-sm text-[#B3BDB8] mb-1">
                  Answer Type
                </label>
                <select
                  id="q-kind"
                  value={draft.kind}
                  onChange={(e) =>
                    setDraft({ ...draft, kind: e.target.value as QuestionKind })
                  }
                  className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                >
                  <option value="multiple_choice">Multiple Choice (2–4 options)</option>
                  <option value="numeric_guess">Closest Numeric Guess</option>
                </select>
              </div>
              <div>
                <label htmlFor="q-timer" className="block text-sm text-[#B3BDB8] mb-1">
                  Timer override (sec, optional)
                </label>
                <input
                  id="q-timer"
                  type="number"
                  min={5}
                  max={120}
                  value={draft.timer_seconds ?? ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      timer_seconds: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  placeholder={`Default (${quiz.scoring.default_timer_seconds}s)`}
                  className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="q-prompt" className="block text-sm text-[#B3BDB8] mb-1">
                Question Prompt
              </label>
              <input
                id="q-prompt"
                required
                value={draft.prompt}
                onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
                className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-base text-[#F5F7F5]"
              />
            </div>

            {draft.kind === 'multiple_choice' ? (
              <div className="space-y-3">
                <p className="text-sm font-medium text-[#B3BDB8]">
                  Answer Options (select the radio button for the correct answer)
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {[0, 1, 2, 3].map((idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="correct-opt"
                        checked={draft.correct_option_index === idx}
                        onChange={() => setDraft({ ...draft, correct_option_index: idx })}
                        aria-label={`Mark option ${idx + 1} correct`}
                        className="h-4 w-4 accent-[#1ED760]"
                      />
                      <input
                        value={draft.options[idx] ?? ''}
                        onChange={(e) => {
                          const next = [...draft.options];
                          next[idx] = e.target.value;
                          setDraft({ ...draft, options: next });
                        }}
                        placeholder={`Option ${idx + 1}`}
                        className="flex-1 rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-4">
                <div>
                  <label htmlFor="q-num" className="block text-sm text-[#B3BDB8] mb-1">
                    Correct Value
                  </label>
                  <input
                    id="q-num"
                    type="number"
                    step="any"
                    required
                    value={draft.correct_numeric_value ?? ''}
                    onChange={(e) =>
                      setDraft({ ...draft, correct_numeric_value: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                  />
                </div>
                <div>
                  <label htmlFor="q-unit" className="block text-sm text-[#B3BDB8] mb-1">
                    Unit
                  </label>
                  <input
                    id="q-unit"
                    value={draft.numeric_unit ?? ''}
                    onChange={(e) => setDraft({ ...draft, numeric_unit: e.target.value })}
                    placeholder="minutes / years"
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                  />
                </div>
                <div>
                  <label htmlFor="q-min" className="block text-sm text-[#B3BDB8] mb-1">
                    Slider Min
                  </label>
                  <input
                    id="q-min"
                    type="number"
                    step="any"
                    value={draft.numeric_min ?? ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        numeric_min: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                  />
                </div>
                <div>
                  <label htmlFor="q-max" className="block text-sm text-[#B3BDB8] mb-1">
                    Slider Max
                  </label>
                  <input
                    id="q-max"
                    type="number"
                    step="any"
                    value={draft.numeric_max ?? ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        numeric_max: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                  />
                </div>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="q-reveal" className="block text-sm text-[#B3BDB8] mb-1">
                  Reveal Fun Fact (shown on reveal)
                </label>
                <input
                  id="q-reveal"
                  value={draft.reveal_detail ?? ''}
                  onChange={(e) => setDraft({ ...draft, reveal_detail: e.target.value })}
                  className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                />
              </div>
              <div className="flex flex-col justify-end gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#3D474F] bg-[#1D2226] px-4 py-2 text-sm font-semibold hover:border-[#1ED760]"
                  >
                    <Music className="h-4 w-4 text-[#1ED760]" aria-hidden="true" />
                    {draft.track
                      ? `Track: ${draft.track.name}${draft.track.artist ? ` — ${draft.track.artist}` : ''}`
                      : 'Attach Spotify Track'}
                  </button>
                  {draft.track && (
                    <button
                      type="button"
                      onClick={() => {
                        stopTrackPreview();
                        setDraft({ ...draft, track: null });
                      }}
                      className="text-sm text-[#E84545] hover:underline"
                    >
                      Remove track
                    </button>
                  )}
                </div>
                <label className="inline-flex items-center gap-2 text-sm text-[#B3BDB8]">
                  <input
                    type="checkbox"
                    checked={draft.spoiler_shield}
                    onChange={(e) => setDraft({ ...draft, spoiler_shield: e.target.checked })}
                    className="h-4 w-4 accent-[#1ED760]"
                  />
                  Enable Spoiler Shield (mask track title/artist/art until reveal)
                </label>
                <label className="inline-flex items-center gap-2 text-sm text-[#F5B82E]">
                  <input
                    type="checkbox"
                    checked={(draft.points_multiplier ?? 1) >= 2}
                    onChange={(e) =>
                      setDraft({ ...draft, points_multiplier: e.target.checked ? 2 : 1 })
                    }
                    className="h-4 w-4 accent-[#F5B82E]"
                  />
                  2× Boss Round Points (doubles base &amp; speed bonus points)
                </label>
                {draft.profile_dossier && (
                  <div className="rounded-lg bg-[#0B0D0E] px-3 py-2 text-xs text-[#B3BDB8]">
                    <span className="font-semibold text-[#F5B82E]">
                      Mystery Profile clues preserved ({draft.profile_dossier.clues.length}):
                    </span>{' '}
                    {draft.profile_dossier.clues
                      .map((c) => `S${c.stage} ${c.label}: ${c.value}`)
                      .join(' · ')}
                  </div>
                )}
              </div>
            </div>

            {draft.track &&
              (() => {
                const startSec = Math.floor(draft.track.start_ms / 1000);
                const spotifyConnected = Boolean(auth?.host?.spotify_connected);
                const isPreviewActive = Boolean(
                  previewMeta &&
                    previewMeta.uri === draft.track.uri &&
                    (spotifyConnected ? !spotify.isPaused : !previewPlayer.isPaused)
                );
                const offsetChanged =
                  spotifyConnected && isPreviewActive && previewMeta?.startMs !== draft.track.start_ms;
                const nonSpotifyPreviewMsg = previewError || previewPlayer.error;
                const showPreviewFallback = spotifyConnected
                  ? spotify.status === 'non_premium' ||
                    spotify.status === 'error' ||
                    (!isPreviewActive &&
                      (Boolean(spotify.playbackError) ||
                        spotify.statusMessage.startsWith('Could not start')))
                  : Boolean(nonSpotifyPreviewMsg) || !isPreviewActive;

                return (
                  <div className="rounded-xl border border-[#2A3137] bg-[#0B0D0E] p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <label htmlFor="q-track-start" className="text-[#B3BDB8]">
                          Cue start (sec):
                        </label>
                        <input
                          id="q-track-start"
                          type="number"
                          min={0}
                          max={600}
                          value={startSec}
                          onChange={(e) => {
                            const sec = clampCueSeconds(Number(e.target.value));
                            setDraft({
                              ...draft,
                              track: draft.track ? { ...draft.track, start_ms: sec * 1000 } : null,
                            });
                          }}
                          className="tabular-nums-mono w-20 rounded-lg border border-[#3D474F] bg-[#14171A] px-2.5 py-1.5 text-sm text-[#F5F7F5]"
                        />
                        <div className="flex items-center gap-1">
                          {CUE_OFFSET_PRESETS_SEC.map((sec) => (
                            <button
                              key={sec}
                              type="button"
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  track: draft.track
                                    ? { ...draft.track, start_ms: sec * 1000 }
                                    : null,
                                })
                              }
                              className={`tabular-nums-mono rounded-md border px-2 py-1 text-xs font-semibold ${
                                startSec === sec
                                  ? 'border-[#1ED760] bg-[#1ED760]/15 text-[#1ED760]'
                                  : 'border-[#3D474F] bg-[#14171A] text-[#B3BDB8] hover:border-[#1ED760] hover:text-[#F5F7F5]'
                              }`}
                            >
                              {sec}s
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {isPreviewActive && !offsetChanged ? (
                          <button
                            type="button"
                            onClick={stopTrackPreview}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E84545] bg-[#E84545]/15 px-3 py-1.5 text-sm font-semibold text-[#F5F7F5] hover:bg-[#E84545]/25"
                          >
                            <Square className="h-3.5 w-3.5" aria-hidden="true" />
                            Stop Preview
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={handlePlayTrackPreview}
                              disabled={previewBusy}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1ED760] bg-[#1D2226] px-3 py-1.5 text-sm font-semibold text-[#1ED760] hover:bg-[#1ED760] hover:text-[#071A0D] disabled:opacity-40"
                            >
                              <Play className="h-3.5 w-3.5" aria-hidden="true" />
                              {previewBusy
                                ? spotifyConnected
                                  ? 'Connecting...'
                                  : 'Loading preview...'
                                : offsetChanged
                                  ? `Play Preview (${startSec}s)`
                                  : 'Play Preview'}
                            </button>
                            {isPreviewActive && (
                              <button
                                type="button"
                                onClick={stopTrackPreview}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#3D474F] px-2.5 py-1.5 text-xs font-semibold text-[#B3BDB8] hover:border-[#E84545] hover:text-[#F5F7F5]"
                              >
                                <Square className="h-3 w-3" aria-hidden="true" />
                                Stop
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {showPreviewFallback ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#B3BDB8]">
                        <span className={nonSpotifyPreviewMsg ? 'text-[#F5B82E]' : undefined}>
                          {!spotifyConnected
                            ? nonSpotifyPreviewMsg ||
                              'Play a 30s in-browser preview clip, or open the full track in Spotify.'
                            : spotify.playbackError ||
                              spotify.statusMessage ||
                              'In-browser Spotify playback unavailable. Use Open in Spotify.'}
                        </span>
                        <a
                          href={spotifyOpenLink(draft.track)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-[#1ED760] hover:underline"
                        >
                          Open in Spotify
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      </div>
                    ) : isPreviewActive ? (
                      <p className="text-xs text-[#1ED760]">
                        {spotifyConnected
                          ? `Playing preview from ${Math.floor((previewMeta?.startMs ?? 0) / 1000)}s`
                          : 'Playing 30s audio preview clip'}
                      </p>
                    ) : null}
                  </div>
                );
              })()}

            <div className="flex gap-3">
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#1ED760] px-5 py-2.5 text-sm font-bold text-[#071A0D] hover:bg-[#19C255]"
              >
                Save Question
              </button>
              <button
                type="button"
                onClick={closeQuestionEditor}
                disabled={busy}
                className="rounded-lg border border-[#3D474F] px-4 py-2.5 text-sm font-semibold text-[#B3BDB8]"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {pickerOpen && draft && (
        <SpotifyTrackPicker
          spotifyConnected={Boolean(auth?.host?.spotify_connected)}
          spotifyCatalogAvailable={Boolean(
            auth?.host?.spotify_catalog_available ?? auth?.spotify_catalog_available
          )}
          initialTrack={draft.track}
          initialQuery={!draft.track ? (extractExpectedSong(draft) ?? '') : ''}
          onSelect={(track: TrackRef) => {
            stopTrackPreview();
            setDraft({
              ...draft,
              track,
              subtitle: maskSpoilerSubtitle(draft.subtitle, draft.spoiler_shield),
            });
            setPickerOpen(false);
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}

      <CopySubmissionsModal
        open={copyModalOpen}
        targetQuizId={quiz.id}
        targetSubmissions={realSubmissions}
        otherQuizzes={otherQuizzes}
        onClose={() => setCopyModalOpen(false)}
        onCopied={handleSubmissionsCopied}
      />

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={
          pendingAction?.kind === 'purge'
            ? `Purge all ${submissions.length} ${submissions.length === 1 ? 'submission' : 'submissions'}?`
            : pendingAction?.kind === 'delete_submission'
              ? `Remove ${pendingAction.submission.nickname}'s submission?`
              : pendingAction?.kind === 'delete_question'
                ? 'Delete this question?'
                : ''
        }
        description={
          pendingAction?.kind === 'purge'
            ? 'All collected contestant Wrapped data for this quiz will be permanently deleted from the database. This action cannot be undone.'
            : pendingAction?.kind === 'delete_submission'
              ? 'This permanently deletes their Wrapped entry from the database.'
              : pendingAction?.kind === 'delete_question'
                ? 'This permanently removes the question from your quiz deck.'
                : ''
        }
        detail={
          pendingAction?.kind === 'delete_question' ? pendingAction.question.prompt : undefined
        }
        confirmPhrase={pendingAction?.kind === 'purge' ? 'PURGE' : undefined}
        confirmLabel={
          pendingAction?.kind === 'purge'
            ? 'Purge All Submissions'
            : pendingAction?.kind === 'delete_submission'
              ? 'Remove Submission'
              : 'Delete Question'
        }
        busy={confirmBusy}
        onConfirm={handleConfirmDestructiveAction}
        onCancel={() => setPendingAction(null)}
      />

      <QuizStudioTour
        open={tourActive}
        stepIndex={tourState.stepIndex}
        step={activeTourStep}
        onNext={handleNextTourStep}
        onPrev={handlePrevTourStep}
        onJump={handleJumpTourStep}
        onExit={handleExitTour}
      />
    </div>
  );
}
