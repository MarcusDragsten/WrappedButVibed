import { Link } from 'react-router-dom';
import { ArrowLeft, Disc3, Shield } from 'lucide-react';

const DATA_SUMMARY_ROWS = [
  {
    group: 'Host Accounts',
    stored: 'Username handle (no email), optional display name, salted scrypt password hash, 14-day HttpOnly session cookie',
    retention: 'Until you click Delete Account in Host Studio',
  },
  {
    group: 'Spotify Hosts (OAuth)',
    stored: 'Spotify user ID, display name, encrypted OAuth access/refresh tokens',
    retention: 'Session tokens deleted immediately on Log out',
  },
  {
    group: 'Wrapped Submissions',
    stored: 'Contestant nickname and submitted Spotify Wrapped stats',
    retention: 'Until host deletes individual entries, clicks Purge Data, or deletes the quiz/account',
  },
  {
    group: 'Live Game Players',
    stored:
      'Nickname, live scores, answers, and a temporary browser sessionStorage reconnect token',
    retention:
      'Temporarily persisted for reconnect resilience and automatically deleted when the game ends or expires after 24 hours; browser token clears when the tab closes',
  },
];

export function PrivacyPage() {
  return (
    <div className="min-h-screen bg-[#0B0D0E] text-[#F5F7F5]">
      <header className="border-b border-[#2A3137] bg-[#14171A]">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <Link to="/" className="flex items-center gap-2.5">
            <Disc3 className="h-6 w-6 text-[#1ED760]" aria-hidden="true" />
            <span className="font-[family-name:var(--font-display)] text-lg font-bold">
              WrappedButVibed
            </span>
          </Link>
          <div className="flex items-center gap-4 text-sm font-medium">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-[#B3BDB8] hover:text-[#F5F7F5]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Home
            </Link>
            <Link
              to="/host"
              className="rounded-full bg-[#1ED760] px-4 py-2 text-xs font-bold text-[#071A0D] hover:bg-[#19C255]"
            >
              Host Studio
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-12 space-y-10">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#1ED760]/30 bg-[#1ED760]/10 px-3 py-1 text-xs font-semibold text-[#1ED760]">
            <Shield className="h-3.5 w-3.5" aria-hidden="true" />
            Privacy Notice
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
            What WrappedButVibed stores — and what it doesn&apos;t
          </h1>
          <p className="max-w-[65ch] text-sm leading-relaxed text-[#B3BDB8]">
            WrappedButVibed is built to run group Spotify Wrapped quizzes with minimal data. We do
            not collect email addresses, run analytics, show ads, or use third-party tracking
            cookies.
          </p>
        </div>

        <section aria-labelledby="summary-heading" className="space-y-3">
          <h2 id="summary-heading" className="text-xl font-bold">
            Data at a glance
          </h2>
          <div className="overflow-x-auto rounded-2xl border border-[#2A3137] bg-[#14171A]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#2A3137] text-xs uppercase tracking-wider text-[#8B9690]">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Who</th>
                  <th className="px-5 py-3.5 font-semibold">What is stored</th>
                  <th className="px-5 py-3.5 font-semibold">How long</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2A3137]">
                {DATA_SUMMARY_ROWS.map((row) => (
                  <tr key={row.group} className="align-top">
                    <td className="px-5 py-4 font-semibold text-[#F5F7F5] whitespace-nowrap">
                      {row.group}
                    </td>
                    <td className="px-5 py-4 text-[#B3BDB8]">{row.stored}</td>
                    <td className="px-5 py-4 text-[#B3BDB8]">{row.retention}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="grid gap-6 md:grid-cols-2">
          <section className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-6 space-y-2.5">
            <h2 className="text-lg font-bold">Host Accounts</h2>
            <p className="text-sm leading-relaxed text-[#B3BDB8]">
              When you create a host account, we store only your chosen username handle (no email
              address), an optional display name, and a salted <code className="text-[#F5F7F5]">scrypt</code>{' '}
              password hash. Signing in sets a single 14-day <code className="text-[#F5F7F5]">HttpOnly</code>{' '}
              session cookie (<code className="text-[#F5F7F5]">wbv_session</code>).
            </p>
            <p className="text-sm leading-relaxed text-[#B3BDB8]">
              You can permanently remove your account at any time using{' '}
              <strong className="text-[#F5F7F5]">Delete Account</strong> in Host Studio, which
              deletes your account, active sessions, quizzes, questions, and all collected
              submissions.
            </p>
          </section>

          <section className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-6 space-y-2.5">
            <h2 className="text-lg font-bold">Spotify Hosts (OAuth)</h2>
            <p className="text-sm leading-relaxed text-[#B3BDB8]">
              Hosts who sign in with Spotify store their Spotify user ID, display name, and
              encrypted OAuth tokens so WrappedButVibed can import playlists, export Team Wrapped
              playlists, and play full tracks in the browser via the Spotify Web Playback SDK.
            </p>
            <p className="text-sm leading-relaxed text-[#B3BDB8]">
              Stored session tokens are deleted immediately when you click{' '}
              <strong className="text-[#F5F7F5]">Log out</strong>.
            </p>
          </section>

          <section className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-6 space-y-2.5">
            <h2 className="text-lg font-bold">Wrapped Submissions</h2>
            <p className="text-sm leading-relaxed text-[#B3BDB8]">
              Contestant nicknames and submitted Wrapped stats (via the intake form or CSV/Excel
              import) are stored privately in the application database and are never committed to
              GitHub.
            </p>
            <p className="text-sm leading-relaxed text-[#B3BDB8]">
              Submissions are visible only to the quiz host, and in aggregated form on Team Wrapped
              only if the host explicitly turns on a share link. Hosts can delete individual entries
              or wipe everything with <strong className="text-[#F5F7F5]">Purge Data</strong>.
            </p>
          </section>

          <section className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-6 space-y-2.5">
            <h2 className="text-lg font-bold">Live Game Players</h2>
            <p className="text-sm leading-relaxed text-[#B3BDB8]">
              Players join with a room PIN and a nickname — no account or Spotify login is needed.
              A temporary reconnect token is kept in your browser&apos;s{' '}
              <code className="text-[#F5F7F5]">sessionStorage</code> so refreshing your phone
              doesn&apos;t lose your spot.
            </p>
            <p className="text-sm leading-relaxed text-[#B3BDB8]">
              Active game room state (player nicknames, scores, and answers) is temporarily
              persisted for reconnect resilience during a live game and is automatically deleted
              when the game ends or expires after 24 hours.
            </p>
          </section>
        </div>

        <section className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-6 space-y-3">
          <h2 className="text-lg font-bold">External Services &amp; Tracking</h2>
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-[#B3BDB8]">
            <li>
              <strong className="text-[#F5F7F5]">Spotify Web API:</strong> used to match submitted
              song, artist, and album names to catalog tracks, fetch album artwork, and (for
              connected Spotify hosts) handle playback and playlists.
            </li>
            <li>
              <strong className="text-[#F5F7F5]">Apple iTunes Search API:</strong> used to resolve
              30-second audio preview clips for non-Spotify hosts. Only the song title and artist
              name are sent — never player nicknames or personal data.
            </li>
            <li>
              <strong className="text-[#F5F7F5]">No tracking:</strong> WrappedButVibed uses zero
              analytics scripts, advertising networks, or third-party tracking cookies.
            </li>
          </ul>
        </section>
      </main>
    </div>
  );
}
