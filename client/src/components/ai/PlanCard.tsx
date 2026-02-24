import PhaseItem from './PhaseItem';
import type { PlannerPlan } from '../../types';

type PlanCardProps = {
  plan: PlannerPlan;
};

export default function PlanCard({ plan }: PlanCardProps) {
  return (
    <section className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
      <header>
        <h3 className="text-sm font-semibold text-emerald-900">{plan.plan_title}</h3>
        <p className="mt-1 text-xs text-emerald-700">{plan.goal_summary}</p>
        <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
          <span className="rounded-full border border-emerald-300 bg-white px-2 py-0.5 text-emerald-700">
            Total: {plan.total_duration}
          </span>
          <span className="rounded-full border border-emerald-300 bg-white px-2 py-0.5 text-emerald-700">
            Weekly: {plan.weekly_time_commitment}
          </span>
        </div>
      </header>

      <div className="mt-3 space-y-2">
        {plan.phases.map((phase) => (
          <PhaseItem key={phase.phase_number} phase={phase} />
        ))}
      </div>

      {plan.risk_factors.length > 0 ? (
        <footer className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">Risk Factors</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-amber-700">
            {plan.risk_factors.map((risk) => (
              <li key={risk}>{risk}</li>
            ))}
          </ul>
        </footer>
      ) : null}
    </section>
  );
}
