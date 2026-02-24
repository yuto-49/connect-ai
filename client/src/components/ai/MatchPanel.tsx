import { useState } from 'react';
import MatchCard from './MatchCard';
import { useMatches } from '../../hooks/useMatches';

type MatchPanelProps = {
  threadId: string | null;
  visible: boolean;
  allowPlanMatching: boolean;
};

export default function MatchPanel({ threadId, visible, allowPlanMatching }: MatchPanelProps) {
  const [collapsed, setCollapsed] = useState(false);

  const { matches, loading, error, reload, dismiss, connect, logClick } = useMatches(
    threadId,
    visible && allowPlanMatching,
  );

  if (!visible) {
    return null;
  }

  return (
    <aside className="flex h-full min-h-0 flex-col border-l border-slate-200 bg-slate-50">
      <header className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
        <div>
          <p className="text-sm font-semibold text-slate-800">People with Similar Plans</p>
          <p className="text-[11px] text-slate-500">Suggestions update as plans are processed.</p>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((previous) => !previous)}
          className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-600 hover:bg-white"
        >
          {collapsed ? 'Open' : 'Hide'}
        </button>
      </header>

      {collapsed ? null : (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          {!allowPlanMatching ? (
            <div className="rounded-md border border-dashed border-slate-300 bg-white p-3 text-xs text-slate-600">
              Enable plan matching to find people with similar goals.
            </div>
          ) : null}

          {allowPlanMatching && loading ? (
            <div className="space-y-2">
              {[0, 1, 2].map((idx) => (
                <div key={idx} className="h-20 animate-pulse rounded-md bg-slate-200" />
              ))}
            </div>
          ) : null}

          {allowPlanMatching && !loading && error ? (
            <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <p>Couldn't load matches. Try again later.</p>
              <button
                type="button"
                onClick={() => void reload()}
                className="mt-2 rounded border border-rose-300 px-2 py-1 text-[11px]"
              >
                Retry
              </button>
            </div>
          ) : null}

          {allowPlanMatching && !loading && !error && matches.length === 0 ? (
            <div className="rounded-md border border-dashed border-slate-300 bg-white p-3 text-xs text-slate-600">
              No matches yet. Matches will appear as more users create similar plans.
            </div>
          ) : null}

          {allowPlanMatching && !loading && !error
            ? matches.map((match) => (
                <MatchCard
                  key={match.candidateId}
                  match={match}
                  onConnect={connect}
                  onDismiss={dismiss}
                  onClickFeedback={logClick}
                />
              ))
            : null}
        </div>
      )}
    </aside>
  );
}
