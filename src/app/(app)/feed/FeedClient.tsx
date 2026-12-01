"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { CreatePost } from "@/components/posts/CreatePost";
import { StoriesTray } from "@/components/stories/StoriesTray";
import { CreateStory } from "@/components/stories/CreateStory";
import { useStoryViewer } from "@/components/stories/StoryViewerContext";
import { FeaturedSlideshow } from "@/components/feed/FeaturedSlideshow";
import { PostCard } from "@/components/posts/PostCard";
import { CommentSection } from "@/components/posts/CommentSection";
import { PostSkeleton } from "@/components/ui/Skeleton";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { OnboardingModal } from "@/components/onboarding/OnboardingModal";
import { createClient } from "@/lib/supabase/client";
import { useActiveStories } from "@/lib/useActiveStories";
import { refreshStoryRings } from "@/components/layout/StoryRingProvider";
import { useDataSaver } from "@/components/layout/DataSaverProvider";
import type { PostWithAuthor, Profile, StoryWithAuthor } from "@/lib/supabase/types";
import type { FeaturedSlide } from "@/lib/slides";
import { Users, Clapperboard, Newspaper, Play } from "lucide-react";
import { ReelsViewer } from "@/components/reels/ReelsViewer";
import type { PoolReel } from "@/lib/reel-pool";

interface FeedClientProps {
  initialPosts: PostWithAuthor[];
  stories: StoryWithAuthor[];
  profile: Profile;
  currentUserId: string;
  reelSpotlights: PoolReel[];
  slides: FeaturedSlide[];
  /** Where the next page starts, and how the feed is being paged. */
  initialCursor?: { at: string; id: string; score: number | null } | null;
  initialMode?: "cursor" | "offset";
  initialHasMore?: boolean;
  /** The clock every page of this scroll is ranked against. */
  feedNow?: string;
}

