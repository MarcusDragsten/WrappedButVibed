export type IntroCountdownCue = 'count-3' | 'count-2' | 'count-1' | 'go';
export type ActiveTimerCue = 'tick' | 'tick-accent' | 'time-up';

export const COUNTDOWN_SFX_MUTED_KEY = 'wbv_countdown_sfx_muted';

type BrowserAudioContextCtor = typeof AudioContext;

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: BrowserAudioContextCtor;
}

let sharedAudioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioContext && sharedAudioContext.state !== 'closed') {
    return sharedAudioContext;
  }
  const AudioCtx =
    window.AudioContext ?? (window as WindowWithWebkitAudio).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    sharedAudioContext = new AudioCtx();
    return sharedAudioContext;
  } catch {
    return null;
  }
}

export function unlockCountdownAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    try {
      void ctx.resume().catch(() => {});
    } catch {
      // Ignore autoplay or environment restrictions so quiz controls never throw.
    }
  }
}

export function getIntroCountdownCue(countdown: number | null): IntroCountdownCue | null {
  if (countdown === 3) return 'count-3';
  if (countdown === 2) return 'count-2';
  if (countdown === 1) return 'count-1';
  if (countdown === 0) return 'go';
  return null;
}

export function getActiveTimerCue(
  secondsLeft: number | null,
  lastPlayedSecond: number | null
): ActiveTimerCue | null {
  if (secondsLeft === null || !Number.isInteger(secondsLeft) || secondsLeft < 0) {
    return null;
  }
  if (secondsLeft === lastPlayedSecond) {
    return null;
  }
  if (secondsLeft === 0) {
    return lastPlayedSecond !== null && lastPlayedSecond > 0 ? 'time-up' : null;
  }
  if (secondsLeft <= 3) {
    return 'tick-accent';
  }
  if (secondsLeft <= 5) {
    return 'tick';
  }
  return null;
}

interface ToneSpec {
  type: OscillatorType;
  startFreq: number;
  endFreq?: number;
  startOffsetSec: number;
  durationSec: number;
  peakGain: number;
  attackSec?: number;
}

function scheduleTone(ctx: AudioContext, baseTime: number, spec: ToneSpec): void {
  const start = baseTime + spec.startOffsetSec;
  const end = start + spec.durationSec;
  const attack = Math.min(spec.attackSec ?? 0.005, spec.durationSec * 0.4);

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = spec.type;
  osc.frequency.setValueAtTime(spec.startFreq, start);
  if (spec.endFreq !== undefined && spec.endFreq !== spec.startFreq) {
    osc.frequency.exponentialRampToValueAtTime(spec.endFreq, end);
  }

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(spec.peakGain, start + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.onended = () => {
    try {
      osc.disconnect();
      gain.disconnect();
    } catch {
      // Ignore disconnect errors on already-closed contexts.
    }
  };

  osc.start(start);
  osc.stop(end + 0.01);
}

function withActiveContext(render: (ctx: AudioContext, now: number) => void): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      const requestedAt = Date.now();
      void ctx
        .resume()
        .then(() => {
          // Drop stale cues if resume waited for a much later user gesture.
          if (ctx.state === 'running' && Date.now() - requestedAt < 250) {
            render(ctx, ctx.currentTime);
          }
        })
        .catch(() => {});
      return;
    }
    render(ctx, ctx.currentTime);
  } catch {
    // Never interrupt gameplay or Spotify playback if Web Audio fails.
  }
}

const INTRO_PITCH_HZ: Record<'count-3' | 'count-2' | 'count-1', number> = {
  'count-3': 440, // A4
  'count-2': 554.37, // C#5
  'count-1': 659.25, // E5
};

export function playIntroCountdownSfx(countdown: number): void {
  const cue = getIntroCountdownCue(countdown);
  if (!cue) return;

  withActiveContext((ctx, now) => {
    if (cue === 'go') {
      // Crisp upbeat stab/chime as voting opens (A5 + E6 shimmer + attack click)
      scheduleTone(ctx, now, {
        type: 'triangle',
        startFreq: 2100,
        endFreq: 880,
        startOffsetSec: 0,
        durationSec: 0.025,
        peakGain: 0.14,
        attackSec: 0.002,
      });
      scheduleTone(ctx, now, {
        type: 'triangle',
        startFreq: 880,
        startOffsetSec: 0,
        durationSec: 0.22,
        peakGain: 0.24,
        attackSec: 0.006,
      });
      scheduleTone(ctx, now, {
        type: 'sine',
        startFreq: 1318.51,
        startOffsetSec: 0.035,
        durationSec: 0.21,
        peakGain: 0.18,
        attackSec: 0.006,
      });
      return;
    }

    const freq = INTRO_PITCH_HZ[cue];
    // Percussive woodblock transient paired with a rising suspense tone
    scheduleTone(ctx, now, {
      type: 'triangle',
      startFreq: freq * 3.4,
      endFreq: freq * 1.15,
      startOffsetSec: 0,
      durationSec: 0.024,
      peakGain: 0.16,
      attackSec: 0.002,
    });
    scheduleTone(ctx, now, {
      type: 'triangle',
      startFreq: freq,
      startOffsetSec: 0,
      durationSec: 0.145,
      peakGain: 0.22,
      attackSec: 0.005,
    });
    scheduleTone(ctx, now, {
      type: 'sine',
      startFreq: freq * 2,
      startOffsetSec: 0,
      durationSec: 0.09,
      peakGain: 0.06,
      attackSec: 0.004,
    });
  });
}

export function playTimerTickSfx(secondsLeft: number): void {
  const cue = getActiveTimerCue(secondsLeft, secondsLeft === 0 ? 1 : null);
  if (!cue) return;

  withActiveContext((ctx, now) => {
    if (cue === 'time-up') {
      // Short crisp double-tone chime when the round clock naturally hits 0
      scheduleTone(ctx, now, {
        type: 'triangle',
        startFreq: 783.99, // G5
        startOffsetSec: 0,
        durationSec: 0.095,
        peakGain: 0.18,
        attackSec: 0.004,
      });
      scheduleTone(ctx, now, {
        type: 'triangle',
        startFreq: 587.33, // D5
        startOffsetSec: 0.105,
        durationSec: 0.15,
        peakGain: 0.18,
        attackSec: 0.005,
      });
      return;
    }

    if (cue === 'tick-accent') {
      // Slightly accented clock tick for 3, 2, 1 without overpowering Spotify
      scheduleTone(ctx, now, {
        type: 'triangle',
        startFreq: 1650,
        endFreq: 780,
        startOffsetSec: 0,
        durationSec: 0.032,
        peakGain: 0.12,
        attackSec: 0.002,
      });
      scheduleTone(ctx, now, {
        type: 'sine',
        startFreq: 1174.66, // D6 subtle ping
        startOffsetSec: 0,
        durationSec: 0.065,
        peakGain: 0.07,
        attackSec: 0.003,
      });
      return;
    }

    // Subtle crisp clock tick for 5, 4
    scheduleTone(ctx, now, {
      type: 'triangle',
      startFreq: 1350,
      endFreq: 680,
      startOffsetSec: 0,
      durationSec: 0.028,
      peakGain: 0.085,
      attackSec: 0.002,
    });
  });
}
