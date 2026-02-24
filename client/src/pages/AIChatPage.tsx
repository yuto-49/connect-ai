import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../api/axios';
import AIInput from '../components/ai/AIInput';
import AIMessageBubble from '../components/ai/AIMessageBubble';
import AIThreadPanel from '../components/ai/AIThreadPanel';
import ContextProgressCard from '../components/ai/ContextProgressCard';
import PlanCard from '../components/ai/PlanCard';
import MatchPanel from '../components/ai/MatchPanel';
import MatchSettings from '../components/ai/MatchSettings';
import { useAuthStore } from '../store/authStore';
import { useChatStore } from '../store/chatStore';
import type {
  AIThread,
  AIThreadState,
  MatchVisibilitySettings,
  Message,
  PlannerPhase,
  PlannerPlan,
} from '../types';

const apiBase = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';

function isNearBottom(element: HTMLDivElement): boolean {
  const remaining = element.scrollHeight - element.scrollTop - element.clientHeight;
  return remaining < 100;
}

function emptyState(threadId: string): AIThreadState {
  return {
    threadId,
    state: 'INIT',
    contextMap: {
      goal: '',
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
      missing_dimensions: ['goal', 'timeline'],
    },
    plan: null,
    contextTurns: 0,
  };
}

function defaultMatchSettings(): MatchVisibilitySettings {
  return {
    allowPlanMatching: false,
    planVisibility: 'private',
    redactedFields: ['constraints', 'motivation'],
  };
}

function parsePlannerPlan(value: unknown): PlannerPlan | null {
  if (!value || typeof value !== 'object') return null;

  const source = value as Record<string, unknown>;
  if (typeof source.plan_title !== 'string') return null;
  if (!Array.isArray(source.phases)) return null;

  return source as unknown as PlannerPlan;
}

function extractPlanFromMessages(messages: Message[]): PlannerPlan | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const metadata = messages[index]?.metadataJson;
    if (!metadata || typeof metadata !== 'object') continue;

    const plan = parsePlannerPlan((metadata as Record<string, unknown>).plan);
    if (plan) return plan;
  }

  return null;
}

