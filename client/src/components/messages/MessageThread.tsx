import type { Message } from '../../types';

type MessageThreadProps = {
  messages: Message[];
  currentUserId: string;
};

export default function MessageThread({ messages, currentUserId }: MessageThreadProps) {
  return (
    <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-4">
      {messages.map((message) => {
        const mine = message.senderUserId === currentUserId;

        return (
          <div key={message.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[75%] rounded-2xl px-3 py-2 text-sm shadow-sm ${
                mine ? 'bg-brand-600 text-white' : 'border border-slate-200 bg-white text-slate-800'
              }`}
            >
              <p className="whitespace-pre-wrap">{message.body}</p>
              <p className={`mt-1 text-[10px] ${mine ? 'text-brand-100' : 'text-slate-400'}`}>
                {new Date(message.createdAt).toLocaleTimeString()}
              </p>
            </div>
          </div>
        );
      })}

      {messages.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">
          No messages yet. Start the conversation.
        </div>
      ) : null}
    </div>
  );
}
