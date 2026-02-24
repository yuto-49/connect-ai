export type AgentState =
  | 'INIT'
  | 'CONTEXT_GATHERING'
  | 'CONTEXT_COMPLETE'
  | 'PLANNING'
  | 'PLAN_DELIVERED'
  | 'PLAN_REVISION';

export type AgentRoleName = 'context_analyzer' | 'planner';

export type ContextDimension =
  | 'goal'
  | 'timeline'
  | 'current_role'
  | 'years_of_experience'
  | 'education'
  | 'relevant_skills'
  | 'skill_gaps'
  | 'location_preference'
  | 'constraints'
  | 'motivation';

export type ContextMap = {
  goal: string;
  timeline: string;
  current_role: string | null;
  years_of_experience: number | null;
  education: string | null;
  relevant_skills: string[];
  skill_gaps: string[];
  location_preference: string | null;
  constraints: string[];
  motivation: string | null;
  context_complete: boolean;
  missing_dimensions: ContextDimension[];
};

export type ContextAnalyzerResult = {
  user_message: string;
  context_map: ContextMap;
};

export type PlannerActionItem = {
  task: string;
  details: string;
  time_estimate: string;
  resources: string[];
};

export type PlannerPhase = {
  phase_number: number;
  title: string;
  duration: string;
  objectives: string[];
  action_items: PlannerActionItem[];
  milestone: string;
};

export type PlannerPlan = {
  plan_title: string;
  goal_summary: string;
  total_duration: string;
  phases: PlannerPhase[];
  risk_factors: string[];
  weekly_time_commitment: string;
};

export type PlannerResult = {
  user_message: string;
  plan: PlannerPlan;
};

export type ContextCompleteness = {
  contextComplete: boolean;
  missingDimensions: ContextDimension[];
  completionPercent: number;
};

export type ThreadStateResponse = {
  threadId: string;
  state: AgentState;
  contextMap: ContextMap;
  plan: PlannerPlan | null;
  contextTurns: number;
  allowPlanMatching: boolean;
  planVisibility: 'private' | 'matches_only' | 'public_preview';
  redactedFields: string[];
};

export type ChatHistoryMessage = {
  role: 'user' | 'assistant';
  content: string;
};
