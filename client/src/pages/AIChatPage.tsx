import { useEffect, useRef, useState } from 'react';
import api from '../api/axios';
import AIInput from '../components/ai/AIInput';
import AIMessageBubble from '../components/ai/AIMessageBubble';
import AIThreadPanel from '../components/ai/AIThreadPanel';
import { useAuthStore } from '../store/authStore';
import { useChatStore } from '../store/chatStore';
import type { AIThread, Message } from '../types';

const apiBase = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';

export default function AIChatPage() {
  const token = useAuthStore((state) => state.accessToken);
  const activeThreadId = useChatStore((state) => state.activeAIThreadId);
  const setActiveThreadId = useChatStore((state) => state.setActiveAIThreadId);

  const [threads, setThreads] = useState<AIThread[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streaming, setStreaming] = useState(false);

  const eventSourceRef = useRef<EventSource | null>(null);
  const streamBufferRef = useRef('');

  async function loadThreads() {
    const response = await api.get('/api/ai/threads');
    const items = (response.data.items ?? []) as AIThread[];

    if (items.length === 0) {
      const created = await api.post('/api/ai/threads', { title: 'Career Assistant' });
      const thread = created.data as AIThread;
      setThreads([thread]);
      setActiveThreadId(thread.id);
      return;
    }

    setThreads(items);

    if (!activeThreadId) {
      setActiveThreadId(items[0].id);
    }
  }

  async function loadMessages(threadId: string) {
    setLoading(true);
    try {
      const response = await api.get(`/api/ai/threads/${threadId}/messages`);
      setMessages((response.data.items ?? []) as Message[]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadThreads();

    return () => {
      eventSourceRef.current?.close();
    };
  }, []);

  useEffect(() => {
    if (!activeThreadId) return;
    void loadMessages(activeThreadId);
  }, [activeThreadId]);

  async function createThread() {
    const response = await api.post('/api/ai/threads', { title: 'Career Assistant' });
    const created = response.data as AIThread;

    setThreads((previous) => [created, ...previous]);
    setActiveThreadId(created.id);
    setMessages([]);
  }

  async function sendMessage(message: string) {
    if (!token) return;

    let threadId = activeThreadId;
    if (!threadId) {
      await createThread();
      threadId = useChatStore.getState().activeAIThreadId;
    }

    if (!threadId) return;

    eventSourceRef.current?.close();
    setStreaming(true);
    setStreamingText('');
    streamBufferRef.current = '';

    const url = `${apiBase}/api/ai/chat?token=${encodeURIComponent(token)}&threadId=${encodeURIComponent(
      threadId,
    )}&message=${encodeURIComponent(message)}`;

    const source = new EventSource(url);
    eventSourceRef.current = source;

    source.addEventListener('user_message', (event) => {
      const payload = JSON.parse((event as MessageEvent).data) as {
        id: string;
        threadId: string;
        body: string;
      };

      setMessages((previous) => [
        ...previous,
        {
          id: payload.id,
          conversationId: payload.threadId,
          body: payload.body,
          type: 'user',
          senderUserId: useAuthStore.getState().user?.id,
          createdAt: new Date().toISOString(),
        },
      ]);
    });

    source.addEventListener('token', (event) => {
      const payload = JSON.parse((event as MessageEvent).data) as { token: string };
      streamBufferRef.current += payload.token;
      setStreamingText(streamBufferRef.current);
    });

    source.addEventListener('message_complete', (event) => {
      const payload = JSON.parse((event as MessageEvent).data) as {
        id: string;
        threadId: string;
        body: string;
      };

      setMessages((previous) => [
        ...previous,
        {
          id: payload.id,
          conversationId: payload.threadId,
          body: payload.body,
          type: 'ai',
          createdAt: new Date().toISOString(),
        },
      ]);

      streamBufferRef.current = '';
      setStreamingText('');
      setStreaming(false);
      source.close();
      eventSourceRef.current = null;

      void loadThreads();
    });

    source.addEventListener('done', () => {
      setStreaming(false);
      source.close();
      eventSourceRef.current = null;
    });

    source.addEventListener('error', () => {
      if (streamBufferRef.current.trim()) {
        setMessages((previous) => [
          ...previous,
          {
            id: 'partial-' + Date.now(),
            conversationId: threadId!,
            body: streamBufferRef.current,
            type: 'ai',
            createdAt: new Date().toISOString(),
          },
        ]);
      }

      setStreaming(false);
      streamBufferRef.current = '';
      setStreamingText('');
      source.close();
      eventSourceRef.current = null;
    });
  }

  return (
    <div className="grid h-[calc(100vh-6rem)] grid-cols-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm md:grid-cols-[280px_1fr]">
      <AIThreadPanel
        threads={threads}
        selectedThreadId={activeThreadId}
        onSelect={setActiveThreadId}
        onCreate={createThread}
      />

      <section className="flex h-full flex-col">
        <header className="border-b border-slate-200 px-4 py-3">
          <h1 className="text-sm font-semibold text-slate-800">AI Chat</h1>
          <p className="text-xs text-slate-500">Career and networking assistant powered by Anthropic</p>
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-4">
          {loading ? <p className="text-sm text-slate-500">Loading thread...</p> : null}

          {messages.map((message) => (
            <AIMessageBubble
              key={message.id}
              body={message.body}
              type={message.type}
              createdAt={message.createdAt}
            />
          ))}

          {streaming ? (
            <AIMessageBubble
              body={streamingText || 'Thinking'}
              type="ai"
              typing
            />
          ) : null}

          {!loading && messages.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">
              Ask for help with profile writing, networking messages, interview prep, or career strategy.
            </div>
          ) : null}
        </div>

        <AIInput onSend={sendMessage} disabled={!activeThreadId || streaming} />
      </section>
    </div>
  );
}
