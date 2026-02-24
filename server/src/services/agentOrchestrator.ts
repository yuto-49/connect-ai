import { AgentRole, MessageType, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import {
  chunkText,
  createDefaultContextMap,
  evaluateContextCompleteness,
  normalizeContextMap,
  renderPlanAsText,
  runContextAnalyzer,
  runPlanner,
  runPlannerRevision,
  streamCareerAssistantResponse,
} from './aiService.js';
import { emitPlanEvent } from './planEventPublisher.js';
import type {
  AgentRoleName,
  AgentState,
  ChatHistoryMessage,
  ContextCompleteness,
  ContextMap,
  PlannerPlan,
  PlannerResult,
  ThreadStateResponse,
} from './agentTypes.js';

type StreamEmitter = (event: string, payload: unknown) => void;

type HandleStreamParams = {
  threadId: string;
  userId: string;
  userEmail: string;
  userMessage: string;
  emit: StreamEmitter;
};

type HandleReviseParams = {
  threadId: string;
  userId: string;
  feedback: string;
};

const MAX_CONTEXT_TURNS = 8;

function parseAgentState(value: string | null | undefined): AgentState {
  if (
    value === 'INIT' ||
    value === 'CONTEXT_GATHERING' ||
    value === 'CONTEXT_COMPLETE' ||
    value === 'PLANNING' ||
    value === 'PLAN_DELIVERED' ||
    value === 'PLAN_REVISION'
  ) {
    return value;
  }

  return 'INIT';
}

function parseContextMapJson(value: Prisma.JsonValue | null): ContextMap {
  return normalizeContextMap(value, createDefaultContextMap());
}

function parsePlannerPlan(value: Prisma.JsonValue | null): PlannerPlan | null {
  if (!value || typeof value !== 'object') return null;

  const source = value as Record<string, unknown>;
  if (typeof source.plan_title !== 'string') return null;
  if (!Array.isArray(source.phases)) return null;

  return source as unknown as PlannerPlan;
}

function parsePlanVisibility(value: string | null | undefined): 'private' | 'matches_only' | 'public_preview' {
  if (value === 'matches_only' || value === 'public_preview') {
    return value;
  }

  return 'private';
}

function parseRedactedFields(value: Prisma.JsonValue | null): string[] {
  if (!value || typeof value !== 'object') {
    return ['constraints', 'motivation'];
  }

  const source = value as Record<string, unknown>;
  const fields = source.redactedFields;
  if (!Array.isArray(fields)) {
    return ['constraints', 'motivation'];
  }

  const normalized = fields
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);

  const merged = Array.from(new Set([...normalized, 'constraints', 'motivation']));
  return merged;
}

function buildStateResponse(row: {
  threadId: string;
  state: string;
  contextMap: Prisma.JsonValue;
  planJson: Prisma.JsonValue | null;
  contextTurns: number;
  allowPlanMatching: boolean;
  planVisibility: string;
  matchRedactionJson: Prisma.JsonValue | null;
}): ThreadStateResponse {
  return {
    threadId: row.threadId,
    state: parseAgentState(row.state),
    contextMap: parseContextMapJson(row.contextMap),
    plan: parsePlannerPlan(row.planJson),
    contextTurns: row.contextTurns,
    allowPlanMatching: row.allowPlanMatching,
    planVisibility: parsePlanVisibility(row.planVisibility),
    redactedFields: parseRedactedFields(row.matchRedactionJson),
  };
}

async function ensureThreadState(threadId: string): Promise<ThreadStateResponse> {
  const existing = await prisma.threadAgentState.findUnique({
    where: { threadId },
  });

  if (existing) {
    return buildStateResponse(existing);
  }

  const created = await prisma.threadAgentState.create({
    data: {
      threadId,
      state: 'INIT',
      contextMap: createDefaultContextMap() as Prisma.InputJsonValue,
      contextTurns: 0,
    },
  });

  return buildStateResponse(created);
}

async function persistState(params: {
  threadId: string;
  state: AgentState;
  contextMap: ContextMap;
  plan: PlannerPlan | null;
  contextTurns: number;
}): Promise<void> {
  await prisma.threadAgentState.upsert({
    where: { threadId: params.threadId },
    update: {
      state: params.state,
      contextMap: params.contextMap as Prisma.InputJsonValue,
      planJson: params.plan ? (params.plan as Prisma.InputJsonValue) : Prisma.DbNull,
      contextTurns: params.contextTurns,
    },
    create: {
      threadId: params.threadId,
      state: params.state,
      contextMap: params.contextMap as Prisma.InputJsonValue,
      planJson: params.plan ? (params.plan as Prisma.InputJsonValue) : Prisma.DbNull,
      contextTurns: params.contextTurns,
    },
  });
}

