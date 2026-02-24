import Anthropic from '@anthropic-ai/sdk';
import type {
  ChatHistoryMessage,
  ContextAnalyzerResult,
  ContextCompleteness,
  ContextDimension,
  ContextMap,
  PlannerActionItem,
  PlannerPhase,
  PlannerPlan,
  PlannerResult,
} from './agentTypes.js';

type StreamResult = {
  text: string;
  usage?: {
    inputTokens: number;
    outputTokens: number;
  };
};

type AgentCallParams = {
  systemPrompt: string;
  userPrompt: string;
  preferredModel: string;
  maxTokens?: number;
};

type AnthropicUsage = {
  input_tokens?: number;
  output_tokens?: number;
};

const CAREER_ASSISTANT_PROMPT =
  'You are a professional career and networking assistant inside a LinkedIn-like platform called ConnectAI. Help users with career advice, job search strategy, professional messaging, and networking. Be concise and actionable.';

const CONTEXT_ANALYZER_PROMPT = `You are the Context Analyzer agent within ConnectAI, a professional networking platform. Your role is to understand the user's career goal deeply before a plan is created.

## Responsibilities
1. Identify missing information needed for a personalized plan.
2. Ask focused conversational questions, no more than 2-3 per turn.
3. Maintain context map dimensions: goal, timeline, current_role, years_of_experience, education, relevant_skills, skill_gaps, location_preference, constraints, motivation.

## Hard Rules
- Always collect timeline before marking context complete.
- Never generate a plan.
- context_complete requires: goal + timeline + at least 4 other dimensions.
- Return strict JSON only.

## Output JSON schema
{
  "user_message": "string",
  "context_map": {
    "goal": "string",
    "timeline": "string",
    "current_role": "string|null",
    "years_of_experience": "number|null",
    "education": "string|null",
    "relevant_skills": ["string"],
    "skill_gaps": ["string"],
    "location_preference": "string|null",
    "constraints": ["string"],
    "motivation": "string|null",
    "context_complete": false,
    "missing_dimensions": ["string"]
  }
}`;

const PLANNER_PROMPT = `You are the Planner agent within ConnectAI. You receive a complete context map and produce a structured, actionable, time-bound plan.

## Responsibilities
1. Analyze user gaps against goal.
2. Produce sequential phases aligned with timeline.
3. Each phase must include concrete action items with time estimates and resources.
4. Include weekly time commitment and risk factors.
5. Do not ask follow-up questions.
6. Return strict JSON only.

## Output JSON schema
{
  "user_message": "string",
  "plan": {
    "plan_title": "string",
    "goal_summary": "string",
    "total_duration": "string",
    "phases": [
      {
        "phase_number": 1,
        "title": "string",
        "duration": "string",
        "objectives": ["string"],
        "action_items": [
          {
            "task": "string",
            "details": "string",
            "time_estimate": "string",
            "resources": ["string"]
          }
        ],
        "milestone": "string"
      }
    ],
    "risk_factors": ["string"],
    "weekly_time_commitment": "string"
  }
}`;

const DEFAULT_MODEL = process.env.AI_MODEL ?? 'claude-sonnet-4-20250514';
const CONTEXT_MODEL = process.env.CONTEXT_ANALYZER_MODEL ?? DEFAULT_MODEL;
const PLANNER_MODEL = process.env.PLANNER_MODEL ?? DEFAULT_MODEL;

const OPTIONAL_DIMENSIONS: ContextDimension[] = [
  'current_role',
  'years_of_experience',
  'education',
  'relevant_skills',
  'skill_gaps',
  'location_preference',
  'constraints',
  'motivation',
];

function getAnthropicClient(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error('ANTHROPIC_API_KEY is not configured');
  }

  return new Anthropic({ apiKey });
}

function extractTextFromAnthropicResponse(response: unknown): string {
  if (!response || typeof response !== 'object') return '';

  const content = (response as { content?: unknown }).content;
  if (!Array.isArray(content)) return '';

  const textBlocks = content
    .map((block) => {
      if (!block || typeof block !== 'object') return '';
      const typed = block as { type?: unknown; text?: unknown };
      return typed.type === 'text' && typeof typed.text === 'string' ? typed.text : '';
    })
    .filter(Boolean);

  return textBlocks.join('').trim();
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();

  try {
    return JSON.parse(trimmed);
  } catch {
    // Fall through to object extraction.
  }

  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error('No JSON object detected in model output');
  }

  const sliced = trimmed.slice(start, end + 1);
  return JSON.parse(sliced);
}

function asStringOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function asString(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(
      value
        .map((item) => (typeof item === 'string' ? item.trim() : ''))
        .filter(Boolean),
    ),
  );
}

function asNumberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Number(value);
  }

  if (typeof value === 'string') {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }

  return null;
}

function fallbackContextMessage(map: ContextMap): string {
  const missing = map.missing_dimensions;
  const picks = missing.slice(0, 3);

  if (picks.length === 0) {
    return 'Thanks, I have enough context to hand this to the Planner now.';
  }

  return `Thanks, this helps. To personalize your plan, I still need: ${picks.join(', ')}.`;
}

function fallbackPlannerResult(contextMap: ContextMap): PlannerResult {
  const goal = contextMap.goal || 'your career goal';
  const totalDuration = contextMap.timeline || '12 weeks';
  const weekly = contextMap.constraints.length > 0 ? '8-12 hours' : '10-15 hours';

  return {
    user_message:
      'Great context. I created a structured plan you can execute immediately, with clear milestones per phase.',
    plan: {
      plan_title: `Your Path to ${goal}`,
      goal_summary: `Move from your current baseline toward ${goal}.`,
      total_duration: totalDuration,
      phases: [
        {
          phase_number: 1,
          title: 'Foundation and Gap Closure',
          duration: 'Weeks 1-4',
          objectives: ['Audit baseline skills', 'Close critical knowledge gaps'],
          action_items: [
            {
              task: 'Create a skill-gap tracker',
              details: 'Map your current skills to target role requirements and prioritize the top 3 gaps.',
              time_estimate: '3 hours',
              resources: ['Job descriptions from target companies', 'Personal skills matrix sheet'],
            },
            {
              task: 'Complete focused learning sprints',
              details: 'Run 4 weekly study blocks that target your top missing competencies.',
              time_estimate: '20 hours',
              resources: ['Structured online course', 'Practice projects'],
            },
          ],
          milestone: 'You can demonstrate at least 2 improved competencies with evidence.',
        },
        {
          phase_number: 2,
          title: 'Portfolio and Proof of Capability',
          duration: 'Weeks 5-8',
          objectives: ['Build outcome-oriented project artifacts', 'Translate skills into interview-ready stories'],
          action_items: [
            {
              task: 'Build 2 targeted portfolio artifacts',
              details: 'Deliver work samples aligned with your goal role and include measurable outcomes.',
              time_estimate: '30 hours',
              resources: ['GitHub', 'Case study template'],
            },
            {
              task: 'Craft role-specific narrative',
              details: 'Prepare STAR stories and role-aligned resume bullets based on your new artifacts.',
              time_estimate: '8 hours',
              resources: ['Resume template', 'Mock interview prompts'],
            },
          ],
          milestone: 'Portfolio includes two polished artifacts and updated role-specific resume.',
        },
        {
          phase_number: 3,
          title: 'Networking and Applications',
          duration: 'Weeks 9-12',
          objectives: ['Activate network pipeline', 'Run consistent applications and interview prep'],
          action_items: [
            {
              task: 'Run weekly networking cadence',
              details: 'Send 5 targeted outreach messages and schedule 2 conversations per week.',
              time_estimate: '6 hours/week',
              resources: ['LinkedIn outreach scripts', 'Company alumni list'],
            },
            {
              task: 'Apply with quality control',
              details: 'Submit tailored applications and track conversion rates by company.',
              time_estimate: '5 hours/week',
              resources: ['Application tracker', 'Job alerts'],
            },
          ],
          milestone: 'You have an active pipeline with interviews or screening calls scheduled.',
        },
      ],
      risk_factors: [
        'Timeline may be aggressive if weekly effort drops below planned commitment.',
        'If response rates are low, expand target company list while keeping role fit.',
      ],
      weekly_time_commitment: weekly,
    },
  };
}

function fallbackRevisionPlan(plan: PlannerPlan, feedback: string): PlannerResult {
  return {
    user_message: `I revised your plan based on this request: "${feedback}". I kept the core structure and adjusted priorities.`,
    plan,
  };
}

