import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Disc3, LogOut, Play, Plus, Settings, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { ConfirmDialog } from '../components/ConfirmDialog';
import type { AuthState, Quiz } from '../types/models';

export function HostDashboardPage() {
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [accountMode, setAccountMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [accountDisplayName, setAccountDisplayName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [displayName, setDisplayName] = useState('Quiz Host');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [quizToDelete, setQuizToDelete] = useState<Quiz | null>(null);
  const [deletingQuiz, setDeletingQuiz] = useState(false);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const authError = searchParams.get('auth_error');

  async function refresh() {
    const me = await api.getAuthMe();
    setAuth(me);
    if (me.authenticated) {
      const list = await api.listQuizzes();
      setQuizzes(list);
    }
  }

  useEffect(() => {
    refresh().catch((err: Error) => setError(err.message));
  }, []);

  async function handleAccountSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (accountMode === 'register') {
        await api.registerHost({
          username: username.trim(),
          password,
          display_name: accountDisplayName.trim(),
          invite_code: auth?.signup_invite_required ? inviteCode.trim() : undefined,
        });
      } else {
        await api.loginHost({
          username: username.trim(),
          password,
        });
      }
      setPassword('');
      setInviteCode('');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDevLogin(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api.devLogin(passphrase, displayName);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateQuiz(e: FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setError('');
    setBusy(true);
    try {
      const q = await api.createQuiz(newTitle.trim());
      setNewTitle('');
      navigate(`/host/quizzes/${q.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create quiz.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDeleteQuiz() {
    if (!quizToDelete) return;
    setError('');
    setDeletingQuiz(true);
    try {
      await api.deleteQuiz(quizToDelete.id);
      setQuizzes((prev) => prev.filter((q) => q.id !== quizToDelete.id));
      setQuizToDelete(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
      setQuizToDelete(null);
    } finally {
      setDeletingQuiz(false);
    }
  }

  async function handleLaunch(quizId: string) {
    setError('');
    try {
      const game = await api.createGame(quizId);
      sessionStorage.setItem(`wbv_host_${game.pin}`, game.host_token);
      navigate(`/host/game/${game.pin}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not launch game.');
    }
  }

  async function handleLogout() {
    await api.logout();
    setQuizzes([]);
    await refresh();
  }

  async function handleConfirmDeleteAccount() {
    setError('');
    setDeletingAccount(true);
    try {
      await api.deleteHostAccount();
      setDeleteAccountOpen(false);
      setQuizzes([]);
      setUsername('');
      setPassword('');
      setAccountDisplayName('');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete account.');
      setDeleteAccountOpen(false);
    } finally {
      setDeletingAccount(false);
    }
  }

  if (!auth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B0D0E] text-[#B3BDB8]">
        Loading Host Studio...
      </div>
    );
  }

  if (!auth.authenticated) {
    return (
      <div className="min-h-screen bg-[#0B0D0E] px-6 py-16">
        <div className="mx-auto max-w-md space-y-8">
          <div className="space-y-2">
            <Link to="/" className="inline-flex items-center gap-2 text-[#1ED760]">
              <Disc3 className="h-6 w-6" aria-hidden="true" />
              <span className="font-[family-name:var(--font-display)] text-lg font-bold text-[#F5F7F5]">
                WrappedButVibed
              </span>
            </Link>
            <h1 className="text-3xl font-extrabold">Host Studio Login</h1>
            <p className="text-sm text-[#B3BDB8]">
              Only the host signs in. Contestants never log into Spotify.
            </p>
          </div>

          {(authError || error) && (
            <div
              role="alert"
              className="rounded-lg border border-[#E84545] bg-[#14171A] p-4 text-sm text-[#E84545]"
            >
              {error || `Spotify sign-in error: ${authError}`}
            </div>
          )}

          <form
            onSubmit={handleAccountSubmit}
            className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl font-bold">Host Account</h2>
              <div
                role="tablist"
                aria-label="Host account mode"
                className="inline-flex rounded-lg border border-[#2A3137] bg-[#0B0D0E] p-0.5 text-xs font-semibold"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={accountMode === 'login'}
                  onClick={() => {
                    setAccountMode('login');
                    setError('');
                  }}
                  className={`rounded-md px-3 py-1.5 transition-colors ${
                    accountMode === 'login'
                      ? 'bg-[#1ED760] text-[#071A0D]'
                      : 'text-[#B3BDB8] hover:text-[#F5F7F5]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={accountMode === 'register'}
                  onClick={() => {
                    setAccountMode('register');
                    setError('');
                  }}
                  className={`rounded-md px-3 py-1.5 transition-colors ${
                    accountMode === 'register'
                      ? 'bg-[#1ED760] text-[#071A0D]'
                      : 'text-[#B3BDB8] hover:text-[#F5F7F5]'
                  }`}
                >
                  Create Account
                </button>
              </div>
            </div>
            <p className="text-sm text-[#B3BDB8]">
              {accountMode === 'register'
                ? 'Create a host account to build quizzes, auto-match songs, and spin 30s audio previews — no Spotify login required.'
                : 'Sign in with your WrappedButVibed host account to manage your quizzes and host live.'}
            </p>
            <div>
              <label htmlFor="host-username" className="block text-sm text-[#B3BDB8] mb-1">
                Username
              </label>
              <input
                id="host-username"
                required
                minLength={3}
                maxLength={40}
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. dj.astrid"
                className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
              />
              {accountMode === 'register' && (
                <p className="mt-1 text-xs text-[#8B9690]">
                  Handle only (letters, digits, ., _, -) — no email address is collected.
                </p>
              )}
            </div>
            {accountMode === 'register' && (
              <div>
                <label htmlFor="host-display-name" className="block text-sm text-[#B3BDB8] mb-1">
                  Display Name <span className="text-[#8B9690]">(optional)</span>
                </label>
                <input
                  id="host-display-name"
                  maxLength={60}
                  value={accountDisplayName}
                  onChange={(e) => setAccountDisplayName(e.target.value)}
                  placeholder="Shown in Host Studio"
                  className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                />
              </div>
            )}
            {accountMode === 'register' && auth.signup_invite_required && (
              <div>
                <label htmlFor="host-invite-code" className="block text-sm text-[#B3BDB8] mb-1">
                  Invite Code
                </label>
                <input
                  id="host-invite-code"
                  type="password"
                  required
                  maxLength={128}
                  autoComplete="off"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="Ask the server admin for the host invite code"
                  className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                />
              </div>
            )}
            <div>
              <label htmlFor="host-password" className="block text-sm text-[#B3BDB8] mb-1">
                Password
              </label>
              <input
                id="host-password"
                type="password"
                required
                minLength={accountMode === 'register' ? 8 : 1}
                maxLength={128}
                autoComplete={accountMode === 'register' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={accountMode === 'register' ? 'At least 8 characters' : 'Your password'}
                className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-[#1ED760] px-5 py-3 text-sm font-bold text-[#071A0D] hover:bg-[#19C255] disabled:opacity-50"
            >
              {busy
                ? accountMode === 'register'
                  ? 'Creating Account...'
                  : 'Signing In...'
                : accountMode === 'register'
                  ? 'Create Account & Enter Studio'
                  : 'Sign In'}
            </button>
          </form>

          {auth.spotify_configured && (
            <div className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-6 space-y-4">
              <h2 className="text-xl font-bold">Continue with Spotify</h2>
              <p className="text-sm text-[#B3BDB8]">
                Spotify Premium (Allowlisted Hosts — full in-browser playback &amp; playlist export).
              </p>
              <a
                href="/api/auth/spotify/login"
                className="flex w-full items-center justify-center rounded-lg border border-[#1ED760] bg-[#1D2226] px-5 py-3 text-sm font-bold text-[#1ED760] hover:bg-[#1ED760] hover:text-[#071A0D]"
              >
                Continue with Spotify
              </a>
            </div>
          )}

          {auth.dev_login_enabled && (
            <form
              onSubmit={handleDevLogin}
              className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-6 space-y-4"
            >
              <h2 className="text-xl font-bold">Local Host Passphrase</h2>
              <p className="text-sm text-[#B3BDB8]">
                Run the full studio and live quiz locally without Spotify OAuth credentials (manual
                playback fallback).
              </p>
              <div>
                <label htmlFor="dev-name" className="block text-sm text-[#B3BDB8] mb-1">
                  Host Display Name
                </label>
                <input
                  id="dev-name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2.5 text-sm text-[#F5F7F5]"
                />
              </div>
              <div>
                <label htmlFor="dev-pass" className="block text-sm text-[#B3BDB8] mb-1">
                  Passphrase
                </label>
                <input
                  id="dev-pass"
                  type="password"
                  required
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="Default local: wrapped2026"
                  className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2.5 text-sm text-[#F5F7F5]"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-[#1D2226] border border-[#3D474F] px-5 py-3 text-sm font-bold text-[#F5F7F5] hover:border-[#1ED760]"
              >
                {busy ? 'Signing in...' : 'Enter Host Studio'}
              </button>
            </form>
          )}

          <footer className="pt-2 text-center text-xs text-[#8B9690]">
            <Link to="/privacy" className="underline underline-offset-4 hover:text-[#F5F7F5]">
              Privacy Notice
            </Link>{' '}
            — see what data is stored and how to delete it.
          </footer>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0D0E] text-[#F5F7F5]">
      <header className="border-b border-[#2A3137] bg-[#14171A]">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link to="/" className="flex items-center gap-2.5">
            <Disc3 className="h-6 w-6 text-[#1ED760]" aria-hidden="true" />
            <span className="font-[family-name:var(--font-display)] text-lg font-bold">
              WrappedButVibed Studio
            </span>
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <span className="font-medium text-[#F5F7F5]">{auth.host?.display_name}</span>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                auth.host?.spotify_connected
                  ? 'border-[#1ED760]/40 bg-[#1ED760]/12 text-[#1ED760]'
                  : auth.host?.auth_mode === 'account'
                    ? 'border-[#3D474F] bg-[#1D2226] text-[#F5F7F5]'
                    : 'border-[#2A3137] bg-[#0B0D0E] text-[#B3BDB8]'
              }`}
            >
              {auth.host?.spotify_connected
                ? 'Spotify Connected'
                : auth.host?.auth_mode === 'account'
                  ? 'Host Account'
                  : 'Local Mode'}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#3D474F] px-3 py-1.5 text-sm text-[#B3BDB8] hover:text-[#F5F7F5]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Log out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-10 space-y-10">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-3xl font-extrabold">Your Wrapped Quizzes</h1>
            <p className="mt-1 text-sm text-[#B3BDB8]">
              Create a quiz, collect Wrapped 2026 stats, generate questions, and run live on a big
              screen.
            </p>
          </div>
          <form onSubmit={handleCreateQuiz} className="flex gap-2">
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Friday Team Wrapped 2026"
              aria-label="New quiz title"
              className="w-64 rounded-lg border border-[#3D474F] bg-[#14171A] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || !newTitle.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1ED760] px-4 py-2.5 text-sm font-bold text-[#071A0D] hover:bg-[#19C255] disabled:opacity-40"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New Quiz
            </button>
          </form>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-[#E84545] bg-[#14171A] p-4 text-sm text-[#E84545]"
          >
            {error}
          </div>
        )}

        {quizzes.length === 0 ? (
          <div className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-10 text-center space-y-2">
            <h2 className="text-xl font-bold">No quizzes yet</h2>
            <p className="text-sm text-[#B3BDB8]">
              Enter a title above to create your first Spotify Wrapped 2026 quiz.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#2A3137] rounded-2xl border border-[#2A3137] bg-[#14171A]">
            {quizzes.map((q) => (
              <div
                key={q.id}
                className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <h2 className="text-xl font-bold">{q.title}</h2>
                  <p className="text-sm text-[#B3BDB8]">
                    Intake: {q.submissions_open ? 'Open' : 'Closed'} · Timer:{' '}
                    {q.scoring.timer_enabled ? `${q.scoring.default_timer_seconds}s` : 'Off'} ·
                    Speed bonus: {q.scoring.speed_bonus_enabled ? 'On' : 'Off'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    to={`/host/quizzes/${q.id}`}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#3D474F] bg-[#1D2226] px-4 py-2.5 text-sm font-semibold text-[#F5F7F5] hover:border-[#1ED760]"
                  >
                    <Settings className="h-4 w-4" aria-hidden="true" />
                    Open Studio
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleLaunch(q.id)}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#1ED760] px-4 py-2.5 text-sm font-bold text-[#071A0D] hover:bg-[#19C255]"
                  >
                    <Play className="h-4 w-4" aria-hidden="true" />
                    Host Live
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuizToDelete(q)}
                    aria-label={`Delete ${q.title}`}
                    className="rounded-lg border border-[#2A3137] p-2.5 text-[#8B9690] hover:border-[#E84545] hover:text-[#E84545]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-[#2A3137] pt-6 text-xs text-[#8B9690]">
          <Link to="/privacy" className="underline underline-offset-4 hover:text-[#F5F7F5]">
            Privacy Notice
          </Link>
          {auth.host?.auth_mode === 'account' && (
            <button
              type="button"
              onClick={() => setDeleteAccountOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A3137] px-3 py-1.5 text-xs font-semibold text-[#8B9690] hover:border-[#E84545] hover:text-[#E84545]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Delete Account
            </button>
          )}
        </footer>
      </main>

      <ConfirmDialog
        open={Boolean(quizToDelete)}
        title={quizToDelete ? `Delete "${quizToDelete.title}"?` : ''}
        description="This permanently deletes the quiz, all its submissions, and all its questions. This action cannot be undone."
        confirmPhrase="DELETE"
        confirmLabel="Delete Quiz"
        busy={deletingQuiz}
        onConfirm={handleConfirmDeleteQuiz}
        onCancel={() => setQuizToDelete(null)}
      />

      <ConfirmDialog
        open={deleteAccountOpen}
        title="Delete your Host Account?"
        description="This permanently deletes your host account, all active sessions, all your quizzes, and every collected Wrapped submission. This action cannot be undone."
        confirmPhrase="DELETE"
        confirmLabel="Delete Account"
        busy={deletingAccount}
        onConfirm={handleConfirmDeleteAccount}
        onCancel={() => setDeleteAccountOpen(false)}
      />
    </div>
  );
}
