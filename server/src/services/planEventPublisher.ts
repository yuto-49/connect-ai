import { redisClient } from '../lib/redis.js';
import { flags } from '../config/feature-flags.js';
import { rk } from '../utils/redis-keys.js';
import { canonicalizePlan } from '../matching/canonicalize.js';

export type PlanEventType = 'plan.delivered' | 'plan.revised' | 'plan.visibility_changed';

export interface EmitPlanEventInput {
  type: PlanEventType;
  threadId: string;
  userId: string;
  contextMap: Record<string, unknown>;
  planJson: Record<string, unknown>;
  redactedFields: string[];
}

export function emitPlanEvent(input: EmitPlanEventInput): void {
  if (!flags.MATCHING_ENABLED) return;

  const { planHash } = canonicalizePlan(input.contextMap, input.planJson, input.redactedFields);

  void redisClient
    .xAdd(rk('stream', 'plan_events'), '*', {
      type: input.type,
      threadId: input.threadId,
      userId: input.userId,
      planHash,
      ts: String(Date.now()),
    })
    .catch((err) => {
      console.warn({ err, threadId: input.threadId }, 'Failed to emit plan event');
    });
}