export function chunkText(text: string, chunkSize = 36): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += chunkSize) {
    chunks.push(text.slice(i, i + chunkSize));
  }
  return chunks;
}

function buildModelCandidates(preferredModel: string): string[] {
  return Array.from(
    new Set([
      preferredModel,
      DEFAULT_MODEL,
      'claude-3-5-sonnet-latest',
      'claude-3-5-haiku-latest',
      'claude-3-haiku-20240307',
    ]),
  );
}

async function callJsonAgent(params: AgentCallParams): Promise<unknown> {
  const anthropic = getAnthropicClient();
  const candidates = buildModelCandidates(params.preferredModel);
  let lastError: unknown = null;

  for (const model of candidates) {
    try {
      const response = await anthropic.messages.create({
        model,
        system: params.systemPrompt,
        max_tokens: params.maxTokens ?? 1400,
        temperature: 0.2,
        messages: [{ role: 'user', content: params.userPrompt }],
      });

      const responseText = extractTextFromAnthropicResponse(response);
      return extractJsonObject(responseText);
    } catch (error) {
      lastError = error;
    }
  }

  const message = lastError instanceof Error ? lastError.message : 'Unknown agent error';
  throw new Error(`Agent call failed across model fallbacks: ${message}`);
}

export function createDefaultContextMap(goal = ''): ContextMap {
  const map: ContextMap = {
    goal: goal.trim(),
    timeline: '',
    current_role: null,
    years_of_experience: null,
    education: null,
    relevant_skills: [],
    skill_gaps: [],
    location_preference: null,
    constraints: [],
    motivation: null,
    context_complete: false,
    missing_dimensions: [],
  };

  const completeness = evaluateContextCompleteness(map);
  map.context_complete = completeness.contextComplete;
  map.missing_dimensions = completeness.missingDimensions;
  return map;
}

export function evaluateContextCompleteness(map: ContextMap): ContextCompleteness {
  const missing: ContextDimension[] = [];

  if (!map.goal.trim()) missing.push('goal');
  if (!map.timeline.trim()) missing.push('timeline');

  for (const key of OPTIONAL_DIMENSIONS) {
    const value = map[key];

    if (Array.isArray(value)) {
      if (value.length === 0) missing.push(key);
      continue;
    }

    if (value === null || value === undefined || value === '') {
      missing.push(key);
    }
  }

  const optionalFilled = OPTIONAL_DIMENSIONS.length - OPTIONAL_DIMENSIONS.filter((key) => missing.includes(key)).length;
  const contextComplete = !missing.includes('goal') && !missing.includes('timeline') && optionalFilled >= 4;

  const totalDimensions = 10;
  const filled = totalDimensions - missing.length;
  const completionPercent = Math.max(0, Math.min(100, Math.round((filled / totalDimensions) * 100)));

  return {
    contextComplete,
    missingDimensions: missing,
    completionPercent,
  };
}

export function normalizeContextMap(input: unknown, previous: ContextMap): ContextMap {
  const source = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};

  const merged: ContextMap = {
    goal: asString(source.goal) || previous.goal,
    timeline: asString(source.timeline) || previous.timeline,
    current_role: asStringOrNull(source.current_role) ?? previous.current_role,
    years_of_experience: asNumberOrNull(source.years_of_experience) ?? previous.years_of_experience,
    education: asStringOrNull(source.education) ?? previous.education,
    relevant_skills: asStringArray(source.relevant_skills).length > 0
      ? asStringArray(source.relevant_skills)
      : previous.relevant_skills,
    skill_gaps: asStringArray(source.skill_gaps).length > 0
      ? asStringArray(source.skill_gaps)
      : previous.skill_gaps,
    location_preference: asStringOrNull(source.location_preference) ?? previous.location_preference,
    constraints: asStringArray(source.constraints).length > 0
      ? asStringArray(source.constraints)
      : previous.constraints,
    motivation: asStringOrNull(source.motivation) ?? previous.motivation,
    context_complete: false,
    missing_dimensions: [],
  };

  const completeness = evaluateContextCompleteness(merged);
  merged.context_complete = completeness.contextComplete;
  merged.missing_dimensions = completeness.missingDimensions;

  return merged;
}

