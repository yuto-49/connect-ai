import { useEffect, useState } from 'react';
import api from '../api/axios';
import { useChatStore } from '../store/chatStore';
import type { NotificationItem } from '../types';

function notificationLabel(item: NotificationItem): string {
  if (item.type === 'new_like') return 'Someone liked your post';
  if (item.type === 'new_comment') return 'Someone commented on your post';
  if (item.type === 'new_dm') return 'You have a new direct message';
  if (item.type === 'new_connection') return 'You received a connection update';
  return 'New notification';
}

export default function NotificationsPage() {
  const setUnread = useChatStore((state) => state.setUnreadNotifications);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);

  async function loadNotifications() {
    setLoading(true);
    try {
      const response = await api.get('/api/notifications', { params: { unreadOnly: false, limit: 100 } });
      setItems((response.data.items ?? []) as NotificationItem[]);
      setUnread(response.data.unreadCount ?? 0);
    } finally {
      setLoading(false);
    }
  }

  async function markAllRead() {
    await api.patch('/api/notifications/read');
    await loadNotifications();
  }

  useEffect(() => {
    void loadNotifications();
  }, []);

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Notifications</h1>
          <p className="text-sm text-slate-500">Likes, comments, and direct messages.</p>
        </div>

        <button
          type="button"
          onClick={() => {
            void markAllRead();
          }}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100"
        >
          Mark all read
        </button>
      </header>

      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        {loading ? <p className="p-4 text-sm text-slate-500">Loading...</p> : null}

        <ul className="divide-y divide-slate-100">
          {items.map((item) => (
            <li key={item.id} className={`p-4 ${item.isRead ? 'bg-white' : 'bg-brand-50/50'}`}>
              <p className="text-sm text-slate-800">{notificationLabel(item)}</p>
              <p className="mt-1 text-xs text-slate-500">{new Date(item.createdAt).toLocaleString()}</p>
            </li>
          ))}

          {!loading && items.length === 0 ? (
            <li className="p-4 text-sm text-slate-500">No notifications yet.</li>
          ) : null}
        </ul>
      </section>
    </div>
  );
}
