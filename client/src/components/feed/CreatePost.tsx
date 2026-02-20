import { FormEvent, useState } from 'react';
import api from '../../api/axios';
import type { Post } from '../../types';

type CreatePostProps = {
  onCreated: (post: Post) => void;
};

export default function CreatePost({ onCreated }: CreatePostProps) {
  const [body, setBody] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!body.trim()) return;

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('body', body);
      formData.append('visibility', 'public');
      if (file) {
        formData.append('image', file);
      }

      const response = await api.post('/api/posts', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      onCreated(response.data as Post);
      setBody('');
      setFile(null);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <textarea
        value={body}
        onChange={(event) => setBody(event.target.value)}
        placeholder="Share a professional update..."
        className="h-24 w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
      />

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <label className="cursor-pointer rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-100">
          Add image
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </label>

        <button
          type="submit"
          disabled={submitting || !body.trim()}
          className="rounded-md bg-brand-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
        >
          {submitting ? 'Posting...' : 'Post'}
        </button>
      </div>

      {file ? <p className="mt-2 text-xs text-slate-500">Selected: {file.name}</p> : null}
    </form>
  );
}
