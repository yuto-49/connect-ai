import type { ConversationItem } from '../../types';

type ConversationListProps = {
  conversations: ConversationItem[];
  selectedConversationId: string | null;
  onSelect: (conversationId: string) => void;
};

export default function ConversationList({
  conversations,
  selectedConversationId,
  onSelect,
}: ConversationListProps) {
  return (
    <aside className="h-full overflow-y-auto border-r border-slate-200 bg-white">
      <div className="border-b border-slate-200 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-800">Conversations</h2>
      </div>

      <ul className="divide-y divide-slate-100">
        {conversations.map((conversation) => {
          const selected = conversation.id === selectedConversationId;
          const peer = conversation.peer;

          return (
            <li key={conversation.id}>
              <button
                type="button"
                onClick={() => onSelect(conversation.id)}
                className={`w-full px-4 py-3 text-left transition ${
                  selected ? 'bg-brand-50' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-medium text-slate-800">
                    {peer?.fullName ?? conversation.title ?? 'Direct Message'}
                  </p>
                  {peer ? (
                    <span
                      className={`inline-block h-2.5 w-2.5 rounded-full ${
                        conversation.peerOnline ? 'bg-emerald-500' : 'bg-slate-300'
                      }`}
                    />
                  ) : null}
                </div>
                <p className="mt-1 truncate text-xs text-slate-500">
                  {conversation.lastMessage?.body ?? 'No messages yet'}
                </p>
              </button>
            </li>
          );
        })}

        {conversations.length === 0 ? (
          <li className="px-4 py-6 text-sm text-slate-500">No conversations yet.</li>
        ) : null}
      </ul>
    </aside>
  );
}
