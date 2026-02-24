import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeStructuredSimilarity } from './scoring.js';

test('computeStructuredSimilarity scores with expected components', () => {
  const source = {
    intentCategory: 'role_transition',
    timelineBucket: '3_months',
    skillGaps: ['sql', 'system design'],
    commitmentBucket: 'moderate',
    phaseVector: [true, true, false],
    locationPrefWeight: null,
    planSummary: 'A',
  };

  const target = {
    intentCategory: 'role_transition',
    timelineBucket: '6_months',
    skillGaps: ['sql', 'communication'],
    commitmentBucket: 'moderate',
    phaseVector: [true, false, true],
    locationPrefWeight: null,
    planSummary: 'B',
  };

  const result = computeStructuredSimilarity(source, target);

  assert.equal(result.score, 0.675);
  assert.deepEqual(result.reasons, {
    intent: 'role_transition',
    timelineBucket: '6_months',
    sharedSkillGaps: ['sql'],
    commitment: 'moderate',
    phaseOverlap: true,
  });
});
