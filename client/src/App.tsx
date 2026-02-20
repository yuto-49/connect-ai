import { FormEvent, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import api from './api/axios';
import AppShell from './components/layout/AppShell';
import FeedPage from './pages/FeedPage';
import MessagesPage from './pages/MessagesPage';
import AIChatPage from './pages/AIChatPage';
import ProfilePage from './pages/ProfilePage';
import NetworkPage from './pages/NetworkPage';
import NotificationsPage from './pages/NotificationsPage';
import { useAuthStore } from './store/authStore';
import type { UserProfile } from './types';

function AuthPage() {
  const navigate = useNavigate();
  const setAuth = useAuthStore((state) => state.setAuth);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('alice@connectai.dev');
  const [password, setPassword] = useState('password123');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login'
          ? { email, password }
          : { email, password, fullName: fullName.trim() || 'ConnectAI User' };

      const response = await api.post(endpoint, payload);
      const data = response.data as {
        user: UserProfile;
        accessToken: string;
        refreshToken: string;
      };

      setAuth({
        user: data.user,
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
      });

      navigate('/');
    } catch (requestError: unknown) {
      const fallback = 'Authentication failed';
      if (
        typeof requestError === 'object' &&
        requestError !== null &&
        'response' in requestError &&
        typeof (requestError as { response?: { data?: { error?: string } } }).response?.data?.error === 'string'
      ) {
        setError((requestError as { response: { data: { error: string } } }).response.data.error);
      } else {
        setError(fallback);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-slate-100 to-white p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">ConnectAI</h1>
        <p className="mt-1 text-sm text-slate-500">Professional network + AI copilot</p>

        <div className="mt-4 flex rounded-lg bg-slate-100 p-1 text-sm">
          <button
            type="button"
            className={`flex-1 rounded-md px-3 py-2 ${mode === 'login' ? 'bg-white shadow-sm' : ''}`}
            onClick={() => setMode('login')}
          >
            Login
          </button>
          <button
            type="button"
            className={`flex-1 rounded-md px-3 py-2 ${mode === 'register' ? 'bg-white shadow-sm' : ''}`}
            onClick={() => setMode('register')}
          >
            Register
          </button>
        </div>

        <form className="mt-4 space-y-3" onSubmit={handleSubmit}>
          {mode === 'register' && (
            <input
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              placeholder="Full name"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          )}

          <input
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="Email"
            type="email"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />

          <input
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Password"
            type="password"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />

          {error ? <p className="text-sm text-red-600">{error}</p> : null}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {loading ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <p className="mt-4 text-xs text-slate-500">
          Demo account: <span className="font-medium">alice@connectai.dev / password123</span>
        </p>
      </div>
    </div>
  );
}

function ProtectedApp() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<FeedPage />} />
        <Route path="/network" element={<NetworkPage />} />
        <Route path="/messages" element={<MessagesPage />} />
        <Route path="/ai-chat" element={<AIChatPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/profile/:userId" element={<ProfilePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  );
}

export default function App() {
  const accessToken = useAuthStore((state) => state.accessToken);
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);

  useEffect(() => {
    async function bootstrapCurrentUser() {
      if (!accessToken || user) return;

      try {
        const response = await api.get('/api/auth/me');
        setUser(response.data.user as UserProfile);
      } catch {
        useAuthStore.getState().clearAuth();
      }
    }

    void bootstrapCurrentUser();
  }, [accessToken, setUser, user]);

  if (!accessToken) {
    return <AuthPage />;
  }

  return <ProtectedApp />;
}
