import { FormEvent, useEffect, useState } from 'react';
import api from '../../api/axios';
import type { Comment } from '../../types';

type CommentDrawerProps = {
  open: boolean;
  postId: string | null;
  onClose: () => void;
};

export default function CommentDrawer({ open, postId, onClose }: CommentDrawerProps) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !postId) return;

    let cancelled = false;

    async function loadComments() {
      setLoading(true);
      try {
        const response = await api.get('/api/posts/' + postId + '/comments');
        if (!cancelled) {
          setComments((response.data.items ?? []) as Comment[]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadComments();

    return () => {
      cancelled = true;
    };
  }, [open, postId]);

  async function submitComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!postId || !body.trim()) return;

    const response = await api.post('/api/posts/' + postId + '/comments', { body: body.trim() });
    setComments((previous) => [...previous, response.data as Comment]);
    setBody('');
  }

  return (
    <div className={`fixed inset-y-0 right-0 z-50 w-full max-w-md bg-white shadow-xl transition ${open ? 'translate-x-0' : 'translate-x-full'}`}>
      <div className="flex h-full flex-col">
        <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h3 className="text-sm font-semibold text-slate-800">Comments</h3>
          <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-600">
            Close
          </button>
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {loading ? <p className="text-sm text-slate-500">Loading...</p> : null}
          {!loading && comments.length === 0 ? <p className="text-sm text-slate-500">No comments yet.</p> : null}

          {comments.map((comment) => (
            <div key={comment.id} className="rounded-lg border border-slate-200 p-3">
              <p className="text-xs font-semibold text-slate-700">{comment.author.fullName}</p>
              <p className="mt-1 text-sm text-slate-800">{comment.body}</p>
              <p className="mt-2 text-xs text-slate-400">{new Date(comment.createdAt).toLocaleString()}</p>
            </div>
          ))}
        </div>

        <form onSubmit={submitComment} className="border-t border-slate-200 p-4">
          <textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Add a comment"
            className="h-20 w-full resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button type="submit" className="mt-2 rounded-md bg-brand-600 px-3 py-1.5 text-sm text-white hover:bg-brand-700">
            Submit
          </button>
        </form>
      </div>
    </div>
  );
}
