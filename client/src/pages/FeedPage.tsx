import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../api/axios';
import CommentDrawer from '../components/feed/CommentDrawer';
import CreatePost from '../components/feed/CreatePost';
import PostCard from '../components/feed/PostCard';
import type { Post } from '../types';

export default function FeedPage() {
  const [searchParams] = useSearchParams();
  const focusedPostId = searchParams.get('postId');

  const [posts, setPosts] = useState<Post[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [activePostId, setActivePostId] = useState<string | null>(null);

  const observerRef = useRef<IntersectionObserver | null>(null);

  const postIndexById = useMemo(() => {
    const map = new Map<string, number>();
    posts.forEach((post, index) => map.set(post.id, index));
    return map;
  }, [posts]);

  const loadPosts = useCallback(
    async (reset = false) => {
      if (loading) return;
      if (!hasMore && !reset) return;

      setLoading(true);
      try {
        const response = await api.get('/api/posts', {
          params: {
            cursor: reset ? undefined : nextCursor,
            limit: 8,
          },
        });

        const items = (response.data.items ?? []) as Post[];
        const cursor = (response.data.nextCursor as string | null) ?? null;

        setPosts((previous) => (reset ? items : [...previous, ...items]));
        setNextCursor(cursor);
        setHasMore(Boolean(cursor));
      } finally {
        setLoading(false);
      }
    },
    [hasMore, loading, nextCursor],
  );

  useEffect(() => {
    void loadPosts(true);
  }, [loadPosts]);

  const sentinelRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (loading) return;

      if (observerRef.current) observerRef.current.disconnect();
      observerRef.current = new IntersectionObserver((entries) => {
        if (entries[0]?.isIntersecting && hasMore) {
          void loadPosts();
        }
      });

      if (node) observerRef.current.observe(node);
    },
    [hasMore, loadPosts, loading],
  );

  async function onLike(postId: string) {
    const response = await api.post(`/api/posts/${postId}/like`);
    const { liked, likeCount } = response.data as { liked: boolean; likeCount: number };

    setPosts((previous) =>
      previous.map((post) =>
        post.id === postId
          ? {
              ...post,
              likedByMe: liked,
              likeCount,
            }
          : post,
      ),
    );
  }

  function onCreated(post: Post) {
    setPosts((previous) => [post, ...previous]);
  }

  function openComments(postId: string) {
    setActivePostId(postId);
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <CreatePost onCreated={onCreated} />

      {posts.map((post) => (
        <PostCard
          key={post.id}
          post={post}
          onLike={onLike}
          onOpenComments={openComments}
          highlighted={focusedPostId === post.id}
        />
      ))}

      {posts.length === 0 && !loading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          No posts yet. Create the first one.
        </div>
      ) : null}

      <div ref={sentinelRef} className="h-6" />
      {loading ? <p className="text-center text-sm text-slate-500">Loading more posts...</p> : null}

      <CommentDrawer open={Boolean(activePostId)} postId={activePostId} onClose={() => setActivePostId(null)} />

      {focusedPostId && postIndexById.has(focusedPostId) ? (
        <div className="fixed bottom-4 right-4 rounded-md bg-brand-600 px-3 py-2 text-xs text-white shadow-lg">
          Jumped to post in map view
        </div>
      ) : null}
    </div>
  );
}