export function FeedClient({
  initialPosts,
  stories,
  profile,
  currentUserId,
  reelSpotlights,
  slides,
  initialCursor = null,
  initialMode = "offset",
  initialHasMore,
  feedNow,
}: FeedClientProps) {
  const [tab, setTab] = useState<"feed" | "reels">("feed");
  // Data Saver: smaller pictures, and the feed checks for new posts less often.
  const dataSaver = useDataSaver();
  const [posts, setPosts] = useState<PostWithAuthor[]>(initialPosts);
  const [loading, setLoading] = useState(false);
  const [feedError, setFeedError] = useState(false);
  const [hasMore, setHasMore] = useState(initialHasMore ?? initialPosts.length >= 20);
  const [activeComments, setActiveComments] = useState<string | null>(null);
  const [storyOpen, setStoryOpen] = useState(false);
  const [currentProfile, setCurrentProfile] = useState(profile);
  // Show onboarding if gender not set OR onboarding_done is false
  const needsOnboarding = !currentProfile.onboarding_done && (
    currentProfile.gender !== "male" && currentProfile.gender !== "female" && currentProfile.gender !== "other"
  );
  const [showOnboarding, setShowOnboarding] = useState(needsOnboarding);
  const pageRef = useRef(1);
  // Where the next page starts. The database walks the feed by this cursor
  // (migration 043); without it the page number is used instead.
  const cursorRef = useRef<{ at: string; id: string; score: number | null } | null>(initialCursor);
  // Which way the feed is being paged: by cursor, or by page number.
  const modeRef = useRef<"cursor" | "offset">(initialMode);
  // The moment the reader started scrolling. Every page of this scroll is
  // ranked against the same clock, so the order of the feed never shifts
  // halfway down it.
  const nowRef = useRef<string>(feedNow || new Date().toISOString());
  // The marker the observer watches, and the moment of the newest post on
  // screen.
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const newestAtRef = useRef<string>(
    initialPosts.length ? initialPosts[0].created_at : new Date().toISOString()
  );
  // Stories keep coming in while the page is open: a friend publishing one
  // puts it in the tray without anybody reloading.
  const { stories: liveStories, setStories: setLiveStories } = useActiveStories(stories, currentUserId);
  // One story viewer for the whole site: the feed opens stories through it.
  const { openStory } = useStoryViewer();

  // /feed?tab=reels opens straight on the reels viewer (spotlight cards link here)
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "reels") setTab("reels");
  }, []);

  /**
   * Brings in the next page.
   *
   * The posts already on screen stay where they are: the new ones are
   * appended below them, and a post that is already there is never added a
   * second time.
   */
  const loadMore = useCallback(async () => {
    if (loading || !hasMore) return;
    setLoading(true);
    setFeedError(false);

    try {
      const query = new URLSearchParams({
        limit: "20",
        now: nowRef.current,
      });

      const cursor = cursorRef.current;
      if (modeRef.current === "cursor" && cursor && cursor.score !== null) {
        // Walk the feed by its cursor: the database keeps the order stable
        // even while new posts arrive.
        query.set("at", cursor.at);
        query.set("id", cursor.id);
        query.set("score", String(cursor.score));
      } else {
        query.set("page", String(pageRef.current));
      }

      const res = await fetch(`/api/feed?${query.toString()}`);
      if (!res.ok) throw new Error("feed request failed");
      const data = await res.json();

      const incoming: PostWithAuthor[] = Array.isArray(data.posts) ? data.posts : [];

      setPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        const fresh = incoming.filter((p) => !seen.has(p.id));
        return fresh.length ? [...prev, ...fresh] : prev;
      });

      if (data.nextCursor) cursorRef.current = data.nextCursor;
      if (data.mode) modeRef.current = data.mode;
      setHasMore(!!data.hasMore);
      pageRef.current += 1;
    } catch {
      setFeedError(true);
    } finally {
      setLoading(false);
    }
  }, [loading, hasMore]);

  // The next page is fetched as the reader comes near the bottom of the
  // feed, not when the page happens to be scrolled.
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || tab !== "feed") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void loadMore();
      },
      { rootMargin: "800px 0px" }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [loadMore, tab]);

  /**
   * Brings in the posts that arrived while the reader was on the page.
   *
   * A short poll keeps this working whatever the network does; once `posts`
   * is in the realtime publication the subscription does the same job
   * instantly.
   */
  const pullNewPosts = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/feed?after=${encodeURIComponent(newestAtRef.current)}&limit=10`
      );
      if (!res.ok) return;
      const data = await res.json();
      const incoming: PostWithAuthor[] = Array.isArray(data.posts) ? data.posts : [];
      if (incoming.length === 0) return;

      setPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        const fresh = incoming.filter((p) => !seen.has(p.id));
        if (fresh.length === 0) return prev;
        newestAtRef.current = fresh[0].created_at;
        return [...fresh, ...prev];
      });
    } catch {
      // The next tick tries again.
    }
  }, []);

  useEffect(() => {
    if (tab !== "feed") return;

    // Data Saver: the feed looks for new posts less often, so a reader on a
    // metered connection is not asked to fetch a new page every minute.
    const timer = window.setInterval(() => void pullNewPosts(), dataSaver ? 180_000 : 45_000);
    const onFocus = () => void pullNewPosts();
    window.addEventListener("focus", onFocus);

    const supabase = createClient();
    const channel = supabase
      .channel("feed-live")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "posts" },
        () => void pullNewPosts()
      )
      .subscribe();

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      void supabase.removeChannel(channel);
    };
  }, [tab, pullNewPosts, dataSaver]);

  const refreshFeed = useCallback(async () => {
    try {
      const res = await fetch(`/api/feed?page=1&limit=20&now=${encodeURIComponent(nowRef.current)}`);
      if (!res.ok) return;
      const data = await res.json();
      const incoming: PostWithAuthor[] = Array.isArray(data.posts) ? data.posts : [];
      if (incoming.length === 0) return;

      pageRef.current = 2;
      if (data.nextCursor) cursorRef.current = data.nextCursor;
      if (data.mode) modeRef.current = data.mode;
      newestAtRef.current = incoming[0].created_at;
      setPosts(incoming);
      setHasMore(!!data.hasMore);
    } catch {
      // Keep what is on screen; the next tick tries again.
    }
  }, []);

  function toggleComments(postId: string) {
    setActiveComments((prev) => (prev === postId ? null : postId));
  }

  return (
    <div className="space-y-4">
      {/* Onboarding modal — shown until gender is selected and onboarding completed */}
      {showOnboarding && (
        <OnboardingModal
          profile={currentProfile}
          onComplete={(updated) => {
            setCurrentProfile((p) => ({ ...p, ...updated }));
            setShowOnboarding(false);
          }}
        />
      )}
      {/* Home tabs */}
      <div className="card p-1 flex gap-1">
        <button onClick={() => setTab("feed")}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold transition-colors ${tab === "feed" ? "bg-[rgb(var(--a-800))] text-white" : "text-[var(--text-secondary)] hover:bg-[var(--border)]"}`}>
          <Newspaper className="w-4 h-4" /> Feed
        </button>
        <button onClick={() => setTab("reels")}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold transition-colors ${tab === "reels" ? "bg-[rgb(var(--a-800))] text-white" : "text-[var(--text-secondary)] hover:bg-[var(--border)]"}`}>
          <Clapperboard className="w-4 h-4" /> Reels
        </button>
      </div>

      {tab === "reels" ? (
        <ReelsViewer profile={profile} />
      ) : (
        <>
      <CreatePost profile={profile} onCreated={refreshFeed} />

      <StoriesTray
        stories={liveStories}
        profile={profile}
        currentUserId={currentUserId}
        onCreate={() => setStoryOpen(true)}
        onOpen={(authorId) => openStory(authorId)}
      />

      <FeaturedSlideshow slides={slides} />

      {posts.length === 0 && !loading && (
        <EmptyState
          icon={<Users className="w-8 h-8" />}
          title="Your feed is empty"
          description="Connect with people or follow accounts to see their posts here."
          action={<a href="/discover" className="btn-primary">Discover people</a>}
        />
      )}

      {posts.map((post, i) => (
        <div key={post.id}>
          <PostCard
            post={post}
            currentUserId={currentUserId}
            commentsExpanded={activeComments === post.id}
            onComment={toggleComments}
            onRefresh={refreshFeed}
          />
          {activeComments === post.id && (
            <div className="card -mt-2 rounded-t-none border-t-0">
              <CommentSection postId={post.id} currentProfile={profile} postAuthorId={post.author_id} />
            </div>
          )}
          {i === Math.min(2, posts.length - 1) && (
            <ReelSpotlight spotlights={reelSpotlights} onOpen={() => { setTab("reels"); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
          )}
        </div>
      ))}

      {posts.length === 0 && <ReelSpotlight spotlights={reelSpotlights} onOpen={() => setTab("reels")} />}

      {loading && (
        <div className="space-y-4" aria-live="polite" aria-busy="true">
          <PostSkeleton />
          <PostSkeleton />
        </div>
      )}

      {feedError && !loading && (
        <div className="card p-4 text-center">
          <p className="text-sm text-[var(--text-secondary)] mb-3">
            The next posts did not load. The feed is still here.
          </p>
          <Button variant="secondary" size="sm" onClick={() => void loadMore()}>
            Try again
          </Button>
        </div>
      )}

      {!hasMore && posts.length > 0 && (
        <div className="py-8 text-center">
          <p className="text-sm font-semibold text-[var(--text-primary)]">You&apos;re all caught up</p>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            There is nothing older in your feed. Follow more people or pages to fill it up.
          </p>
        </div>
      )}

      {/* The observer watches this. When it comes into view the next page is
          fetched, and the posts already on screen stay where they are. */}
      <div ref={sentinelRef} aria-hidden="true" className="h-px w-full" />

      {/* The story viewer is mounted once for the whole site, so a story
          opened from the feed and a story opened from a profile behave the
          same way. */}

      <CreateStory
        open={storyOpen}
        onClose={() => setStoryOpen(false)}
        currentUserId={currentUserId}
        onPublished={(story) => {
          // The new story is in the tray straight away — no page reload.
          setLiveStories((p) => [story, ...p.filter((s) => s.id !== story.id)]);
          refreshStoryRings();
        }}
      />
        </>
      )}
    </div>
  );
}

function ReelSpotlight({ spotlights, onOpen }: { spotlights: PoolReel[]; onOpen: () => void }) {
  if (!spotlights || spotlights.length === 0) return null;
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between mb-3">
        <p className="font-semibold text-sm flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
          <Clapperboard className="w-4 h-4" style={{ color: "rgb(var(--a-800))" }} /> Reels trending right now
        </p>
        <button onClick={onOpen} className="text-xs font-bold px-3 py-1.5 rounded-full text-white"
          style={{ backgroundColor: "rgb(var(--a-800))" }}>
          Watch all
        </button>
      </div>
      <div className="rail flex gap-3 pb-1 snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {spotlights.slice(0, 8).map((s) => (
          <button key={`${s.platform}-${s.external_id}`} onClick={onOpen}
            className="min-w-[132px] max-w-[132px] snap-start text-left group">
            <div className="relative h-44 rounded-xl overflow-hidden bg-black">
              {s.platform === "youtube" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`https://img.youtube.com/vi/${s.external_id}/hqdefault.jpg`} alt={s.caption}
                  loading="lazy" className="h-full w-full object-cover opacity-90 group-hover:opacity-100 transition-opacity" />
              ) : (
                <div className="h-full w-full flex items-center justify-center bg-gradient-to-br from-black via-[#10151f] to-black">
                  <Clapperboard className="w-8 h-8 text-white/40" />
                </div>
              )}
              <span className="absolute inset-0 flex items-center justify-center">
                <span className="w-10 h-10 rounded-full bg-black/50 backdrop-blur flex items-center justify-center">
                  <Play className="w-5 h-5 text-white fill-white" />
                </span>
              </span>
              <span className="absolute bottom-1.5 left-1.5 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-black/60 text-white">
                {s.platform === "tiktok" ? "TikTok" : "YouTube"}
              </span>
            </div>
            <p className="text-xs mt-1.5 line-clamp-2" style={{ color: "var(--text-secondary)" }}>{s.caption}</p>
          </button>
        ))}
      </div>
    </div>
  );
}
