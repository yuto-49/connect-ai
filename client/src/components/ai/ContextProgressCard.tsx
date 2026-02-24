import type { ContextMap } from '../../types';

type ContextProgressCardProps = {
  contextMap: ContextMap;
  completionPercent: number;
  missingDimensions: string[];
};

const labels: Array<{ key: keyof ContextMap; label: string }> = [
  { key: 'goal', label: 'Goal' },
  { key: 'timeline', label: 'Timeline' },
  { key: 'current_role', label: 'Current Role' },
  { key: 'years_of_experience', label: 'Experience' },
  { key: 'education', label: 'Education' },
  { key: 'relevant_skills', label: 'Skills' },
  { key: 'skill_gaps', label: 'Skill Gaps' },
  { key: 'location_preference', label: 'Location' },
  { key: 'constraints', label: 'Constraints' },
  { key: 'motivation', label: 'Motivation' },
];

function isFilled(contextMap: ContextMap, key: keyof ContextMap): boolean {
  const value = contextMap[key];

  if (Array.isArray(value)) {
    return value.length > 0;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value);
  }

  if (typeof value === 'string') {
    return value.trim().length > 0;
  }

  return Boolean(value);
}

export default function ContextProgressCard({
  contextMap,
  completionPercent,
  missingDimensions,
}: ContextProgressCardProps) {
  return (
    <section className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-indigo-900">Context Gathering Progress</h3>
          <p className="text-[11px] text-indigo-700">ConnectAI is collecting details before planning.</p>
        </div>
        <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-indigo-700">
          {completionPercent}%
        </span>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-1 text-[11px] sm:grid-cols-3">
        {labels.map((item) => {
          const filled = isFilled(contextMap, item.key);
          return (
            <span
              key={item.label}
              className={`rounded-md border px-2 py-1 ${
                filled
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              {item.label} {filled ? '✓' : '○'}
            </span>
          );
        })}
      </div>

      {missingDimensions.length > 0 ? (
        <p className="mt-2 text-[11px] text-indigo-700">
          Missing: {missingDimensions.join(', ')}
        </p>
      ) : null}
    </section>
  );
}
