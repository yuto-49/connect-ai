import { useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { useSearchParams } from 'react-router-dom';
import api from '../api/axios';
import ConversationList from '../components/messages/ConversationList';
import MessageInput from '../components/messages/MessageInput';
import MessageThread from '../components/messages/MessageThread';
import { useAuthStore } from '../store/authStore';
import { useChatStore } from '../store/chatStore';
import type { ConversationItem, Message } from '../types';

const apiBase = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';

export default function MessagesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialConversationId = searchParams.get('conversationId');

  const user = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.accessToken);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);

  const selectedConversationId = useChatStore((state) => state.activeConversationId);
  const setSelectedConversationId = useChatStore((state) => state.setActiveConversationId);
  const incrementUnread = useChatStore((state) => state.incrementUnreadNotifications);

  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    if (initialConversationId && !selectedConversationId) {
      setSelectedConversationId(initialConversationId);
    }
  }, [initialConversationId, selectedConversationId, setSelectedConversationId]);

  async function loadConversations() {
    const response = await api.get('/api/messages/conversations');
    const items = (response.data.items ?? []) as ConversationItem[];

    setConversations(items);

    if (!selectedConversationId && items.length > 0) {
      setSelectedConversationId(items[0].id);
      setSearchParams({ conversationId: items[0].id });
    }
  }

  async function loadMessages(conversationId: string) {
    setLoading(true);
    try {
      const response = await api.get(`/api/messages/${conversationId}`);
      setMessages((response.data.items ?? []) as Message[]);
      await api.post(`/api/messages/${conversationId}/read`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadConversations();
  }, []);

  useEffect(() => {
    if (!selectedConversationId) return;
    void loadMessages(selectedConversationId);
    socketRef.current?.emit('conversation:join', selectedConversationId);
  }, [selectedConversationId]);

  useEffect(() => {
    if (!token) return;

    const socket = io(apiBase, {
      transports: ['websocket'],
      auth: { token },
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      if (selectedConversationId) {
        socket.emit('conversation:join', selectedConversationId);
      }
    });

    socket.on('dm:message', (incoming: Message & { conversationId: string }) => {
      setConversations((prev) => {
        const updated = prev.map((conversation) =>
          conversation.id === incoming.conversationId
            ? { ...conversation, lastMessage: incoming, updatedAt: incoming.createdAt }
            : conversation,
        );

        return [...updated].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      });

      if (incoming.conversationId === selectedConversationId) {
        setMessages((prev) => (prev.some((item) => item.id === incoming.id) ? prev : [...prev, incoming]));
      }
    });

    socket.on('presence:update', (payload: { userId: string; online: boolean }) => {
      setConversations((prev) =>
        prev.map((conversation) =>
          conversation.peer?.id === payload.userId
            ? {
                ...conversation,
                peerOnline: payload.online,
              }
            : conversation,
        ),
      );
    });

    socket.on('notification:new', () => {
      incrementUnread();
    });

    const interval = setInterval(() => {
      socket.emit('presence:ping');
    }, 30000);

    return () => {
      clearInterval(interval);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [incrementUnread, selectedConversationId, token]);

  async function handleSend(body: string) {
    if (!selectedConversationId) return;

    const response = await api.post(`/api/messages/${selectedConversationId}`, { body });
    const created = response.data as Message;

    setMessages((prev) => (prev.some((item) => item.id === created.id) ? prev : [...prev, created]));

    setConversations((prev) =>
      prev
        .map((conversation) =>
          conversation.id === selectedConversationId
            ? { ...conversation, lastMessage: created, updatedAt: created.createdAt }
            : conversation,
        )
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
    );
  }

  function handleSelectConversation(conversationId: string) {
    setSelectedConversationId(conversationId);
    setSearchParams({ conversationId });
    socketRef.current?.emit('conversation:join', conversationId);
  }

  const selectedConversation = useMemo(
    () => conversations.find((conversation) => conversation.id === selectedConversationId) ?? null,
    [conversations, selectedConversationId],
  );

  return (
    <div className="grid h-[calc(100vh-6rem)] grid-cols-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm md:grid-cols-[320px_1fr]">
      <ConversationList
        conversations={conversations}
        selectedConversationId={selectedConversationId}
        onSelect={handleSelectConversation}
      />

      <section className="flex h-full flex-col">
        <header className="border-b border-slate-200 px-4 py-3">
          <h1 className="text-sm font-semibold text-slate-800">
            {selectedConversation?.peer?.fullName ?? 'Messages'}
          </h1>
          <p className="text-xs text-slate-500">
            {selectedConversation?.peerOnline ? 'Online' : 'Offline'}
          </p>
        </header>

        {loading ? (
          <div className="flex flex-1 items-center justify-center text-sm text-slate-500">Loading messages...</div>
        ) : (
          <MessageThread messages={messages} currentUserId={user?.id ?? ''} />
        )}

        <MessageInput onSend={handleSend} disabled={!selectedConversationId} />
      </section>
    </div>
  );
}