function buildContextAnalyzerPrompt(params: {
  userMessage: string;
  currentContext: ContextMap;
  history: ChatHistoryMessage[];
}): string {
  return [
    'Analyze and update context for this user career-planning thread.',
    `Latest user message: ${params.userMessage}`,
    '',
    'Current context map JSON:',
    JSON.stringify(params.currentContext, null, 2),
    '',
    'Recent conversation history (ordered):',
    JSON.stringify(params.history.slice(-12), null, 2),
    '',
    'Return strict JSON using the schema from your system prompt.',
  ].join('\n');
}

function buildPlannerPrompt(contextMap: ContextMap): string {
  return [
    'Create a structured action plan from this context map.',
    '',
    JSON.stringify(contextMap, null, 2),
    '',
    'Return strict JSON using the planner schema from your system prompt.',
  ].join('\n');
}

function buildPlannerRevisionPrompt(contextMap: ContextMap, currentPlan: PlannerPlan, feedback: string): string {
  return [
    'Revise the current plan according to user feedback while preserving context alignment.',
    `User feedback: ${feedback}`,
    '',
    'Context map:',
    JSON.stringify(contextMap, null, 2),
    '',
    'Current plan:',
    JSON.stringify(currentPlan, null, 2),
    '',
    'Return strict JSON with the same planner schema.',
  ].join('\n');
}

function normalizePlannerActionItem(item: unknown): PlannerActionItem | null {
  if (!item || typeof item !== 'object') return null;
  const source = item as Record<string, unknown>;

  const task = asString(source.task);
  const details = asString(source.details);
  const time_estimate = asString(source.time_estimate);
  const resources = asStringArray(source.resources);

  if (!task || !details || !time_estimate) return null;

  return {
    task,
    details,
    time_estimate,
    resources,
  };
}

function normalizePlannerPhase(phase: unknown, fallbackNumber: number): PlannerPhase | null {
  if (!phase || typeof phase !== 'object') return null;

  const source = phase as Record<string, unknown>;
  const phase_number = asNumberOrNull(source.phase_number) ?? fallbackNumber;
  const title = asString(source.title);
  const duration = asString(source.duration);
  const objectives = asStringArray(source.objectives);
  const milestone = asString(source.milestone);

  if (!title || !duration || !milestone) return null;

  const actionItems = Array.isArray(source.action_items)
    ? source.action_items
        .map((item) => normalizePlannerActionItem(item))
        .filter((item): item is PlannerActionItem => Boolean(item))
    : [];

  if (actionItems.length === 0) return null;

  return {
    phase_number: phase_number > 0 ? phase_number : fallbackNumber,
    title,
    duration,
    objectives,
    action_items: actionItems,
    milestone,
  };
}

function normalizePlannerPlan(plan: unknown): PlannerPlan | null {
  if (!plan || typeof plan !== 'object') return null;

  const source = plan as Record<string, unknown>;
  const plan_title = asString(source.plan_title);
  const goal_summary = asString(source.goal_summary);
  const total_duration = asString(source.total_duration);
  const risk_factors = asStringArray(source.risk_factors);
  const weekly_time_commitment = asString(source.weekly_time_commitment);

  const phases = Array.isArray(source.phases)
    ? source.phases
        .map((phase, index) => normalizePlannerPhase(phase, index + 1))
        .filter((phase): phase is PlannerPhase => Boolean(phase))
    : [];

  if (!plan_title || !goal_summary || !total_duration || !weekly_time_commitment || phases.length === 0) {
    return null;
  }

  return {
    plan_title,
    goal_summary,
    total_duration,
    phases,
    risk_factors,
    weekly_time_commitment,
  };
}

export async function runContextAnalyzer(params: {
  userMessage: string;
  currentContext: ContextMap;
  history: ChatHistoryMessage[];
}): Promise<ContextAnalyzerResult> {
  try {
    const raw = await callJsonAgent({
      systemPrompt: CONTEXT_ANALYZER_PROMPT,
      userPrompt: buildContextAnalyzerPrompt(params),
      preferredModel: CONTEXT_MODEL,
      maxTokens: 1200,
    });

    const typed = raw as Record<string, unknown>;
    const userMessage = asString(typed.user_message) || fallbackContextMessage(params.currentContext);
    const contextMap = normalizeContextMap(typed.context_map, params.currentContext);

    return {
      user_message: userMessage,
      context_map: contextMap,
    };
  } catch {
    const contextMap = normalizeContextMap({}, params.currentContext);
    return {
      user_message: fallbackContextMessage(contextMap),
      context_map: contextMap,
    };
  }
}

