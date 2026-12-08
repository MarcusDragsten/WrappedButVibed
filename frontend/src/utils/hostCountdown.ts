import type { GamePhase } from '../types/models';

export const INTRO_COUNTDOWN_START = 3;

export interface IntroCountdownStep {
  nextCountdown: number | null;
  shouldAdvance: boolean;
}

export function isIntroCountdownActive(
  phase: GamePhase | undefined,
  countdown: number | null
): boolean {
  return phase === 'QUESTION_INTRO' && countdown !== null;
}

export function isIntroAdvanceBlocked(
  phase: GamePhase | undefined,
  countdown: number | null,
  pendingStart: boolean
): boolean {
  return phase === 'QUESTION_INTRO' && (countdown !== null || pendingStart);
}

export function shouldScheduleIntroCountdownTimer(
  phase: GamePhase | undefined,
  countdown: number | null
): boolean {
  return phase === 'QUESTION_INTRO' && countdown !== null && countdown > 0;
}

export function stepIntroCountdown(countdown: number | null): IntroCountdownStep {
  if (countdown === null || countdown <= 0) {
    return { nextCountdown: countdown, shouldAdvance: false };
  }
  if (countdown === 1) {
    // Hold at 0 ("GO!") until phase leaves QUESTION_INTRO so the idle prompt never flashes back.
    return { nextCountdown: 0, shouldAdvance: true };
  }
  return { nextCountdown: countdown - 1, shouldAdvance: false };
}

export function getIntroCountdownDisplay(countdown: number): string {
  return countdown > 0 ? String(countdown) : 'GO!';
}

export function getIntroCountdownButtonLabel(countdown: number): string {
  return countdown > 0 ? `Starting in ${countdown}...` : 'Opening...';
}
