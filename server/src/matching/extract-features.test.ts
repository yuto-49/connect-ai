import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractFeatures } from './extract-features.js';

test('extractFeatures returns deterministic feature set', () => {
  const result = extractFeatures(
    {
      goal: 'I want to transition into a senior product manager role',
      timeline: '6 months',
      skill_gaps: ['SQL', 'System Design'],
      location_preference: 'Remote',
    },
    {
      plan_title: 'PM Transition Plan',
      weekly_time_commitment: '10-12 hours',
      phases: [{ action_items: [{}] }, { action_items: [{}] }],
    },
  );

  assert.deepEqual(result, {
    intentCategory: 'role_transition',
    timelineBucket: '6_months',
    skillGaps: ['sql', 'system design'],
    commitmentBucket: 'moderate',
    phaseVector: [true, true],
    locationPrefWeight: 1,
    planSummary:
      'Goal: I want to transition into a senior product manager role. Timeline bucket: 6_months. Intent: role_transition.',
  });
});
