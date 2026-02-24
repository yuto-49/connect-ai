import { FormEvent, useState } from 'react';
import PlanRevisionPrompt from './PlanRevisionPrompt';

type AIInputProps = {
  onSend: (message: string) => Promise<void>;
  disabled?: boolean;
  placeholder?: string;
  revisionMode?: boolean;
};

export default function AIInput({
  onSend,
  disabled,
  placeholder,
  revisionMode = false,
}: AIInputProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = text.trim();
    if (!message || disabled || sending) return;

    setSending(true);
    try {
      await onSend(message);
      setText('');
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="border-t border-slate-200 bg-white p-3">
      <div className="flex gap-2">
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={placeholder ?? 'Ask ConnectAI assistant...'}
          className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={disabled || sending || !text.trim()}
          className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
        >
          {sending ? '...' : 'Send'}
        </button>
      </div>
      <PlanRevisionPrompt revisionMode={revisionMode} />
    </form>
  );
}
