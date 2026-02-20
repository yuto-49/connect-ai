import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import api from '../api/axios';
import ConnectionList from '../components/profile/ConnectionList';
import ProfileHeader from '../components/profile/ProfileHeader';
import { useAuthStore } from '../store/authStore';
import type { UserProfile, UserSummary } from '../types';

export default function ProfilePage() {
  const params = useParams();
  const authUser = useAuthStore((state) => state.user);
  const setAuthUser = useAuthStore((state) => state.setUser);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [connections, setConnections] = useState<UserSummary[]>([]);
  const [loading, setLoading] = useState(false);

  const viewingUserId = params.userId;
  const isOwnProfile = useMemo(() => {
    if (!authUser) return false;
    if (!viewingUserId) return true;
    return viewingUserId === authUser.id;
  }, [authUser, viewingUserId]);

  async function loadProfile() {
    setLoading(true);
    try {
      const endpoint = viewingUserId ? `/api/users/${viewingUserId}` : '/api/users/me';
      const response = await api.get(endpoint);
      const data = response.data as UserProfile;
      setProfile(data);

      const connectionResponse = await api.get(`/api/users/${data.id}/connections`);
      setConnections((connectionResponse.data.items ?? []) as UserSummary[]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadProfile();
  }, [viewingUserId]);

  async function handleSave(payload: Partial<UserProfile>) {
    const response = await api.patch('/api/users/me', payload);
    const updated = response.data as UserProfile;
    setProfile((previous) => ({ ...(previous ?? {}), ...updated }));

    if (authUser) {
      setAuthUser({ ...authUser, ...updated });
    }
  }

  async function handleUploadAvatar(file: File) {
    const formData = new FormData();
    formData.append('avatar', file);

    const response = await api.post('/api/users/me/avatar', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });

    const avatarUrl = response.data.avatarUrl as string;
    setProfile((previous) => (previous ? { ...previous, avatarUrl } : previous));
    if (authUser) {
      setAuthUser({ ...authUser, avatarUrl });
    }
  }

  if (loading || !profile) {
    return <div className="rounded-lg bg-white p-6 text-sm text-slate-500">Loading profile...</div>;
  }

  return (
    <div className="space-y-4">
      <ProfileHeader
        profile={profile}
        isOwnProfile={isOwnProfile}
        onSave={handleSave}
        onUploadAvatar={handleUploadAvatar}
      />

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-sm font-semibold text-slate-800">Recent posts</h2>

        {profile.posts?.length ? (
          <div className="grid gap-3 md:grid-cols-2">
            {profile.posts.map((post) => (
              <article key={post.id} className="rounded-lg border border-slate-200 p-3">
                <p className="text-sm text-slate-800">{post.body}</p>
                <p className="mt-2 text-xs text-slate-500">
                  {post.likeCount} likes • {post.commentCount} comments
                </p>
              </article>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-500">No posts yet.</p>
        )}
      </section>

      <ConnectionList connections={connections} />
    </div>
  );
}
