import type { GamePhase, ProfileClue } from '../types/models';

export const TOTAL_CLUE_STAGES = 3;

export interface ClueStageParams {
  phase: GamePhase;
  timerEnabled: boolean;
  timerSeconds: number;
  startedAtMs: number | null;
  nowMs: number;
  manualStage?: number | null;
}

export function clampClueStage(stage: number): 1 | 2 | 3 {
  if (stage >= 3) return 3;
  if (stage <= 1) return 1;
  return 2;
}

export function computeUnlockedClueStage({
  phase,
  timerEnabled,
  timerSeconds,
  startedAtMs,
  nowMs,
  manualStage,
}: ClueStageParams): 1 | 2 | 3 {
  if (phase === 'QUESTION_REVEAL') {
    return 3;
  }
  const manual = clampClueStage(manualStage ?? 1);
  if (!timerEnabled || startedAtMs === null || timerSeconds <= 0) {
    return manual;
  }
  const elapsedMs = Math.max(0, nowMs - startedAtMs);
  const ratio = elapsedMs / (timerSeconds * 1000);
  const timerStage: 1 | 2 | 3 = ratio >= 2 / 3 ? 3 : ratio >= 1 / 3 ? 2 : 1;
  return clampClueStage(Math.max(timerStage, manual));
}

export function getUnlockedClues(
  clues: readonly ProfileClue[],
  unlockedStage: number
): ProfileClue[] {
  const stage = clampClueStage(unlockedStage);
  return clues.filter((clue) => clue.stage <= stage);
}

export function getClueStageLabel(stage: 1 | 2 | 3): string {
  if (stage === 1) return 'Hard · Early Lock Bonus';
  if (stage === 2) return 'Medium · More Clues';
  return 'Easy · Final Clues';
}