async function loadThreadMessages(threadId: string): Promise<ChatHistoryMessage[]> {
  const messages = await prisma.message.findMany({
    where: {
      conversationId: threadId,
      deletedAt: null,
    },
    orderBy: { createdAt: 'asc' },
    take: 60,
  });

  return messages.map((message) => ({
    role: message.type === MessageType.user ? 'user' : 'assistant',
    content: message.body,
  }));
}

async function appendUserMessage(params: { threadId: string; userId: string; body: string }) {
  const created = await prisma.message.create({
    data: {
      conversationId: params.threadId,
      senderUserId: params.userId,
      type: MessageType.user,
      body: params.body,
    },
  });

  await prisma.conversation.update({
    where: { id: params.threadId },
    data: { updatedAt: new Date() },
  });

  return created;
}

async function appendAgentMessage(params: {
  threadId: string;
  body: string;
  agentRole: AgentRole | null;
  metadata?: Prisma.InputJsonValue;
}) {
  const created = await prisma.message.create({
    data: {
      conversationId: params.threadId,
      type: MessageType.ai,
      agentRole: params.agentRole,
      body: params.body,
      metadataJson: params.metadata,
    },
  });

  await prisma.conversation.update({
    where: { id: params.threadId },
    data: { updatedAt: new Date() },
  });

  return created;
}

function emitStateChange(emit: StreamEmitter, from: AgentState, to: AgentState, agent: AgentRoleName) {
  emit('agent.state_change', {
    from,
    to,
    agent,
  });
}

function emitContextUpdate(emit: StreamEmitter, contextMap: ContextMap, completeness: ContextCompleteness) {
  emit('context.update', {
    contextMap,
    completeness: {
      complete: completeness.contextComplete,
      completionPercent: completeness.completionPercent,
      missingDimensions: completeness.missingDimensions,
    },
  });
}

function emitTokenizedText(emit: StreamEmitter, text: string): void {
  for (const token of chunkText(text)) {
    emit('token', { token });
  }
}

function emitPlanPhases(emit: StreamEmitter, plan: PlannerPlan): void {
  for (const phase of plan.phases) {
    emit('plan.phase', {
      phaseNumber: phase.phase_number,
      content: phase,
    });
  }
}

function messageSuggestsGoalReset(message: string, existingGoal: string): boolean {
  const normalized = message.toLowerCase();

  const goalResetSignals = ['new goal', 'change my goal', 'different goal', 'switch goal'];
  if (goalResetSignals.some((signal) => normalized.includes(signal))) {
    return true;
  }

  if (!existingGoal.trim()) return false;

  const likelyGoalStatement = /i\s+want\s+to|my\s+goal\s+is|i\s+need\s+to\s+become/i.test(normalized);
  if (!likelyGoalStatement) return false;

  const existingGoalToken = existingGoal.toLowerCase().split(' ').slice(0, 5).join(' ');
  return !normalized.includes(existingGoalToken);
}

async function isLegacyThread(threadId: string): Promise<boolean> {
  const count = await prisma.message.count({
    where: {
      conversationId: threadId,
      type: MessageType.ai,
      agentRole: null,
    },
  });

  return count > 0;
}

async function runLegacySingleAgentMode(params: HandleStreamParams): Promise<void> {
  const userMessage = await appendUserMessage({
    threadId: params.threadId,
    userId: params.userId,
    body: params.userMessage,
  });

  params.emit('user_message', {
    id: userMessage.id,
    threadId: params.threadId,
    body: userMessage.body,
  });

  const history = await loadThreadMessages(params.threadId);
  const result = await streamCareerAssistantResponse(history, (token) => {
    params.emit('token', { token });
  });

  const aiMessage = await appendAgentMessage({
    threadId: params.threadId,
    body: result.text,
    agentRole: null,
    metadata: {
      mode: 'legacy_single_agent',
      usage: result.usage,
    } as Prisma.InputJsonValue,
  });

  params.emit('message_complete', {
    threadId: params.threadId,
    id: aiMessage.id,
    body: aiMessage.body,
  });

  params.emit('done', { ok: true });
}