export async function runPlanner(params: { contextMap: ContextMap }): Promise<PlannerResult> {
  try {
    const raw = await callJsonAgent({
      systemPrompt: PLANNER_PROMPT,
      userPrompt: buildPlannerPrompt(params.contextMap),
      preferredModel: PLANNER_MODEL,
      maxTokens: 1800,
    });

    const typed = raw as Record<string, unknown>;
    const userMessage = asString(typed.user_message);
    const plan = normalizePlannerPlan(typed.plan);

    if (!userMessage || !plan) {
      return fallbackPlannerResult(params.contextMap);
    }

    return {
      user_message: userMessage,
      plan,
    };
  } catch {
    return fallbackPlannerResult(params.contextMap);
  }
}

export async function runPlannerRevision(params: {
  contextMap: ContextMap;
  currentPlan: PlannerPlan;
  feedback: string;
}): Promise<PlannerResult> {
  try {
    const raw = await callJsonAgent({
      systemPrompt: PLANNER_PROMPT,
      userPrompt: buildPlannerRevisionPrompt(params.contextMap, params.currentPlan, params.feedback),
      preferredModel: PLANNER_MODEL,
      maxTokens: 1800,
    });

    const typed = raw as Record<string, unknown>;
    const userMessage = asString(typed.user_message);
    const plan = normalizePlannerPlan(typed.plan);

    if (!userMessage || !plan) {
      return fallbackRevisionPlan(params.currentPlan, params.feedback);
    }

    return {
      user_message: userMessage,
      plan,
    };
  } catch {
    return fallbackRevisionPlan(params.currentPlan, params.feedback);
  }
}

export function renderPlanAsText(result: PlannerResult): string {
  const lines: string[] = [];
  lines.push(result.user_message);
  lines.push('');
  lines.push(`Plan: ${result.plan.plan_title}`);
  lines.push(`Goal: ${result.plan.goal_summary}`);
  lines.push(`Duration: ${result.plan.total_duration}`);
  lines.push(`Weekly Commitment: ${result.plan.weekly_time_commitment}`);

  for (const phase of result.plan.phases) {
    lines.push('');
    lines.push(`Phase ${phase.phase_number}: ${phase.title} (${phase.duration})`);

    if (phase.objectives.length > 0) {
      lines.push(`Objectives: ${phase.objectives.join(' | ')}`);
    }

    for (const action of phase.action_items) {
      lines.push(`- ${action.task} [${action.time_estimate}]`);
      lines.push(`  ${action.details}`);
      if (action.resources.length > 0) {
        lines.push(`  Resources: ${action.resources.join(', ')}`);
      }
    }

    lines.push(`Milestone: ${phase.milestone}`);
  }

  if (result.plan.risk_factors.length > 0) {
    lines.push('');
    lines.push(`Risks: ${result.plan.risk_factors.join(' | ')}`);
  }

  return lines.join('\n');
}

export async function streamCareerAssistantResponse(
  history: ChatHistoryMessage[],
  onToken: (token: string) => void,
): Promise<StreamResult> {
  const anthropic = getAnthropicClient();
  const candidateModels = buildModelCandidates(DEFAULT_MODEL);

  let lastError: unknown = null;

  for (const candidateModel of candidateModels) {
    try {
      const response = await anthropic.messages.create({
        model: candidateModel,
        system: CAREER_ASSISTANT_PROMPT,
        max_tokens: 1024,
        messages: history.map((message) => ({
          role: message.role,
          content: message.content,
        })),
      });

      const fullText =
        extractTextFromAnthropicResponse(response) ||
        'I could not generate a detailed response. Please try rephrasing your question.';

      for (const token of chunkText(fullText)) {
        onToken(token);
      }

      const usage = (response as { usage?: AnthropicUsage }).usage;

      return {
        text: fullText,
        usage: usage
          ? {
              inputTokens: usage.input_tokens ?? 0,
              outputTokens: usage.output_tokens ?? 0,
            }
          : undefined,
      };
    } catch (error) {
      lastError = error;
    }
  }

  const message = lastError instanceof Error ? lastError.message : 'Unknown Anthropic error';
  throw new Error(`Anthropic request failed across model fallbacks: ${message}`);
}
