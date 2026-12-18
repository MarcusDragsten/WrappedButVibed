import type {
  AuthState,
  CopySubmissionsPayload,
  CopySubmissionsResponse,
  CreateTeamPlaylistResponse,
  ImportPreview,
  Question,
  QuestionMix,
  Quiz,
  ResolveMixtapeResponse,
  ScoringConfig,
  SharedTeamWrappedData,
  SpotifyPlaylist,
  Submission,
  SubmissionAuditReport,
  SubmissionUpdate,
  TeamWrappedData,
  TeamWrappedShareStatus,
  TrackRef,
  UnifySubmissionsPayload,
  UnifySubmissionsResponse,
} from '../types/models';

export class HttpError extends Error {
  status: number;
  needsReconnect: boolean;
  constructor(status: number, message: string, needsReconnect = false) {
    super(message);
    this.status = status;
    this.needsReconnect = needsReconnect;
  }
}

const WAKEUP_RETRY_STATUSES = new Set([502, 503, 504]);
const DEFAULT_WAKEUP_DELAYS_MS = [2000, 4000, 6000, 8000, 10000, 12000, 12000];

export interface WakeupRequestOptions {
  signal?: AbortSignal;
  delaysMs?: number[];
  onWakeupRetry?: () => void;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException
    ? err.name === 'AbortError'
    : err instanceof Error && err.name === 'AbortError';
}

function isTransientWakeupError(err: unknown): boolean {
  if (err instanceof HttpError) return WAKEUP_RETRY_STATUSES.has(err.status);
  return err instanceof TypeError;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
  });
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    let needsReconnect = false;
    try {
      const body = await res.json();
      if (typeof body.detail === 'string') {
        detail = body.detail;
      } else if (Array.isArray(body.detail)) {
        const msgs = body.detail
          .map((d: { msg?: string }) => d.msg)
          .filter((m: unknown): m is string => typeof m === 'string');
        if (msgs.length > 0) detail = msgs.join('; ');
      }
      if (body.needs_reconnect === true) {
        needsReconnect = true;
      }
    } catch {
      // keep fallback detail
    }
    throw new HttpError(res.status, detail, needsReconnect);
  }
  return res.json() as Promise<T>;
}

export async function requestWithWakeupRetry<T>(
  url: string,
  init?: RequestInit,
  opts?: WakeupRequestOptions
): Promise<T> {
  const delays = opts?.delaysMs ?? DEFAULT_WAKEUP_DELAYS_MS;
  const signal = opts?.signal;

  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) {
      throw signal.reason ?? new DOMException('Aborted', 'AbortError');
    }
    try {
      return await request<T>(url, signal ? { ...init, signal } : init);
    } catch (err) {
      if (signal?.aborted || isAbortError(err)) throw err;
      if (!isTransientWakeupError(err)) throw err;
      if (attempt >= delays.length) {
        throw new Error('The server is still waking up. Please try again in a moment.');
      }
      opts?.onWakeupRetry?.();
      await sleep(delays[attempt], signal);
    }
  }
}

const jsonHeaders = { 'Content-Type': 'application/json' };

