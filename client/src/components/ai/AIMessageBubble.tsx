import type { MessageType } from '../../types';
import AgentLabel from './AgentLabel';

type AIMessageBubbleProps = {
  body: string;
  type: MessageType;
  agentRole?: 'context_analyzer' | 'planner' | null;
  createdAt?: string;
  typing?: boolean;
};

export default function AIMessageBubble({
  body,
  type,
  agentRole,
  createdAt,
  typing,
}: AIMessageBubbleProps) {
  const isAI = type === 'ai';

  return (
    <div className={`flex ${isAI ? 'justify-start' : 'justify-end'}`}>
      <div
        className={`max-w-[78%] rounded-2xl px-3 py-2 text-sm shadow-sm ${
          isAI ? 'border border-slate-200 bg-white text-slate-800' : 'bg-brand-600 text-white'
        }`}
      >
        {isAI ? <AgentLabel agentRole={agentRole} /> : null}
        <p className="whitespace-pre-wrap break-words leading-6">{body}</p>

        {typing ? (
          <div className="typing-dots mt-1 text-xs text-slate-400">
            <span>.</span>
            <span>.</span>
            <span>.</span>
          </div>
        ) : (
          <p className={`mt-1 text-[10px] ${isAI ? 'text-slate-400' : 'text-brand-100'}`}>
            {createdAt ? new Date(createdAt).toLocaleTimeString() : ''}
          </p>
        )}
      </div>
    </div>
  );
}
