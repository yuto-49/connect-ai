import { createHash } from 'node:crypto';
import stableStringify from 'fast-json-stable-stringify';

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonObject | JsonValue[];

type JsonObject = {
  [key: string]: JsonValue;
};

export interface CanonicalizationResult {
  canonicalJson: string;
  planHash: string;
  canonicalContextMap: Record<string, unknown>;
  canonicalPlanJson: Record<string, unknown>;
}

const EPHEMERAL_KEYS = new Set<string>([
  'missing_dimensions',
  'context_complete',
  'createdAt',
  'updatedAt',
  'lastProcessedAt',
  'processedAt',
]);

const SKILL_KEYS = new Set<string>(['relevant_skills', 'skill_gaps', 'skillGapSet']);

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function normalizeStringArray(input: JsonValue[]): string[] {
  const normalized = input
    .map((item) => (typeof item === 'string' ? item.trim().toLowerCase() : ''))
    .filter((value) => value.length > 0);

  return Array.from(new Set(normalized)).sort((a, b) => a.localeCompare(b));
}

function parseDurationToDays(text: string): number | null {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return null;

  const numericMatch = normalized.match(/(\d+)\s*(day|week|month|year)/);
  if (!numericMatch) return null;

  const value = Number.parseInt(numericMatch[1] ?? '0', 10);
  const unit = numericMatch[2];

  if (!Number.isFinite(value) || value <= 0) return null;

  if (unit === 'day') return value;
  if (unit === 'week') return value * 7;
  if (unit === 'month') return value * 30;
  if (unit === 'year') return value * 365;

  return null;
}

export function normalizeTimelineBucket(value: string): string {
  const days = parseDurationToDays(value);

  if (days === null) {
    const text = value.trim().toLowerCase();
    if (!text) return '3_months';
    if (text.includes('quarter')) return '3_months';
    if (text.includes('half')) return '6_months';
    if (text.includes('year')) return '1_year';
    return '3_months';
  }

  if (days <= 30) return '1_month';
  if (days <= 90) return '3_months';
  if (days <= 180) return '6_months';
  if (days <= 365) return '1_year';
  return '2_plus_years';
}

function normalizeJsonValue(value: JsonValue, parentKey?: string): JsonValue {
  if (Array.isArray(value)) {
    if (parentKey && SKILL_KEYS.has(parentKey)) {
      return normalizeStringArray(value);
    }

    return value.map((item) => normalizeJsonValue(item));
  }

  if (value && typeof value === 'object') {
    const result: JsonObject = {};

    for (const [key, raw] of Object.entries(value)) {
      if (EPHEMERAL_KEYS.has(key)) continue;

      if (key === 'timeline' || key === 'total_duration') {
        const timeline = typeof raw === 'string' ? raw : '';
        result[key] = normalizeTimelineBucket(timeline);
        continue;
      }

      result[key] = normalizeJsonValue(raw, key);
    }

    return result;
  }

  if (typeof value === 'string') {
    return value.trim();
  }

  return value;
}

function removeRedactedFields(value: JsonValue, redactedFields: Set<string>): JsonValue {
  if (Array.isArray(value)) {
    return value.map((item) => removeRedactedFields(item, redactedFields));
  }

  if (value && typeof value === 'object') {
    const result: JsonObject = {};

    for (const [key, raw] of Object.entries(value)) {
      if (redactedFields.has(key)) continue;
      result[key] = removeRedactedFields(raw, redactedFields);
    }

    return result;
  }

  return value;
}

function ensureObject(value: JsonValue): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return {};
}

export function canonicalizePlan(
  contextMap: Record<string, unknown>,
  planJson: Record<string, unknown>,
  redactedFields: string[],
): CanonicalizationResult {
  const redactedSet = new Set(redactedFields.map((field) => field.trim()).filter(Boolean));

  const contextClone = deepClone(contextMap as JsonValue);
  const planClone = deepClone(planJson as JsonValue);

  const redactedContext = removeRedactedFields(contextClone, redactedSet);
  const redactedPlan = removeRedactedFields(planClone, redactedSet);

  const canonicalContext = normalizeJsonValue(redactedContext);
  const canonicalPlan = normalizeJsonValue(redactedPlan);

  const canonicalPayload: JsonObject = {
    contextMap: canonicalContext,
    planJson: canonicalPlan,
  };

  const canonicalJson = stableStringify(canonicalPayload);
  const hash = createHash('sha256').update(canonicalJson).digest('hex');

  return {
    canonicalJson,
    planHash: `sha256:${hash}`,
    canonicalContextMap: ensureObject(canonicalContext),
    canonicalPlanJson: ensureObject(canonicalPlan),
  };
}
