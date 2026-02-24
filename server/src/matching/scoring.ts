import type { PlanFeatures } from './extract-features.js';

export interface SimilarityResult {
  score: number;
  reasons: Record<string, unknown>;
}

const TIMELINE_BUCKETS = ['1_month', '3_months', '6_months', '1_year', '2_plus_years'] as const;

function timelineDistance(source: string, target: string): number {
  const sourceIndex = TIMELINE_BUCKETS.indexOf(source as (typeof TIMELINE_BUCKETS)[number]);
  const targetIndex = TIMELINE_BUCKETS.indexOf(target as (typeof TIMELINE_BUCKETS)[number]);

  if (sourceIndex < 0 || targetIndex < 0) return TIMELINE_BUCKETS.length;
  return Math.abs(sourceIndex - targetIndex);
}

function jaccardSimilarity(source: string[], target: string[]): { score: number; intersection: string[] } {
  const sourceSet = new Set(source);
  const targetSet = new Set(target);
  const intersection = Array.from(sourceSet).filter((item) => targetSet.has(item));
  const union = new Set([...sourceSet, ...targetSet]);

  if (union.size === 0) {
    return {
      score: 0,
      intersection: [],
    };
  }

  return {
    score: intersection.length / union.size,
    intersection,
  };
}

export function computeStructuredSimilarity(
  source: PlanFeatures,
  target: PlanFeatures,
): SimilarityResult {
  let score = 0;
  const reasons: Record<string, unknown> = {};

  if (source.intentCategory === target.intentCategory) {
    score += 0.3;
    reasons.intent = source.intentCategory;
  }

  const timelineDist = timelineDistance(source.timelineBucket, target.timelineBucket);
  const timelineScore = Math.max(0, 1 - timelineDist * 0.25);
  score += 0.2 * timelineScore;
  if (timelineScore > 0.5) {
    reasons.timelineBucket = target.timelineBucket;
  }

  const skillSimilarity = jaccardSimilarity(source.skillGaps, target.skillGaps);
  score += 0.3 * skillSimilarity.score;
  if (skillSimilarity.intersection.length > 0) {
    reasons.sharedSkillGaps = skillSimilarity.intersection;
  }

  if (source.commitmentBucket === target.commitmentBucket) {
    score += 0.1;
    reasons.commitment = source.commitmentBucket;
  }

  const sourceActive = source.phaseVector.filter(Boolean).length;
  const targetActive = target.phaseVector.filter(Boolean).length;
  const overlap = source.phaseVector.filter((value, index) => value && target.phaseVector[index]).length;
  const maxPhases = Math.max(sourceActive, targetActive);
  const phaseScore = maxPhases > 0 ? overlap / maxPhases : 0;
  score += 0.1 * phaseScore;
  if (phaseScore > 0) {
    reasons.phaseOverlap = true;
  }

  return {
    score: Math.round(score * 1000) / 1000,
    reasons,
  };
}
