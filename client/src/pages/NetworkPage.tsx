import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/axios';
import type { UserSummary } from '../types';

type ConnectionState = Record<string, 'idle' | 'requested' | 'error'>;

export default function NetworkPage() {
  const navigate = useNavigate();
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [connectionState, setConnectionState] = useState<ConnectionState>({});

  async function loadUsers() {
    setLoading(true);
    try {
      const response = await api.get('/api/network/discover', { params: { limit: 30 } });
      setUsers((response.data.items ?? []) as UserSummary[]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadUsers();
  }, []);

  async function sendConnectionRequest(userId: string) {
    setConnectionState((previous) => ({ ...previous, [userId]: 'idle' }));

    try {
      await api.post(`/api/connections/${userId}/request`);
      setConnectionState((previous) => ({ ...previous, [userId]: 'requested' }));
    } catch {
      setConnectionState((previous) => ({ ...previous, [userId]: 'error' }));
    }
  }

  async function startDM(userId: string) {
    const response = await api.post('/api/messages/conversations', { peerUserId: userId });
    const conversationId = response.data.conversationId as string;
    navigate(`/messages?conversationId=${conversationId}`);
  }

  return (
    <div className="space-y-4">
      <header className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h1 className="text-lg font-semibold text-slate-900">Network</h1>
        <p className="text-sm text-slate-500">Discover and connect with professionals.</p>
      </header>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        {loading ? <p className="text-sm text-slate-500">Loading...</p> : null}

        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {users.map((user) => {
            const state = connectionState[user.id] ?? 'idle';

            return (
              <article key={user.id} className="rounded-lg border border-slate-200 p-3">
                <p className="text-sm font-semibold text-slate-800">{user.fullName}</p>
                <p className="text-xs text-slate-500">{user.headline ?? 'ConnectAI member'}</p>
                <p className="mt-1 text-xs text-slate-400">{user.location ?? 'Location unavailable'}</p>

                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void sendConnectionRequest(user.id);
                    }}
                    disabled={state === 'requested'}
                    className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                  >
                    {state === 'requested' ? 'Requested' : 'Connect'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      void startDM(user.id);
                    }}
                    className="rounded-md bg-brand-600 px-2 py-1 text-xs text-white hover:bg-brand-700"
                  >
                    Message
                  </button>
                </div>

                {state === 'error' ? <p className="mt-2 text-xs text-red-600">Could not send request.</p> : null}
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
