export const DEFAULT_SUBMISSIONS_SPOILER_SHIELD = true;

export interface SubmissionInspectState {
  shielded: boolean;
  expandedSubIds: Record<string, boolean>;
  editingSubId: string | null;
}

export function createInitialSubmissionInspectState(): SubmissionInspectState {
  return {
    shielded: DEFAULT_SUBMISSIONS_SPOILER_SHIELD,
    expandedSubIds: {},
    editingSubId: null,
  };
}

export function setSubmissionSpoilerShield(
  state: SubmissionInspectState,
  shielded: boolean
): SubmissionInspectState {
  if (shielded) {
    return {
      shielded: true,
      expandedSubIds: {},
      editingSubId: null,
    };
  }
  return {
    ...state,
    shielded: false,
  };
}

export function toggleSubmissionRowExpanded(
  state: SubmissionInspectState,
  submissionId: string
): SubmissionInspectState {
  if (state.shielded) return state;
  const nextOpen = !state.expandedSubIds[submissionId];
  return {
    ...state,
    expandedSubIds: { ...state.expandedSubIds, [submissionId]: nextOpen },
    editingSubId: !nextOpen && state.editingSubId === submissionId ? null : state.editingSubId,
  };
}

export function openSubmissionForEdit(
  state: SubmissionInspectState,
  submissionId: string
): SubmissionInspectState {
  return {
    shielded: false,
    expandedSubIds: { ...state.expandedSubIds, [submissionId]: true },
    editingSubId: submissionId,
  };
}

export function removeSubmissionFromInspectState(
  state: SubmissionInspectState,
  submissionId: string
): SubmissionInspectState {
  if (!(submissionId in state.expandedSubIds) && state.editingSubId !== submissionId) {
    return state;
  }
  const nextExpanded = { ...state.expandedSubIds };
  delete nextExpanded[submissionId];
  return {
    ...state,
    expandedSubIds: nextExpanded,
    editingSubId: state.editingSubId === submissionId ? null : state.editingSubId,
  };
}

export function getSubmissionsHelperText(shielded: boolean): string {
  return shielded
    ? 'Wrapped stats are hidden so you can play along. Toggle Spoiler Shield off to inspect or edit individual fields.'
    : 'Click any row to inspect all 17 fields or fix typos before generating questions.';
}