async function streamPlannerResult(params: {
  threadId: string;
  plannerResult: PlannerResult;
  emit: StreamEmitter;
  stateFrom: AgentState;
}): Promise<void> {
  emitStateChange(params.emit, params.stateFrom, 'PLANNING', 'planner');

  emitPlanPhases(params.emit, params.plannerResult.plan);

  const body = renderPlanAsText(params.plannerResult);
  emitTokenizedText(params.emit, body);

  const aiMessage = await appendAgentMessage({
    threadId: params.threadId,
    body,
    agentRole: AgentRole.planner,
    metadata: {
      plan: params.plannerResult.plan,
      planner_intro: params.plannerResult.user_message,
    } as Prisma.InputJsonValue,
  });

  await persistState({
    threadId: params.threadId,
    state: 'PLAN_DELIVERED',
    contextMap: createDefaultContextMap(),
    plan: params.plannerResult.plan,
    contextTurns: 0,
  });

  params.emit('agent.state_change', {
    from: 'PLANNING',
    to: 'PLAN_DELIVERED',
    agent: 'planner',
  });

  params.emit('message_complete', {
    threadId: params.threadId,
    id: aiMessage.id,
    body,
    agentRole: 'planner',
    plan: params.plannerResult.plan,
  });

  params.emit('done', { ok: true });
}

export async function getThreadAgentState(threadId: string): Promise<ThreadStateResponse | null> {
  const row = await prisma.threadAgentState.findUnique({
    where: { threadId },
  });

  if (!row) return null;
  return buildStateResponse(row);
}

export async function getOrCreateThreadAgentState(threadId: string): Promise<ThreadStateResponse> {
  return ensureThreadState(threadId);
}

