import { useState } from 'react';
import type { PlannerPhase } from '../../types';

type PhaseItemProps = {
  phase: PlannerPhase;
};

export default function PhaseItem({ phase }: PhaseItemProps) {
  const [open, setOpen] = useState(phase.phase_number === 1);

  return (
    <article className="rounded-lg border border-slate-200 bg-white">
      <button
        type="button"
        onClick={() => setOpen((previous) => !previous)}
        className="flex w-full items-center justify-between px-3 py-2 text-left"
      >
        <div>
          <p className="text-sm font-semibold text-slate-900">
            Phase {phase.phase_number}: {phase.title}
          </p>
          <p className="text-xs text-slate-500">{phase.duration}</p>
        </div>
        <span className="text-xs text-slate-500">{open ? 'Hide' : 'Show'}</span>
      </button>

      {open ? (
        <div className="border-t border-slate-200 px-3 py-2 text-sm">
          {phase.objectives.length > 0 ? (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Objectives</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-slate-700">
                {phase.objectives.map((objective) => (
                  <li key={objective}>{objective}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="mt-3 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Action Items</p>
            {phase.action_items.map((item, index) => (
              <div key={`${item.task}-${index}`} className="rounded-md border border-slate-200 bg-slate-50 p-2">
                <p className="text-sm font-semibold text-slate-900">{item.task}</p>
                <p className="mt-1 text-sm text-slate-700">{item.details}</p>
                <p className="mt-1 text-xs text-slate-500">Estimated Time: {item.time_estimate}</p>
                {item.resources.length > 0 ? (
                  <p className="mt-1 text-xs text-slate-500">Resources: {item.resources.join(', ')}</p>
                ) : null}
              </div>
            ))}
          </div>

          <p className="mt-3 rounded-md bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700">
            Milestone: {phase.milestone}
          </p>
        </div>
      ) : null}
    </article>
  );
}