export default function AIChatPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const threadFromQuery = searchParams.get('threadId');

  const token = useAuthStore((state) => state.accessToken);
  const activeThreadId = useChatStore((state) => state.activeAIThreadId);
  const setActiveThreadId = useChatStore((state) => state.setActiveAIThreadId);

  const [threads, setThreads] = useState<AIThread[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [threadState, setThreadState] = useState<AIThreadState | null>(null);
  const [loading, setLoading] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamingAgentRole, setStreamingAgentRole] = useState<'context_analyzer' | 'planner' | null>(null);
  const [contextCompletionPercent, setContextCompletionPercent] = useState(0);
  const [missingDimensions, setMissingDimensions] = useState<string[]>([]);
  const [streamingPhases, setStreamingPhases] = useState<PlannerPhase[]>([]);
  const [activePlan, setActivePlan] = useState<PlannerPlan | null>(null);
  const [matchSettings, setMatchSettings] = useState<MatchVisibilitySettings>(defaultMatchSettings());

  const eventSourceRef = useRef<EventSource | null>(null);
  const streamBufferRef = useRef('');
  const messageContainerRef = useRef<HTMLDivElement | null>(null);
  const autoScrollRef = useRef(true);

  const revisionMode =
    threadState?.state === 'PLAN_DELIVERED' || threadState?.state === 'PLAN_REVISION';
  const matchPanelVisible = revisionMode;

  const streamingPlan = useMemo(() => {
    if (streamingPhases.length === 0) return null;

    const baseline =
      activePlan ??
      threadState?.plan ?? {
        plan_title: 'Generated Action Plan',
        goal_summary:
          threadState?.contextMap.goal
            ? `Goal: ${threadState.contextMap.goal}`
            : 'Plan in progress',
        total_duration: threadState?.contextMap.timeline || 'Custom timeline',
        phases: [],
        risk_factors: [],
        weekly_time_commitment: 'TBD',
      };

    return {
      ...baseline,
      phases: [...streamingPhases].sort((a, b) => a.phase_number - b.phase_number),
    } as PlannerPlan;
  }, [activePlan, streamingPhases, threadState]);

  async function loadThreads() {
    const response = await api.get('/api/ai/threads');
    const items = (response.data.items ?? []) as AIThread[];

    if (items.length === 0) {
      const created = await api.post('/api/ai/threads', { title: 'Career Assistant' });
      const thread = created.data as AIThread;
      setThreads([thread]);
      setActiveThreadId(thread.id);
      return;
    }

    setThreads(items);

    if (threadFromQuery && items.some((item) => item.id === threadFromQuery)) {
      setActiveThreadId(threadFromQuery);
      return;
    }

    if (!activeThreadId) {
      setActiveThreadId(items[0].id);
    }
  }

  async function loadMessages(threadId: string) {
    setLoading(true);
    try {
      const response = await api.get(`/api/ai/threads/${threadId}/messages`);
      const items = (response.data.items ?? []) as Message[];
      setMessages(items);
      setActivePlan(extractPlanFromMessages(items));
    } finally {
      setLoading(false);
    }
  }

  async function loadThreadState(threadId: string) {
    const response = await api.get(`/api/ai/threads/${threadId}/state`);
    const state = response.data as AIThreadState;
    setThreadState(state);
    setMatchSettings({
      allowPlanMatching: Boolean(state.allowPlanMatching),
      planVisibility: state.planVisibility ?? 'private',
      redactedFields: state.redactedFields ?? ['constraints', 'motivation'],
    });
    setMissingDimensions(state.contextMap.missing_dimensions ?? []);

    const missing = state.contextMap.missing_dimensions?.length ?? 0;
    setContextCompletionPercent(Math.max(0, Math.min(100, Math.round(((10 - missing) / 10) * 100))));

    if (state.plan) {
      setActivePlan(state.plan);
    }
  }

  useEffect(() => {
    void loadThreads();

    return () => {
      eventSourceRef.current?.close();
    };
  }, []);

  useEffect(() => {
    if (!activeThreadId) return;

    if (searchParams.get('threadId') !== activeThreadId) {
      const next = new URLSearchParams(searchParams);
      next.set('threadId', activeThreadId);
      setSearchParams(next, { replace: true });
    }

    void Promise.all([loadMessages(activeThreadId), loadThreadState(activeThreadId)]);
  }, [activeThreadId]);

  useEffect(() => {
    const container = messageContainerRef.current;
    if (!container || !autoScrollRef.current) return;
    container.scrollTop = container.scrollHeight;
  }, [messages, streamingText, streamingPlan]);

  async function createThread() {
    const response = await api.post('/api/ai/threads', { title: 'Career Assistant' });
    const created = response.data as AIThread;

    setThreads((previous) => [created, ...previous]);
    setActiveThreadId(created.id);
    setMessages([]);
    setThreadState(emptyState(created.id));
    setActivePlan(null);
    setStreamingPhases([]);
    setMatchSettings(defaultMatchSettings());
  }

  async function sendMessage(message: string) {
    if (!token) return;

    let threadId = activeThreadId;
    if (!threadId) {
      await createThread();
      threadId = useChatStore.getState().activeAIThreadId;
    }

    if (!threadId) return;

    eventSourceRef.current?.close();
    setStreaming(true);
    setStreamingText('');
    setStreamingAgentRole(null);
    setStreamingPhases([]);
    streamBufferRef.current = '';

    const url = `${apiBase}/api/ai/threads/${encodeURIComponent(threadId)}/stream?token=${encodeURIComponent(
      token,
    )}&message=${encodeURIComponent(message)}`;

    const source = new EventSource(url);
    eventSourceRef.current = source;

    source.addEventListener('user_message', (event) => {
      const payload = JSON.parse((event as MessageEvent).data) as {
        id: string;
        threadId: string;
        body: string;
      };

      setMessages((previous) => [
        ...previous,
        {
          id: payload.id,
          conversationId: payload.threadId,
          body: payload.body,
          type: 'user',
          senderUserId: useAuthStore.getState().user?.id,
          createdAt: new Date().toISOString(),
        },
      ]);
    });

    source.addEventListener('agent.state_change', (event) => {
      const payload = JSON.parse((event as MessageEvent).data) as {
        from: AIThreadState['state'];
        to: AIThreadState['state'];
        agent: 'context_analyzer' | 'planner';
      };

      setStreamingAgentRole(payload.agent);

      if (!threadId) return;

      setThreadState((previous) => {
        const base = previous ?? emptyState(threadId!);
        return {
          ...base,
          state: payload.to,
        };
      });
    });

    source.addEventListener('context.update', (event) => {
      const payload = JSON.parse((event as MessageEvent).data) as {
        contextMap: AIThreadState['contextMap'];
        completeness: {
          complete: boolean;
          completionPercent: number;
          missingDimensions: string[];
        };
      };

      if (!threadId) return;

      setThreadState((previous) => {
        const base = previous ?? emptyState(threadId!);
        return {
          ...base,
          contextMap: payload.contextMap,
        };
      });

      setContextCompletionPercent(payload.completeness.completionPercent);
      setMissingDimensions(payload.completeness.missingDimensions);
    });

    source.addEventListener('plan.phase', (event) => {
      const payload = JSON.parse((event as MessageEvent).data) as {
        phaseNumber: number;
        content: PlannerPhase;
      };

      setStreamingAgentRole('planner');
      setStreamingPhases((previous) => {
        const filtered = previous.filter((item) => item.phase_number !== payload.phaseNumber);
        return [...filtered, payload.content].sort((a, b) => a.phase_number - b.phase_number);
      });
    });

    source.addEventListener('token', (event) => {
      const payload = JSON.parse((event as MessageEvent).data) as { token: string };
      streamBufferRef.current += payload.token;
      setStreamingText(streamBufferRef.current);

      const container = messageContainerRef.current;
      if (container && isNearBottom(container)) {
        autoScrollRef.current = true;
        container.scrollTop = container.scrollHeight;
      }
    });

    source.addEventListener('message_complete', (event) => {
      const payload = JSON.parse((event as MessageEvent).data) as {
        id: string;
        threadId: string;
        body: string;
        agentRole?: 'context_analyzer' | 'planner';
        plan?: PlannerPlan;
      };

      setMessages((previous) => [
        ...previous,
        {
          id: payload.id,
          conversationId: payload.threadId,
          body: payload.body,
          type: 'ai',
          agentRole: payload.agentRole,
          metadataJson: payload.plan ? { plan: payload.plan } : null,
          createdAt: new Date().toISOString(),
        },
      ]);

      if (payload.plan) {
        setActivePlan(payload.plan);
      }

      streamBufferRef.current = '';
      setStreamingText('');
      setStreaming(false);
      setStreamingAgentRole(null);
      setStreamingPhases([]);
      source.close();
      eventSourceRef.current = null;

      void loadThreads();
      void loadThreadState(payload.threadId);
    });

    source.addEventListener('done', () => {
      setStreaming(false);
      setStreamingText('');
      setStreamingAgentRole(null);
      setStreamingPhases([]);
      source.close();
      eventSourceRef.current = null;
    });

    source.addEventListener('ai_error', (event) => {
      let errorMessage = 'AI service is currently unavailable. Please try again.';
      try {
        const payload = JSON.parse((event as MessageEvent).data) as { message?: string };
        if (payload.message) errorMessage = payload.message;
      } catch {
        // Keep default error message when payload parsing fails.
      }

      setMessages((previous) => [
        ...previous,
        {
          id: `ai-error-${Date.now()}`,
          conversationId: threadId!,
          body: `AI error: ${errorMessage}`,
          type: 'ai',
          agentRole: streamingAgentRole,
          createdAt: new Date().toISOString(),
        },
      ]);

      setStreaming(false);
      streamBufferRef.current = '';
      setStreamingText('');
      setStreamingAgentRole(null);
      setStreamingPhases([]);
      source.close();
      eventSourceRef.current = null;
    });

    source.addEventListener('error', () => {
      setStreaming(false);
      setStreamingText('');
      setStreamingAgentRole(null);
      setStreamingPhases([]);
      source.close();
      eventSourceRef.current = null;
    });
  }

  return (
    <div className="grid h-[calc(100vh-6rem)] min-h-0 grid-cols-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm md:grid-cols-[280px_1fr]">
      <AIThreadPanel
        threads={threads}
        selectedThreadId={activeThreadId}
        onSelect={setActiveThreadId}
        onCreate={createThread}
      />

      <section className="flex h-full min-h-0 flex-col">
        <header className="border-b border-slate-200 px-4 py-3">
          <h1 className="text-sm font-semibold text-slate-800">AI Chat</h1>
          <p className="text-xs text-slate-500">
            Dual-agent mode: Context Analyzer → Planner ({threadState?.state ?? 'INIT'})
          </p>
        </header>

        <div
          ref={messageContainerRef}
          onScroll={(event) => {
            autoScrollRef.current = isNearBottom(event.currentTarget);
          }}
          className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-slate-50 p-4"
        >
          {threadState &&
          (threadState.state === 'CONTEXT_GATHERING' ||
            threadState.state === 'CONTEXT_COMPLETE' ||
            threadState.state === 'INIT') ? (
            <ContextProgressCard
              contextMap={threadState.contextMap}
              completionPercent={contextCompletionPercent}
              missingDimensions={missingDimensions}
            />
          ) : null}

          {loading ? <p className="text-sm text-slate-500">Loading thread...</p> : null}

          {messages.map((message) => (
            <AIMessageBubble
              key={message.id}
              body={message.body}
              type={message.type}
              agentRole={message.agentRole}
              createdAt={message.createdAt}
            />
          ))}

          {streaming ? (
            <AIMessageBubble
              body={streamingText || 'Thinking'}
              type="ai"
              agentRole={streamingAgentRole}
              typing
            />
          ) : null}

          {!loading && messages.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">
              Share your goal and ConnectAI will gather context first, then build a phased plan.
            </div>
          ) : null}

          {streamingPlan ? <PlanCard plan={streamingPlan} /> : null}
          {!streamingPlan && activePlan ? <PlanCard plan={activePlan} /> : null}
        </div>

        <AIInput
          onSend={sendMessage}
          disabled={!activeThreadId || streaming}
          revisionMode={revisionMode}
          placeholder={revisionMode ? 'Ask to adjust your plan…' : 'Describe your goal and timeline...'}
        />
      </section>
    </div>
  );
}
