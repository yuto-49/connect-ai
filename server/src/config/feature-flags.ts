function parseIntFlag(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const flags = {
  MATCHING_ENABLED: process.env.MATCHING_ENABLED === 'true',
  MATCH_EMBEDDING_ENABLED: process.env.MATCH_EMBEDDING_ENABLED === 'true',
  AI_RATE_LIMIT_PER_MIN: parseIntFlag(process.env.AI_RATE_LIMIT_PER_MIN, 5),
  AUTH_RATE_LIMIT_PER_MIN: parseIntFlag(process.env.AUTH_RATE_LIMIT_PER_MIN, 10),
  MATCH_CACHE_TTL_SEC: parseIntFlag(process.env.MATCH_CACHE_TTL_SEC, 1800),
} as const;
