import { Crown, Eye, Lock, Music2, Sparkles } from 'lucide-react';
import type { ProfileDossier } from '../types/models';
import { getClueStageLabel, TOTAL_CLUE_STAGES } from '../utils/profileClues';

interface MysteryProfileCardProps {
  dossier: ProfileDossier;
  revealed: boolean;
  revealedNickname: string | null;
  unlockedStage: 1 | 2 | 3;
  pointsMultiplier: number;
  timerEnabled: boolean;
  hasTrack: boolean;
  onRevealNextClue?: () => void;
}

export function MysteryProfileCard({
  dossier,
  revealed,
  revealedNickname,
  unlockedStage,
  pointsMultiplier,
  timerEnabled,
  hasTrack,
  onRevealNextClue,
}: MysteryProfileCardProps) {
  const hasMinutesClue = dossier.clues.some(
    (c) => c.label.toLowerCase() === 'minutes listened'
  );
  const showMinutesBadge = dossier.minutes_listened != null && !hasMinutesClue;
  const avatarInitial =
    dossier.avatar_initial ||
    (revealedNickname ? revealedNickname.trim().charAt(0).toUpperCase() : '?');

  return (
    <section
      aria-label={revealed ? 'Revealed Wrapped Profile Dossier' : 'Mystery Wrapped Profile Dossier'}
      className={`rounded-2xl border-2 bg-[#14171A] p-6 lg:p-7 space-y-6 transition-colors ${
        revealed
          ? 'border-[#1ED760] shadow-[0_0_32px_rgba(30,215,96,0.18)]'
          : 'border-[#F5B82E]/60 shadow-[0_0_28px_rgba(245,184,46,0.12)]'
      }`}
    >
      {/* Top Passport Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#2A3137] pb-4">
        <div className="flex flex-wrap items-center gap-3">
          {pointsMultiplier > 1 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F5B82E] px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider text-[#1A1202] shadow-[0_0_18px_rgba(245,184,46,0.35)]">
              <Crown className="h-3.5 w-3.5" aria-hidden="true" />
              {pointsMultiplier}× BOSS ROUND
            </span>
          )}
          <span className="tabular-nums-mono text-xs font-bold uppercase tracking-widest text-[#8B9690]">
            Spotify Wrapped 2026 · {revealed ? 'Unmasked Dossier' : 'Classified Passport'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Clue-stage progress indicator */}
          <div
            className="flex items-center gap-2.5 rounded-lg bg-[#1D2226] px-3.5 py-1.5"
            aria-label={`Clues stage ${unlockedStage} of ${TOTAL_CLUE_STAGES}`}
          >
            <span className="tabular-nums-mono text-xs font-bold text-[#F5B82E]">
              Clues {unlockedStage}/{TOTAL_CLUE_STAGES}
            </span>
            <div className="flex items-center gap-1" aria-hidden="true">
              {[1, 2, 3].map((stage) => (
                <span
                  key={stage}
                  className={`h-2 w-5 rounded-full transition-colors ${
                    stage <= unlockedStage ? 'bg-[#1ED760]' : 'bg-[#2A3137]'
                  }`}
                />
              ))}
            </div>
            {!revealed && (
              <span className="hidden text-xs font-medium text-[#B3BDB8] sm:inline">
                {getClueStageLabel(unlockedStage)}
              </span>
            )}
          </div>

          {!revealed && !timerEnabled && unlockedStage < TOTAL_CLUE_STAGES && onRevealNextClue && (
            <button
              type="button"
              onClick={onRevealNextClue}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5B82E] px-3.5 py-1.5 text-sm font-bold text-[#1A1202] hover:bg-[#e5aa20]"
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
              Reveal Next Clue
            </button>
          )}
        </div>
      </div>

      {/* Identity Row: Blurred ID Card -> Dramatic Unblur on Reveal */}
      <div className="flex flex-wrap items-center justify-between gap-5">
        <div className="flex items-center gap-5">
          <div
            className={`flex h-20 w-20 shrink-0 items-center justify-center rounded-full text-3xl font-extrabold transition-all ${
              revealed
                ? 'dossier-unblur bg-[#1ED760] text-[#071A0D] shadow-[0_0_24px_rgba(30,215,96,0.35)]'
                : 'border-2 border-[#F5B82E]/50 bg-[#1D2226] text-[#F5B82E]'
            }`}
            aria-hidden="true"
          >
            {revealed ? avatarInitial : '?'}
          </div>

          <div className="space-y-1.5">
            {revealed && revealedNickname ? (
              <div className="dossier-unblur space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#1ED760]">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Identity Revealed
                </div>
                <div className="font-[family-name:var(--font-display)] text-4xl font-extrabold leading-none text-[#F5F7F5] lg:text-5xl">
                  {revealedNickname}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <span className="sr-only">Hidden teammate identity</span>
                <div
                  aria-hidden="true"
                  className="flex items-center gap-2 select-none"
                >
                  <span className="h-8 w-44 rounded-lg bg-[#3D474F] blur-[6px] sm:w-56" />
                  <span className="h-8 w-20 rounded-lg bg-[#2A3137] blur-[6px]" />
                </div>
                <p className="text-sm font-medium text-[#B3BDB8]">
                  Mystery Teammate · Watch clues drop &amp; listen to the masked track
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Mini stat & soundtrack badges */}
        <div className="flex flex-wrap items-center gap-2.5">
          {showMinutesBadge && (
            <div className="rounded-xl bg-[#1D2226] px-4 py-2 text-right">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8B9690]">
                2026 Listening
              </div>
              <div className="tabular-nums-mono text-lg font-extrabold text-[#F5F7F5]">
                {dossier.minutes_listened?.toLocaleString()} min
              </div>
            </div>
          )}
          {hasTrack && !revealed && (
            <div className="inline-flex items-center gap-2 rounded-xl bg-[#1D2226] px-3.5 py-2.5 text-xs font-semibold text-[#1ED760]">
              <Music2 className="h-4 w-4" aria-hidden="true" />
              Spoiler-Shielded Track Playing
            </div>
          )}
        </div>
      </div>

      {/* Revealed #1 Artist & #1 Song Spotlight */}
      {revealed && (dossier.top_artist || dossier.top_song) && (
        <div className="dossier-unblur grid gap-3 border-t border-[#2A3137] pt-5 sm:grid-cols-2">
          {dossier.top_artist && (
            <div className="rounded-xl bg-[#1D2226] px-4 py-3.5">
              <div className="text-xs font-bold uppercase tracking-wider text-[#1ED760]">
                #1 Artist of 2026
              </div>
              <div className="mt-1 text-2xl font-extrabold text-[#F5F7F5]">
                {dossier.top_artist}
              </div>
            </div>
          )}
          {dossier.top_song && (
            <div className="rounded-xl bg-[#1D2226] px-4 py-3.5">
              <div className="text-xs font-bold uppercase tracking-wider text-[#1ED760]">
                #1 Song of 2026
              </div>
              <div className="mt-1 text-2xl font-extrabold text-[#F5F7F5]">
                {dossier.top_song}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Progressive Clue Pills */}
      <div className="grid gap-3 border-t border-[#2A3137] pt-5 sm:grid-cols-2 lg:grid-cols-3">
        {dossier.clues.map((clue, idx) => {
          const isUnlocked = revealed || clue.stage <= unlockedStage;
          if (!isUnlocked) {
            return (
              <div
                key={`${clue.label}-${idx}`}
                aria-label={`Locked stage ${clue.stage} clue`}
                className="flex items-center gap-3 rounded-xl bg-[#0B0D0E] px-4 py-3.5 text-[#8B9690]"
              >
                <Lock className="h-4 w-4 shrink-0 text-[#8B9690]" aria-hidden="true" />
                <div>
                  <div className="tabular-nums-mono text-[11px] font-bold uppercase tracking-wider">
                    Stage {clue.stage} Clue
                  </div>
                  <div className="text-sm font-medium text-[#8B9690]">
                    {timerEnabled ? 'Unlocks as timer ticks...' : 'Locked until host reveals'}
                  </div>
                </div>
              </div>
            );
          }

          return (
            <div
              key={`${clue.label}-${idx}`}
              className="clue-drop-in rounded-xl bg-[#1D2226] px-4 py-3.5 space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#8B9690]">
                  {clue.label}
                </span>
                <span className="tabular-nums-mono text-[11px] font-bold text-[#F5B82E]">
                  S{clue.stage}
                </span>
              </div>
              <div className="text-xl font-extrabold leading-snug text-[#F5F7F5] lg:text-2xl">
                {clue.value}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
