import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  createInitialSubmissionInspectState,
  DEFAULT_SUBMISSIONS_SPOILER_SHIELD,
  getSubmissionsHelperText,
  openSubmissionForEdit,
  removeSubmissionFromInspectState,
  setSubmissionSpoilerShield,
  toggleSubmissionRowExpanded,
} from '../src/utils/submissionSpoilerShield.ts';

test('submissions spoiler shield defaults to ON with no expanded or edited rows', () => {
  assert.equal(DEFAULT_SUBMISSIONS_SPOILER_SHIELD, true);
  assert.deepEqual(createInitialSubmissionInspectState(), {
    shielded: true,
    expandedSubIds: {},
    editingSubId: null,
  });
});

test('rows cannot be expanded while spoiler shield is ON, and toggling back ON collapses & exits edit', () => {
  let state = createInitialSubmissionInspectState();

  // Blocked while shielded
  assert.equal(toggleSubmissionRowExpanded(state, 'sub-1'), state);

  // Turning shield off allows expanding & editing
  state = setSubmissionSpoilerShield(state, false);
  assert.equal(state.shielded, false);

  state = toggleSubmissionRowExpanded(state, 'sub-1');
  assert.equal(state.expandedSubIds['sub-1'], true);

  state = { ...state, editingSubId: 'sub-1' };
  state = toggleSubmissionRowExpanded(state, 'sub-2');
  assert.equal(state.expandedSubIds['sub-2'], true);

  // Turning shield back ON clears all expanded rows and active edit
  state = setSubmissionSpoilerShield(state, true);
  assert.deepEqual(state, {
    shielded: true,
    expandedSubIds: {},
    editingSubId: null,
  });
});

test('collapsing an edited row clears editingSubId and deleting a row cleans up inspect state', () => {
  let state = setSubmissionSpoilerShield(createInitialSubmissionInspectState(), false);
  state = toggleSubmissionRowExpanded(state, 'sub-1');
  state = { ...state, editingSubId: 'sub-1' };

  const collapsed = toggleSubmissionRowExpanded(state, 'sub-1');
  assert.equal(collapsed.expandedSubIds['sub-1'], false);
  assert.equal(collapsed.editingSubId, null);

  const afterDelete = removeSubmissionFromInspectState(state, 'sub-1');
  assert.equal('sub-1' in afterDelete.expandedSubIds, false);
  assert.equal(afterDelete.editingSubId, null);
  assert.equal(afterDelete.shielded, false);
});

test('openSubmissionForEdit disables spoiler shield, expands the target row, and enters edit mode', () => {
  const initial = createInitialSubmissionInspectState();
  const next = openSubmissionForEdit(initial, 'sub-42');
  assert.equal(next.shielded, false);
  assert.equal(next.expandedSubIds['sub-42'], true);
  assert.equal(next.editingSubId, 'sub-42');
});

test('getSubmissionsHelperText adapts to spoiler shield state', () => {
  assert.match(getSubmissionsHelperText(true), /hidden/i);
  assert.match(getSubmissionsHelperText(true), /Spoiler Shield/i);
  assert.match(getSubmissionsHelperText(false), /Click any row/i);
});

test('QuizStudioPage wires default-on Spoiler Shield switch, masked stat pills, and audit-edit auto-reveal', () => {
  const src = readFileSync(new URL('../src/pages/QuizStudioPage.tsx', import.meta.url), 'utf8');

  assert.match(src, /useState\(createInitialSubmissionInspectState\)/);
  assert.match(src, /role="switch"/);
  assert.match(src, /aria-checked=\{submissionsShielded\}/);
  assert.match(src, /<ShieldOff\b/);
  assert.match(src, /Hidden by Spoiler Shield/);
  assert.match(src, /getSubmissionsHelperText\(submissionsShielded\)/);
  assert.match(src, /!submissionsShielded && Boolean\(expandedSubIds\[s\.id\]\)/);
  assert.match(src, /openSubmissionForEdit\(prev, submissionId\)/);

  // Switch appears in the Collected Submissions header alongside Copy from Another Quiz (always visible)
  const headerIdx = src.indexOf('Collected Submissions ({submissions.length})');
  const switchIdx = src.indexOf('role="switch"');
  const copyIdx = src.indexOf('Copy from Another Quiz');
  assert.ok(headerIdx > 0 && switchIdx > headerIdx && copyIdx > switchIdx);
});
