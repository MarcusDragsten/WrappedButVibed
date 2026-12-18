import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Disc3, Radio, Users } from 'lucide-react';

export function HomePage() {
  const [pin, setPin] = useState('');
  const navigate = useNavigate();

  function handleJoin(e: FormEvent) {
    e.preventDefault();
    const clean = pin.trim().toUpperCase();
    if (clean.length >= 4) {
      navigate(`/join/${clean}`);
    }
  }

  return (
    <div className="min-h-screen bg-[#0B0D0E] text-[#F5F7F5]">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6 border-b border-[#2A3137]">
        <div className="flex items-center gap-3">
          <Disc3 className="h-7 w-7 text-[#1ED760]" aria-hidden="true" />
          <span className="font-[family-name:var(--font-display)] text-xl font-bold tracking-tight">
            WrappedButVibed
          </span>
        </div>
        <nav className="flex items-center gap-6 text-sm font-medium">
          <Link to="/join" className="text-[#B3BDB8] hover:text-[#F5F7F5]">
            Join a game
          </Link>
          <Link
            to="/host"
            className="rounded-full bg-[#1ED760] px-5 py-2.5 text-sm font-semibold text-[#071A0D] hover:bg-[#19C255]"
          >
            Host Studio
          </Link>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-16 md:py-24">
        <div className="grid gap-12 lg:grid-cols-12 lg:items-start">
          <section className="lg:col-span-7 space-y-6">
            <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl lg:text-6xl">
              Your group&apos;s Spotify Wrapped 2026, live on the big screen.
            </h1>
            <p className="max-w-[60ch] text-lg text-[#B3BDB8]">
              Collect Top 5 tracks, Listening Age, Sound Status, and Trading Card Listening
              Power from friends or colleagues. Generate mystery audio rounds, spin tracks in the
              browser with a Spoiler Shield, and let everyone play from their phones with a room PIN.
            </p>

            <div className="grid gap-6 pt-4 sm:grid-cols-2 border-t border-[#2A3137]">
              <div className="space-y-2 pt-2">
                <div className="flex items-center gap-2 text-[#1ED760]">
                  <Radio className="h-5 w-5" aria-hidden="true" />
                  <h2 className="text-lg font-bold text-[#F5F7F5]">Big Screen Broadcast</h2>
                </div>
                <p className="text-sm text-[#B3BDB8]">
                  Spotify Web Playback SDK with Spoiler Shield masking during mystery songs, QR
                  lobby, animated answer charts, and final podium.
                </p>
              </div>
              <div className="space-y-2 pt-2">
                <div className="flex items-center gap-2 text-[#FF6B2B]">
                  <Users className="h-5 w-5" aria-hidden="true" />
                  <h2 className="text-lg font-bold text-[#F5F7F5]">Nickname-Only Players</h2>
                </div>
                <p className="text-sm text-[#B3BDB8]">
                  Contestants scan the room QR or enter the 6-letter PIN. No Spotify login or
                  account needed to play, and Wrapped data stays off GitHub.
                </p>
              </div>
            </div>
          </section>

          <section className="lg:col-span-5 space-y-6">
            <form
              onSubmit={handleJoin}
              className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-6 space-y-5"
            >
              <h2 className="text-2xl font-bold">Join a live game</h2>
              <p className="text-sm text-[#B3BDB8]">
                Enter the 6-character room PIN shown on the host&apos;s screen.
              </p>
              <div>
                <label htmlFor="home-pin" className="block text-sm font-medium text-[#B3BDB8] mb-2">
                  Game PIN
                </label>
                <input
                  id="home-pin"
                  type="text"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.toUpperCase().slice(0, 6))}
                  placeholder="A7K9P2"
                  maxLength={6}
                  autoComplete="off"
                  className="tabular-nums-mono w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-3.5 text-center text-2xl font-bold tracking-widest text-[#F5F7F5] placeholder:text-[#8B9690] focus:border-[#1ED760] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={pin.trim().length < 4}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#1ED760] px-5 py-3.5 text-base font-bold text-[#071A0D] hover:bg-[#19C255] disabled:opacity-40"
              >
                Enter Room
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </button>
            </form>

            <div className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-6 space-y-4">
              <h2 className="text-xl font-bold">Hosting this year&apos;s quiz?</h2>
              <p className="text-sm text-[#B3BDB8]">
                Build a quiz from a shareable Wrapped 2026 form or import a Microsoft Forms CSV/Excel
                sheet, link your Spotify playlists, and present live.
              </p>
              <Link
                to="/host"
                className="inline-flex items-center gap-2 rounded-lg border border-[#3D474F] bg-[#1D2226] px-5 py-3 text-sm font-semibold text-[#F5F7F5] hover:border-[#1ED760]"
              >
                Open Host Studio
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </section>
        </div>
      </main>

      <footer className="mx-auto flex max-w-6xl items-center justify-between border-t border-[#2A3137] px-6 py-6 text-xs text-[#8B9690]">
        <span>WrappedButVibed — Spotify Wrapped quiz host</span>
        <Link to="/privacy" className="underline underline-offset-4 hover:text-[#F5F7F5]">
          Privacy
        </Link>
      </footer>
    </div>
  );
}
