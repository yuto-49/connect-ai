import api from './axios';
import type { MatchCardItem, MatchVisibilitySettings } from '../types';

export async function fetchMatches(threadId: string): Promise<MatchCardItem[]> {
  const response = await api.get(`/api/ai/threads/${threadId}/matches`);
  return (response.data.matches ?? []) as MatchCardItem[];
}

export async function dismissMatch(threadId: string, targetUserId: string): Promise<void> {
  await api.post(`/api/ai/threads/${threadId}/matches/${targetUserId}/dismiss`);
}

export async function connectMatch(threadId: string, targetUserId: string): Promise<string | null> {
  const response = await api.post(`/api/ai/threads/${threadId}/matches/${targetUserId}/connect`);
  const connectionRequestId = response.data.connectionRequestId;
  return typeof connectionRequestId === 'string' ? connectionRequestId : null;
}

export async function updateMatchVisibility(
  threadId: string,
  payload: Partial<MatchVisibilitySettings>,
): Promise<MatchVisibilitySettings> {
  const response = await api.patch(`/api/ai/threads/${threadId}/match-visibility`, payload);

  return {
    allowPlanMatching: Boolean(response.data.allowPlanMatching),
    planVisibility: response.data.planVisibility as MatchVisibilitySettings['planVisibility'],
    redactedFields: Array.isArray(response.data.redactedFields)
      ? (response.data.redactedFields as string[])
      : [],
  };
}

export async function logMatchFeedback(
  threadId: string,
  candidateId: string,
  payload: {
    action: 'shown' | 'clicked' | 'dismissed' | 'connected' | 'useful_yes' | 'useful_no';
    rating?: number;
    comment?: string;
  },
): Promise<void> {
  await api.post(`/api/ai/threads/${threadId}/matches/${candidateId}/feedback`, payload);
}