export async function handleAgenticChatStream(params: HandleStreamParams): Promise<void> {
  const legacy = await isLegacyThread(params.threadId);
  const existingState = await getThreadAgentState(params.threadId);

  if (legacy && !existingState) {
    await runLegacySingleAgentMode(params);
    return;
  }

  const currentState = existingState ?? (await ensureThreadState(params.threadId));

  const userMessage = await appendUserMessage({
    threadId: params.threadId,
    userId: params.userId,
    body: params.userMessage,
  });

  params.emit('user_message', {
    id: userMessage.id,
    threadId: params.threadId,
    body: userMessage.body,
  });

  let state = currentState.state;
  let contextMap = currentState.contextMap;
  let plan = currentState.plan;
  let contextTurns = currentState.contextTurns;
  const allowPlanMatching = currentState.allowPlanMatching;
  const redactedFields = currentState.redactedFields;

  if (
    (state === 'PLAN_DELIVERED' || state === 'PLAN_REVISION') &&
    messageSuggestsGoalReset(params.userMessage, contextMap.goal)
  ) {
    const resetMap = createDefaultContextMap();

    await persistState({
      threadId: params.threadId,
      state: 'INIT',
      contextMap: resetMap,
      plan: null,
      contextTurns: 0,
    });

    emitStateChange(params.emit, state, 'INIT', 'context_analyzer');

    state = 'INIT';
    contextMap = resetMap;
    plan = null;
    contextTurns = 0;
  }

  if (state === 'PLANNING') {
    params.emit('ai_error', {
      message: 'Planner is still generating. Please wait for the current plan to finish.',
    });
    params.emit('done', { ok: false });
    return;
  }

  if (state === 'PLAN_DELIVERED' || state === 'PLAN_REVISION') {
    if (!plan) {
      const generated = await runPlanner({ contextMap });
      plan = generated.plan;
    }

    emitStateChange(params.emit, state, 'PLAN_REVISION', 'planner');

    const revised = await runPlannerRevision({
      contextMap,
      currentPlan: plan,
      feedback: params.userMessage,
    });

    const revisedBody = renderPlanAsText(revised);

    emitPlanPhases(params.emit, revised.plan);
    emitTokenizedText(params.emit, revisedBody);

    const revisedMessage = await appendAgentMessage({
      threadId: params.threadId,
      body: revisedBody,
      agentRole: AgentRole.planner,
      metadata: {
        plan: revised.plan,
        planner_intro: revised.user_message,
        revision: true,
      } as Prisma.InputJsonValue,
    });

    await persistState({
      threadId: params.threadId,
      state: 'PLAN_REVISION',
      contextMap,
      plan: revised.plan,
      contextTurns,
    });

    if (allowPlanMatching) {
      emitPlanEvent({
        type: 'plan.revised',
        threadId: params.threadId,
        userId: params.userId,
        contextMap: contextMap as Record<string, unknown>,
        planJson: revised.plan as unknown as Record<string, unknown>,
        redactedFields,
      });
    }

    params.emit('message_complete', {
      threadId: params.threadId,
      id: revisedMessage.id,
      body: revisedBody,
      agentRole: 'planner',
      plan: revised.plan,
    });

    params.emit('done', { ok: true });
    return;
  }

  if (state === 'INIT') {
    emitStateChange(params.emit, 'INIT', 'CONTEXT_GATHERING', 'context_analyzer');
    state = 'CONTEXT_GATHERING';
  }

  const history = await loadThreadMessages(params.threadId);
  const analyzed = await runContextAnalyzer({
    userMessage: params.userMessage,
    currentContext: contextMap,
    history,
  });

  contextTurns += 1;
  contextMap = analyzed.context_map;

  let completeness = evaluateContextCompleteness(contextMap);
  const forcedCompletion = !completeness.contextComplete && contextTurns >= MAX_CONTEXT_TURNS;

  if (forcedCompletion) {
    contextMap.context_complete = true;
    contextMap.missing_dimensions = completeness.missingDimensions;
    completeness = {
      ...completeness,
      contextComplete: true,
    };
  }

  emitContextUpdate(params.emit, contextMap, completeness);

  if (!completeness.contextComplete) {
    const analyzerBody = analyzed.user_message;
    emitTokenizedText(params.emit, analyzerBody);

    const aiMessage = await appendAgentMessage({
      threadId: params.threadId,
      body: analyzerBody,
      agentRole: AgentRole.context_analyzer,
      metadata: {
        contextMap,
        completeness: {
          complete: false,
          completionPercent: completeness.completionPercent,
          missingDimensions: completeness.missingDimensions,
        },
      } as Prisma.InputJsonValue,
    });

    await persistState({
      threadId: params.threadId,
      state: 'CONTEXT_GATHERING',
      contextMap,
      plan,
      contextTurns,
    });

    params.emit('message_complete', {
      threadId: params.threadId,
      id: aiMessage.id,
      body: analyzerBody,
      agentRole: 'context_analyzer',
    });

    params.emit('done', { ok: true });
    return;
  }

  emitStateChange(params.emit, 'CONTEXT_GATHERING', 'CONTEXT_COMPLETE', 'context_analyzer');

  await persistState({
    threadId: params.threadId,
    state: 'CONTEXT_COMPLETE',
    contextMap,
    plan,
    contextTurns,
  });

  const plannerResult = await runPlanner({ contextMap });
  emitPlanPhases(params.emit, plannerResult.plan);

  const plannerBody = renderPlanAsText(plannerResult);
  emitStateChange(params.emit, 'CONTEXT_COMPLETE', 'PLANNING', 'planner');
  emitTokenizedText(params.emit, plannerBody);

  const plannerMessage = await appendAgentMessage({
    threadId: params.threadId,
    body: plannerBody,
    agentRole: AgentRole.planner,
    metadata: {
      plan: plannerResult.plan,
      planner_intro: plannerResult.user_message,
      fallback_context_completion: forcedCompletion,
    } as Prisma.InputJsonValue,
  });

  await persistState({
    threadId: params.threadId,
    state: 'PLAN_DELIVERED',
    contextMap,
    plan: plannerResult.plan,
    contextTurns,
  });

  if (allowPlanMatching) {
    emitPlanEvent({
      type: 'plan.delivered',
      threadId: params.threadId,
      userId: params.userId,
      contextMap: contextMap as Record<string, unknown>,
      planJson: plannerResult.plan as unknown as Record<string, unknown>,
      redactedFields,
    });
  }

  emitStateChange(params.emit, 'PLANNING', 'PLAN_DELIVERED', 'planner');

  params.emit('message_complete', {
    threadId: params.threadId,
    id: plannerMessage.id,
    body: plannerBody,
    agentRole: 'planner',
    plan: plannerResult.plan,
  });

  params.emit('done', { ok: true });
}

export async function revisePlanWithoutStreaming(params: HandleReviseParams): Promise<PlannerResult> {
  const state = await ensureThreadState(params.threadId);
  const contextMap = state.contextMap;

  const currentPlan = state.plan ?? (await runPlanner({ contextMap })).plan;
  const revised = await runPlannerRevision({
    contextMap,
    currentPlan,
    feedback: params.feedback,
  });

  const body = renderPlanAsText(revised);

  await appendAgentMessage({
    threadId: params.threadId,
    body,
    agentRole: AgentRole.planner,
    metadata: {
      plan: revised.plan,
      planner_intro: revised.user_message,
      revision: true,
    } as Prisma.InputJsonValue,
  });

  await persistState({
    threadId: params.threadId,
    state: 'PLAN_REVISION',
    contextMap,
    plan: revised.plan,
    contextTurns: state.contextTurns,
  });

  if (state.allowPlanMatching) {
    emitPlanEvent({
      type: 'plan.revised',
      threadId: params.threadId,
      userId: params.userId,
      contextMap: contextMap as Record<string, unknown>,
      planJson: revised.plan as unknown as Record<string, unknown>,
      redactedFields: state.redactedFields,
    });
  }

  return revised;
}