export const api = {
  getAuthMe: () => request<AuthState>('/api/auth/me'),
  registerHost: (payload: {
    username: string;
    password: string;
    display_name?: string;
    invite_code?: string;
  }) =>
    request<{ host_id: string; username: string; display_name: string }>('/api/auth/register', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(payload),
    }),
  loginHost: (payload: { username: string; password: string }) =>
    request<{ host_id: string; username: string; display_name: string }>('/api/auth/login', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(payload),
    }),
  deleteHostAccount: () => request<{ ok: boolean }>('/api/auth/account', { method: 'DELETE' }),
  devLogin: (passphrase: string, display_name: string) =>
    request<{ display_name: string }>('/api/auth/dev-login', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ passphrase, display_name }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  getSpotifyToken: () => request<{ access_token: string }>('/api/auth/spotify/token'),

  listQuizzes: () => request<Quiz[]>('/api/quizzes'),
  createQuiz: (title: string) =>
    request<Quiz>('/api/quizzes', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ title }),
    }),
  getQuiz: (quizId: string) => request<Quiz>(`/api/quizzes/${quizId}`),
  updateQuiz: (
    quizId: string,
    patch: { title?: string; submissions_open?: boolean; scoring?: ScoringConfig }
  ) =>
    request<Quiz>(`/api/quizzes/${quizId}`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify(patch),
    }),
  deleteQuiz: (quizId: string) =>
    request<{ ok: boolean }>(`/api/quizzes/${quizId}`, { method: 'DELETE' }),

  listSubmissions: (quizId: string) =>
    request<Submission[]>(`/api/quizzes/${quizId}/submissions`),
  getTeamWrapped: (quizId: string) =>
    request<TeamWrappedData>(`/api/quizzes/${quizId}/team-wrapped`),
  enableTeamWrappedShare: (quizId: string) =>
    request<TeamWrappedShareStatus>(`/api/quizzes/${quizId}/team-wrapped/share`, {
      method: 'POST',
    }),
  disableTeamWrappedShare: (quizId: string) =>
    request<TeamWrappedShareStatus>(`/api/quizzes/${quizId}/team-wrapped/share`, {
      method: 'DELETE',
    }),
  getSharedTeamWrapped: (token: string, opts?: WakeupRequestOptions) =>
    requestWithWakeupRetry<SharedTeamWrappedData>(
      `/api/shared/team-wrapped/${encodeURIComponent(token)}`,
      undefined,
      opts
    ),
  resolveTeamMixtape: (quizId: string, submissionIds?: string[]) =>
    request<ResolveMixtapeResponse>(`/api/quizzes/${quizId}/team-wrapped/mixtape/resolve`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(
        submissionIds !== undefined ? { submission_ids: submissionIds } : {}
      ),
    }),
  createTeamPlaylist: (
    quizId: string,
    opts?: { name?: string; description?: string; trackUris?: string[] }
  ) => {
    const body: Record<string, unknown> = {};
    if (opts?.name) body.name = opts.name;
    if (opts?.description) body.description = opts.description;
    if (opts?.trackUris && opts.trackUris.length > 0) body.track_uris = opts.trackUris;
    return request<CreateTeamPlaylistResponse>(`/api/quizzes/${quizId}/team-wrapped/playlist`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(body),
    });
  },
  updateSubmission: (quizId: string, subId: string, payload: SubmissionUpdate) =>
    request<Submission>(`/api/quizzes/${quizId}/submissions/${subId}`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify(payload),
    }),
  deleteSubmission: (quizId: string, subId: string) =>
    request<{ ok: boolean }>(`/api/quizzes/${quizId}/submissions/${subId}`, {
      method: 'DELETE',
    }),
  purgeSubmissions: (quizId: string) =>
    request<{ deleted: number }>(`/api/quizzes/${quizId}/submissions`, {
      method: 'DELETE',
    }),
  auditSubmissions: (
    quizId: string,
    opts?: { verifySpotify?: boolean; submissionIds?: string[] }
  ) => {
    const body: Record<string, unknown> = {};
    if (opts?.verifySpotify !== undefined) body.verify_spotify = opts.verifySpotify;
    if (opts?.submissionIds !== undefined) body.submission_ids = opts.submissionIds;
    return request<SubmissionAuditReport>(`/api/quizzes/${quizId}/submissions/audit`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(body),
    });
  },
  unifySubmissions: (quizId: string, payload: UnifySubmissionsPayload) =>
    request<UnifySubmissionsResponse>(`/api/quizzes/${quizId}/submissions/unify`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(payload),
    }),
  copySubmissions: (quizId: string, payload: CopySubmissionsPayload) =>
    request<CopySubmissionsResponse>(`/api/quizzes/${quizId}/submissions/copy`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(payload),
    }),

  previewImport: (quizId: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<ImportPreview>(`/api/quizzes/${quizId}/import/preview`, {
      method: 'POST',
      body: fd,
    });
  },
  commitImport: (quizId: string, file: File, mapping: Record<string, string>) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('mapping', JSON.stringify(mapping));
    return request<{
      imported_count: number;
      row_errors: { row: number; nickname: string; error: string }[];
    }>(`/api/quizzes/${quizId}/import/commit`, {
      method: 'POST',
      body: fd,
    });
  },

  listQuestions: (quizId: string) =>
    request<Question[]>(`/api/quizzes/${quizId}/questions`),
  generateQuestions: (
    quizId: string,
    opts: {
      max_questions: number;
      replace_existing: boolean;
      playlist_id?: string | null;
      auto_search_spotify?: boolean;
      question_mix?: QuestionMix;
    }
  ) =>
    request<Question[]>(`/api/quizzes/${quizId}/questions/generate`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(opts),
    }),
  addQuestion: (quizId: string, q: Omit<Question, 'id' | 'quiz_id'>) =>
    request<Question>(`/api/quizzes/${quizId}/questions`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(q),
    }),
  updateQuestion: (quizId: string, questionId: string, q: Omit<Question, 'id' | 'quiz_id'>) =>
    request<Question>(`/api/quizzes/${quizId}/questions/${questionId}`, {
      method: 'PUT',
      headers: jsonHeaders,
      body: JSON.stringify(q),
    }),
  deleteQuestion: (quizId: string, questionId: string) =>
    request<{ ok: boolean }>(`/api/quizzes/${quizId}/questions/${questionId}`, {
      method: 'DELETE',
    }),
  reorderQuestions: (quizId: string, ordered_ids: string[]) =>
    request<Question[]>(`/api/quizzes/${quizId}/questions/reorder`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ ordered_ids }),
    }),

  getIntakeInfo: (token: string, opts?: WakeupRequestOptions) =>
    requestWithWakeupRetry<{
      quiz_title: string;
      submissions_open: boolean;
      sound_status_choices: string[];
    }>(`/api/intake/${token}`, undefined, opts),
  submitIntake: (
    token: string,
    payload: Record<string, unknown>,
    opts?: WakeupRequestOptions
  ) =>
    requestWithWakeupRetry<{ id: string; nickname: string }>(
      `/api/intake/${token}`,
      {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify(payload),
      },
      opts
    ),

  listPlaylists: () => request<SpotifyPlaylist[]>('/api/spotify/playlists'),
  getPlaylistItems: (playlistId: string) =>
    request<TrackRef[]>(`/api/spotify/playlists/${playlistId}/items`),
  searchTracks: (q: string) =>
    request<TrackRef[]>(`/api/spotify/search?q=${encodeURIComponent(q)}&limit=10`),
  getAudioPreview: (title: string, artist = '') => {
    const params = new URLSearchParams({ title });
    if (artist.trim()) params.set('artist', artist.trim());
    return request<{ preview_url: string | null }>(`/api/audio/preview?${params.toString()}`);
  },

  createGame: (quizId: string) =>
    request<{ pin: string; host_token: string; quiz_title: string; question_count: number }>(
      '/api/games',
      {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ quiz_id: quizId }),
      }
    ),
  getGameInfo: (pin: string) =>
    request<{ pin: string; quiz_title: string; phase: string; player_count: number }>(
      `/api/games/${encodeURIComponent(pin.toUpperCase())}`
    ),
  getGameQuestionPreview: (pin: string, questionId: string) =>
    request<{ preview_url: string | null }>(
      `/api/games/${encodeURIComponent(pin.toUpperCase())}/questions/${encodeURIComponent(questionId)}/preview`
    ),
  joinGame: (
    pin: string,
    nickname: string,
    reconnect_token?: string | null,
    opts?: WakeupRequestOptions
  ) =>
    requestWithWakeupRetry<{
      pin: string;
      player_id: string;
      nickname: string;
      reconnect_token: string;
    }>(
      `/api/games/${encodeURIComponent(pin.toUpperCase())}/join`,
      {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ nickname, reconnect_token: reconnect_token ?? null }),
      },
      opts
    ),
};

export function wsUrl(path: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${path}`;
}
