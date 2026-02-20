import type { Post } from '../../types';

type PostCardProps = {
  post: Post;
  onLike: (postId: string) => void;
  onOpenComments: (postId: string) => void;
  highlighted?: boolean;
};

export default function PostCard({ post, onLike, onOpenComments, highlighted }: PostCardProps) {
  return (
    <article
      className={`rounded-xl border bg-white p-4 shadow-sm transition ${
        highlighted ? 'border-brand-500 ring-2 ring-brand-100' : 'border-slate-200'
      }`}
      id={`post-${post.id}`}
    >
      <header className="mb-3 flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-slate-900">{post.author.fullName}</p>
          <p className="text-xs text-slate-500">{post.author.headline ?? 'ConnectAI member'}</p>
        </div>
        <time className="text-xs text-slate-400">{new Date(post.createdAt).toLocaleString()}</time>
      </header>

      <p className="whitespace-pre-wrap text-sm leading-6 text-slate-800">{post.body}</p>

      {post.imageUrl ? (
        <img src={post.imageUrl} alt="Post media" className="mt-3 max-h-[420px] w-full rounded-lg object-cover" />
      ) : null}

      <footer className="mt-4 flex items-center gap-2 text-sm">
        <button
          type="button"
          onClick={() => onLike(post.id)}
          className={`rounded-md px-3 py-1.5 transition ${
            post.likedByMe
              ? 'bg-brand-100 text-brand-700 hover:bg-brand-200'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          {post.likedByMe ? 'Liked' : 'Like'} ({post.likeCount})
        </button>

        <button
          type="button"
          onClick={() => onOpenComments(post.id)}
          className="rounded-md bg-slate-100 px-3 py-1.5 text-slate-700 hover:bg-slate-200"
        >
          Comments ({post.commentCount})
        </button>
      </footer>
    </article>
  );
}
