type AgentLabelProps = {
  agentRole?: 'context_analyzer' | 'planner' | null;
};

export default function AgentLabel({ agentRole }: AgentLabelProps) {
  if (!agentRole) return null;

  const label =
    agentRole === 'context_analyzer'
      ? 'ConnectAI — Understanding your goal'
      : 'ConnectAI — Your Action Plan';

  const tone =
    agentRole === 'context_analyzer'
      ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
      : 'bg-emerald-50 text-emerald-700 border-emerald-200';

  return (
    <span className={`mb-1 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${tone}`}>
      {label}
    </span>
  );
}
