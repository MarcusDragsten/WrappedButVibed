import type {
  AuthState,
  ImportPreview,
  Question,
  Quiz,
  ScoringConfig,
  SpotifyPlaylist,
  Submission,
  TrackRef,
} from '../types/models';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
  });
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (typeof body.detail === 'string') detail = body.detail;
    } catch {
      // keep fallback detail
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

const jsonHeaders = { 'Content-Type': 'application/json' };

export const api = {
  getAuthMe: () => request<AuthState>('/api/auth/me'),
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
  deleteSubmission: (quizId: string, subId: string) =>
    request<{ ok: boolean }>(`/api/quizzes/${quizId}/submissions/${subId}`, {
      method: 'DELETE',
    }),
  purgeSubmissions: (quizId: string) =>
    request<{ deleted: number }>(`/api/quizzes/${quizId}/submissions`, {
      method: 'DELETE',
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
    opts: { max_questions: number; replace_existing: boolean; playlist_id?: string | null }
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

  getIntakeInfo: (token: string) =>
    request<{
      quiz_title: string;
      submissions_open: boolean;
      sound_status_choices: string[];
    }>(`/api/intake/${token}`),
  submitIntake: (token: string, payload: Record<string, unknown>) =>
    request<{ id: string; nickname: string }>(`/api/intake/${token}`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(payload),
    }),

  listPlaylists: () => request<SpotifyPlaylist[]>('/api/spotify/playlists'),
  getPlaylistItems: (playlistId: string) =>
    request<TrackRef[]>(`/api/spotify/playlists/${playlistId}/items`),
  searchTracks: (q: string) =>
    request<TrackRef[]>(`/api/spotify/search?q=${encodeURIComponent(q)}&limit=10`),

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
  joinGame: (pin: string, nickname: string, reconnect_token?: string | null) =>
    request<{ pin: string; player_id: string; nickname: string; reconnect_token: string }>(
      `/api/games/${encodeURIComponent(pin.toUpperCase())}/join`,
      {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ nickname, reconnect_token: reconnect_token ?? null }),
      }
    ),
};

export function wsUrl(path: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${path}`;
}
