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
    <aside className="flex h-full min-h-0 flex-col border-r border-slate-200 bg-white">
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3">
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

      <ul className="min-h-0 flex-1 overflow-y-auto divide-y divide-slate-100">
        {threads.map((thread) => (
          <li key={thread.id}>
            <button
              type="button"
              onClick={() => onSelect(thread.id)}
              className={`w-full px-4 py-3 text-left ${
                selectedThreadId === thread.id ? 'bg-brand-50' : 'hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-sm font-medium text-slate-800">{thread.title}</p>
                {thread.hasPlan ? (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    Plan
                  </span>
                ) : null}
              </div>
              <p className="mt-1 truncate text-xs text-slate-500">{thread.lastMessage?.body ?? 'No messages yet'}</p>
              {thread.state ? <p className="mt-1 text-[10px] text-slate-400">{thread.state}</p> : null}
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
