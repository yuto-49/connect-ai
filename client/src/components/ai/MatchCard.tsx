import { useRef, useState } from 'react';
import type { MatchCardItem } from '../../types';

type MatchCardProps = {
  match: MatchCardItem;
  onConnect: (targetUserId: string, candidateId: string) => void;
  onDismiss: (targetUserId: string, candidateId: string) => void;
  onClickFeedback: (candidateId: string, dwellMs: number) => void;
};

function matchStrength(score: number): string {
  if (score >= 0.7) return 'Strong Match';
  if (score >= 0.4) return 'Good Match';
  return 'Possible Match';
}

function reasonLines(reasons: Record<string, unknown>): string[] {
  const lines: string[] = [];

  const sharedSkillGaps = reasons.sharedSkillGaps;
  if (Array.isArray(sharedSkillGaps) && sharedSkillGaps.length > 0) {
    lines.push(`You both want to improve: ${sharedSkillGaps.join(', ')}`);
  }

  if (typeof reasons.intent === 'string') {
    lines.push(`Both planning: ${reasons.intent.replace('_', ' ')}`);
  }

  if (typeof reasons.timelineBucket === 'string') {
    lines.push(`Similar timeline: ${reasons.timelineBucket.replace('_', ' ')}`);
  }

  if (reasons.phaseOverlap === true) {
    lines.push('Currently in similar plan phases');
  }

  if (lines.length === 0) {
    lines.push('The system found overlapping plan characteristics.');
  }

  return lines;
}

export default function MatchCard({
  match,
  onConnect,
  onDismiss,
  onClickFeedback,
}: MatchCardProps) {
  const [expanded, setExpanded] = useState(false);
  const openedAtRef = useRef<number | null>(null);

  const reasons = reasonLines(match.reasons);

  function toggleExpanded() {
    if (!expanded) {
      openedAtRef.current = Date.now();
      setExpanded(true);
      return;
    }

    const openedAt = openedAtRef.current;
    if (openedAt) {
      onClickFeedback(match.candidateId, Date.now() - openedAt);
    }

    openedAtRef.current = null;
    setExpanded(false);
  }

  return (
    <article className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-slate-800">{match.targetUser.fullName}</p>
          <p className="text-xs text-slate-500">{match.targetUser.headline ?? 'No headline'}</p>
        </div>
        <div className="text-right">
          <p className="text-xs font-semibold text-emerald-700">{matchStrength(match.score)}</p>
          <p className="text-xs text-slate-500">{Math.round(match.score * 100)}%</p>
        </div>
      </div>

      <ul className="mt-2 space-y-1 text-xs text-slate-600">
        {reasons.slice(0, expanded ? reasons.length : 2).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>

      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onConnect(match.targetUser.id, match.candidateId)}
          className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
        >
          Connect
        </button>
        <button
          type="button"
          onClick={() => onDismiss(match.targetUser.id, match.candidateId)}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
        >
          Dismiss
        </button>
        <button
          type="button"
          onClick={toggleExpanded}
          className="ml-auto text-xs text-indigo-600 hover:text-indigo-700"
        >
          {expanded ? 'Less' : 'Why matched?'}
        </button>
      </div>
    </article>
  );
}
