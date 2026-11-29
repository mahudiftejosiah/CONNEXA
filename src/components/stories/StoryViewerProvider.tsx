"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { fetchActiveStories } from "@/lib/stories";
import { signStoryMedia } from "@/lib/media";
import { StoryViewer } from "@/components/stories/StoryViewer";
import { StoryViewerContext } from "@/components/stories/StoryViewerContext";
import { refreshStoryRings } from "@/components/layout/StoryRingProvider";
import { Loader2 } from "lucide-react";
import type { StoryWithAuthor } from "@/lib/supabase/types";

export function StoryViewerProvider({
  userId,
  children,
}: {
  userId: string | null;
  children: React.ReactNode;
}) {
  const [stories, setStories] = useState<StoryWithAuthor[]>([]);
  const [openAuthorId, setOpenAuthorId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadedFor = useRef<string | null>(null);
  const storiesRef = useRef<StoryWithAuthor[]>([]);
  storiesRef.current = stories;

  /**
   * Makes sure the stories of one author are on hand.
   *
   * The reader's own circle is loaded once and kept. Somebody outside that
   * circle can still have a public story — a profile page opens it directly —
   * and the database decides whether it may be seen, so the query below can
   * never show a story the reader is not allowed to watch.
   */
  const ensureStories = useCallback(
    async (authorId?: string) => {
      if (!userId) return;

      const haveAuthor =
        !authorId || storiesRef.current.some((s) => s.author_id === authorId);
      if (loadedFor.current === userId && haveAuthor) return;

      setLoading(true);
      try {
        const supabase = createClient();
        const fresh = await fetchActiveStories(supabase, userId);

        if (authorId && !fresh.some((s) => s.author_id === authorId)) {
          const { data } = await supabase
            .from("stories")
            .select("*, author:profiles(*)")
            .eq("author_id", authorId)
            .gt("expires_at", new Date().toISOString())
            .order("created_at", { ascending: false })
            .limit(20);

          const extra = (data ?? []) as unknown as StoryWithAuthor[];
          if (extra.length > 0) {
            const signed = (await signStoryMedia(
              supabase,
              extra
            )) as unknown as StoryWithAuthor[];
            setStories([...signed, ...fresh]);
            loadedFor.current = userId;
            return;
          }
        }

        setStories(fresh);
        loadedFor.current = userId;
      } catch {
        loadedFor.current = null;
      } finally {
        setLoading(false);
      }
    },
    [userId]
  );

  const openStory = useCallback(
    (authorId: string) => {
      setOpenAuthorId(authorId);
      void ensureStories(authorId);
    },
    [ensureStories]
  );

  const closeStory = useCallback(() => setOpenAuthorId(null), []);

  // A story published while the viewer is open belongs in the same show.
  useEffect(() => {
    if (!userId || !openAuthorId) return;
    const supabase = createClient();
    const channel = supabase
      .channel("story-viewer-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "stories" }, () => {
        void (async () => {
          const fresh = await fetchActiveStories(supabase, userId);
          setStories(fresh);
        })();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId, openAuthorId]);

  const value = useMemo(
    () => ({ openStory, closeStory, openAuthorId, isOpen: openAuthorId !== null }),
    [openStory, closeStory, openAuthorId]
  );

  const showViewer = openAuthorId !== null && stories.length > 0;

  return (
    <StoryViewerContext.Provider value={value}>
      {children}
      {openAuthorId !== null && !showViewer && (
        <div
          className="fixed inset-0 z-[70] bg-black flex items-center justify-center"
          role="dialog"
          aria-label="Opening story"
        >
          <Loader2 className="w-8 h-8 animate-spin text-white/80" />
        </div>
      )}
      {showViewer && userId && (
        <StoryViewer
          stories={stories}
          currentUserId={userId}
          startAuthorId={openAuthorId}
          onClose={closeStory}
          onViewed={(storyId) => {
            setStories((p) => p.map((s) => (s.id === storyId ? { ...s, has_viewed: true } : s)));
            refreshStoryRings();
          }}
          onDelete={(storyId) => setStories((p) => p.filter((s) => s.id !== storyId))}
        />
      )}
    </StoryViewerContext.Provider>
  );
}
