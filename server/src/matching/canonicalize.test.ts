import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalizePlan } from './canonicalize.js';

test('canonicalizePlan is stable across key ordering', () => {
  const a = canonicalizePlan(
    { goal: 'Switch career', timeline: '90 days', skill_gaps: ['SQL', 'Design'], constraints: ['secret'] },
    { plan_title: 'A', phases: [{ phase_number: 1 }] },
    ['constraints'],
  );

  const b = canonicalizePlan(
    { timeline: '90 days', skill_gaps: ['Design', 'SQL'], goal: 'Switch career', constraints: ['different'] },
    { phases: [{ phase_number: 1 }], plan_title: 'A' },
    ['constraints'],
  );

  assert.equal(a.planHash, b.planHash);
  assert.equal(a.canonicalJson, b.canonicalJson);
});

test('redacted field differences do not affect hash', () => {
  const first = canonicalizePlan(
    { goal: 'Learn', timeline: '3 months', constraints: ['x'] },
    { plan_title: 'P1' },
    ['constraints'],
  );

  const second = canonicalizePlan(
    { goal: 'Learn', timeline: '3 months', constraints: ['y'] },
    { plan_title: 'P1' },
    ['constraints'],
  );

  assert.equal(first.planHash, second.planHash);
});

test('non-redacted field differences change hash', () => {
  const first = canonicalizePlan(
    { goal: 'Learn frontend', timeline: '3 months' },
    { plan_title: 'P1' },
    ['constraints'],
  );

  const second = canonicalizePlan(
    { goal: 'Learn backend', timeline: '3 months' },
    { plan_title: 'P1' },
    ['constraints'],
  );

  assert.notEqual(first.planHash, second.planHash);
});
