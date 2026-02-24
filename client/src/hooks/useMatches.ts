import { useCallback, useEffect, useRef, useState } from 'react';
import {
  connectMatch,
  dismissMatch,
  fetchMatches,
  logMatchFeedback,
} from '../api/match-api';
import type { MatchCardItem } from '../types';

export function useMatches(threadId: string | null, enabled: boolean) {
  const [matches, setMatches] = useState<MatchCardItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shownLoggedRef = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    if (!threadId || !enabled) {
      setMatches([]);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const items = await fetchMatches(threadId);
      setMatches(items);

      for (const item of items) {
        if (shownLoggedRef.current.has(item.candidateId)) continue;
        shownLoggedRef.current.add(item.candidateId);
        void logMatchFeedback(threadId, item.candidateId, { action: 'shown' });
      }
    } catch (requestError) {
      const message =
        requestError instanceof Error ? requestError.message : 'Could not load matches';
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [enabled, threadId]);

  const dismiss = useCallback(
    async (targetUserId: string, candidateId: string) => {
      if (!threadId) return;
      setMatches((previous) => previous.filter((item) => item.targetUser.id !== targetUserId));
      try {
        await dismissMatch(threadId, targetUserId);
      } catch (requestError) {
        setError(requestError instanceof Error ? requestError.message : 'Could not dismiss match');
        await load();
      }

      void logMatchFeedback(threadId, candidateId, { action: 'dismissed' });
    },
    [load, threadId],
  );

  const connect = useCallback(
    async (targetUserId: string, candidateId: string) => {
      if (!threadId) return;

      setMatches((previous) => previous.filter((item) => item.targetUser.id !== targetUserId));
      try {
        await connectMatch(threadId, targetUserId);
      } catch (requestError) {
        setError(requestError instanceof Error ? requestError.message : 'Could not connect');
        await load();
      }

      void logMatchFeedback(threadId, candidateId, { action: 'connected' });
    },
    [load, threadId],
  );

  const logClick = useCallback(
    (candidateId: string, dwellMs: number) => {
      if (!threadId) return;

      void logMatchFeedback(threadId, candidateId, {
        action: 'clicked',
        comment: `dwellMs=${dwellMs}`,
      });
    },
    [threadId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!threadId || !enabled) return;

    const interval = setInterval(() => {
      void load();
    }, 30000);

    return () => {
      clearInterval(interval);
    };
  }, [enabled, load, threadId]);

  return {
    matches,
    loading,
    error,
    reload: load,
    dismiss,
    connect,
    logClick,
  };
}
