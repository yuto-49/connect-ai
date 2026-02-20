import type { AIThread } from '../../types';

type AIThreadPanelProps = {
  threads: AIThread[];
  selectedThreadId: string | null;
  onSelect: (threadId: string) => void;
  onCreate: () => Promise<void>;
};

export default function AIThreadPanel({
  threads,
  selectedThreadId,
  onSelect,
  onCreate,
}: AIThreadPanelProps) {
  return (
    <aside className="h-full overflow-y-auto border-r border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-800">AI Threads</h2>
        <button
          type="button"
          onClick={() => {
            void onCreate();
          }}
          className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100"
        >
          New
        </button>
      </div>

      <ul className="divide-y divide-slate-100">
        {threads.map((thread) => (
          <li key={thread.id}>
            <button
              type="button"
              onClick={() => onSelect(thread.id)}
              className={`w-full px-4 py-3 text-left ${
                selectedThreadId === thread.id ? 'bg-brand-50' : 'hover:bg-slate-50'
              }`}
            >
              <p className="truncate text-sm font-medium text-slate-800">{thread.title}</p>
              <p className="mt-1 truncate text-xs text-slate-500">{thread.lastMessage?.body ?? 'No messages yet'}</p>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
