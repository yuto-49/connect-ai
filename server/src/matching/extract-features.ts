import { normalizeTimelineBucket } from './canonicalize.js';

export interface PlanFeatures {
  intentCategory: string;
  timelineBucket: string;
  skillGaps: string[];
  commitmentBucket: string;
  phaseVector: boolean[];
  locationPrefWeight: number | null;
  planSummary: string;
}

type UnknownRecord = Record<string, unknown>;

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  return Array.from(
    new Set(
      value
        .map((item) => (typeof item === 'string' ? item.trim().toLowerCase() : ''))
        .filter(Boolean),
    ),
  ).sort((a, b) => a.localeCompare(b));
}

function classifyIntent(text: string): string {
  const normalized = text.toLowerCase();

  if (/transition|switch|change\s+career/.test(normalized)) return 'role_transition';
  if (/promotion|advance|senior/.test(normalized)) return 'promotion';
  if (/learn|skill|course|certification/.test(normalized)) return 'skill_upgrade';
  if (/start|launch|business|startup/.test(normalized)) return 'entrepreneurship';

  return 'career_pivot';
}

function inferCommitmentBucket(weeklyTimeCommitment: string, phases: unknown[]): string {
  const normalized = weeklyTimeCommitment.toLowerCase();
  const hoursMatch = normalized.match(/(\d+)\s*[-to]*\s*(\d+)?\s*hours?/);

  if (hoursMatch) {
    const first = Number.parseInt(hoursMatch[1] ?? '0', 10);
    const second = hoursMatch[2] ? Number.parseInt(hoursMatch[2], 10) : first;
    const avg = (first + second) / 2;

    if (avg <= 6) return 'light';
    if (avg <= 12) return 'moderate';
    return 'intensive';
  }

  if (phases.length >= 4) return 'intensive';
  if (phases.length >= 2) return 'moderate';
  return 'light';
}

function buildPhaseVector(phases: unknown): boolean[] {
  if (!Array.isArray(phases)) return [];

  return phases.map((phase) => {
    if (!phase || typeof phase !== 'object') return false;

    const actionItems = (phase as UnknownRecord).action_items;
    if (!Array.isArray(actionItems)) return true;
    return actionItems.length > 0;
  });
}

function createPlanSummary(goal: string, timelineBucket: string, intentCategory: string): string {
  const goalPart = goal ? `Goal: ${goal}.` : 'Goal is being refined.';
  const timelinePart = `Timeline bucket: ${timelineBucket}.`;
  const intentPart = `Intent: ${intentCategory}.`;
  return `${goalPart} ${timelinePart} ${intentPart}`.trim();
}

export function extractFeatures(
  canonicalContextMap: Record<string, unknown>,
  canonicalPlanJson: Record<string, unknown>,
): PlanFeatures {
  const goal = asString(canonicalContextMap.goal) || asString(canonicalPlanJson.goal_summary);
  const timeline = asString(canonicalContextMap.timeline) || asString(canonicalPlanJson.total_duration);
  const timelineBucket = normalizeTimelineBucket(timeline);

  const skillGaps = asStringArray(canonicalContextMap.skill_gaps ?? canonicalPlanJson.skillGapSet);

  const phases = Array.isArray(canonicalPlanJson.phases) ? canonicalPlanJson.phases : [];
  const phaseVector = buildPhaseVector(phases);

  const weeklyCommitment = asString(canonicalPlanJson.weekly_time_commitment);
  const commitmentBucket = inferCommitmentBucket(weeklyCommitment, phases);

  const locationPreference = asString(canonicalContextMap.location_preference);
  const locationPrefWeight = locationPreference ? 1 : null;

  const intentCategory = classifyIntent(`${goal} ${asString(canonicalPlanJson.plan_title)}`.trim());
  const planSummary = createPlanSummary(goal, timelineBucket, intentCategory);

  return {
    intentCategory,
    timelineBucket,
    skillGaps,
    commitmentBucket,
    phaseVector,
    locationPrefWeight,
    planSummary,
  };
}
