"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { X, Eye, Trash2, Send, Loader2, AlertTriangle, User, Play } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { useDataSaver } from "@/components/layout/DataSaverProvider";
import { AccountBadge } from "@/components/ui/ProBadge";
import { Modal } from "@/components/ui/Modal";
import { createClient } from "@/lib/supabase/client";
import { groupStories, playbackSequence, markStoryViewed } from "@/lib/stories";
import { notifyUser } from "@/lib/notify";
import { refreshStoryRings } from "@/components/layout/StoryRingProvider";
import type {
  StoryWithAuthor,
  Profile,
  StoryReaction,
  StoryReactionWithProfile,
} from "@/lib/supabase/types";
import { formatRelativeTime } from "@/lib/utils";
import toast from "react-hot-toast";

// 12 seconds per photo — 2.4× the original 5 s
const STORY_DURATION = 12000;
const REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🔥"];
const STORY_GOLD = "#D6B875";

interface StoryViewerProps {
  stories: StoryWithAuthor[];
  currentUserId: string;
  startAuthorId?: string | null;
  onClose: () => void;
  onViewed?: (storyId: string) => void;
  onDelete?: (storyId: string) => void;
}

function overlayText(story: StoryWithAuthor) {
  const position = story.overlay_position ?? "bottom";
  const color    = story.overlay_color    ?? "#FFFFFF";
  const size     = story.overlay_size     ?? "md";
  const fontClass =
    size === "sm" ? "text-sm font-medium" :
    size === "lg" ? "text-2xl font-extrabold" :
    "text-lg font-bold";
  const place =
    position === "top"    ? "top-24" :
    position === "center" ? "top-1/2 -translate-y-1/2" :
    "bottom-28";
  return { place, fontClass, color };
}

export function StoryViewer({ stories, currentUserId, startAuthorId, onClose, onViewed, onDelete }: StoryViewerProps) {
  const [index,          setIndex]          = useState<number | null>(null);
  const [paused,         setPaused]         = useState(false);
  const [progress,       setProgress]       = useState(0);
  const [mediaLoading,   setMediaLoading]   = useState(false);
  const [mediaError,     setMediaError]     = useState(false);
  const [storyReactions, setStoryReactions] = useState<Record<string, StoryReactionWithProfile[]>>({});
  const [rxPanelOpen, setRxPanelOpen] = useState(false);
  const [replyOpen,      setReplyOpen]      = useState(false);
  const [replyText,      setReplyText]      = useState("");
  const [emojiOpen,      setEmojiOpen]      = useState(false);
  const [viewersOpen,    setViewersOpen]    = useState(false);
  // Data Saver: a story video waits for the reader instead of starting by
  // itself, so nothing is downloaded on a metered connection.
  const dataSaver = useDataSaver();
  const [storyPlaying, setStoryPlaying] = useState(false);

  const [viewers,        setViewers]        = useState<{ viewer_id: string; created_at: string; profile?: Profile }[]>([]);
  const [viewersLoading, setViewersLoading] = useState(false);

  const videoRef    = useRef<HTMLVideoElement>(null);
  const downAtRef   = useRef(0);
  const supabaseRef = useRef(createClient());
  const supabase    = supabaseRef.current;

  const groups   = useMemo(() => groupStories(stories, currentUserId), [stories, currentUserId]);
  const sequence = useMemo(() => {
    if (!startAuthorId) return playbackSequence(groups);
    const pinned = groups.find((g) => g.author.id === startAuthorId);
    if (!pinned) return playbackSequence(groups);
    return playbackSequence([pinned, ...groups.filter((g) => g.author.id !== startAuthorId)]);
  }, [groups, startAuthorId]);

  const story        = index !== null ? sequence[index] ?? null : null;
  const authorStories = story ? sequence.filter((s) => s.author_id === story.author_id) : [];
  const authorIndex  = story ? authorStories.findIndex((s) => s.id === story.id) : -1;
  const isOwnStory   = story?.author_id === currentUserId;

  // Open on the first unwatched story of the target author
  const startRef = useRef<string | null>(null);
  useEffect(() => {
    if (!startAuthorId || startRef.current === startAuthorId) return;
    const group  = groups.find((g) => g.author.id === startAuthorId);
    if (!group) return;
    const target = group.stories.find((s) => !s.has_viewed) ?? group.stories[0];
    const at     = sequence.findIndex((s) => s.id === target.id);
    if (at >= 0) { startRef.current = startAuthorId; setIndex(at); setProgress(0); setPaused(false); }
  }, [startAuthorId, groups, sequence]);

  const recordView = useCallback(async (storyId: string, authorId: string) => {
    if (authorId === currentUserId) return;
    const ok = await markStoryViewed(supabase, storyId, currentUserId);
    if (ok) { onViewed?.(storyId); refreshStoryRings(); }
  }, [supabase, currentUserId, onViewed]);

  useEffect(() => {
    if (!story) return;
    setMediaLoading(true);
    setMediaError(false);
    setProgress(0);
    setStoryPlaying(false);
    setEmojiOpen(false);
    setReplyOpen(false);
    setRxPanelOpen(false);
    void recordView(story.id, story.author_id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story?.id]);

  function goNext() {
    if (index === null) return;
    setProgress(0);
    if (index + 1 < sequence.length) setIndex(index + 1); else onClose();
  }
  function goPrev() {
    if (index === null) return;
    setProgress(0);
    if (index - 1 >= 0) setIndex(index - 1);
  }

  // Photo timer — pauses when reply input or emoji picker is open
  useEffect(() => {
    if (index === null) return;
    const current = sequence[index];
    if (!current || current.media_type === "video") return;
    if (paused || replyOpen || emojiOpen) return;
    const started = Date.now() - progress * STORY_DURATION;
    const timer = window.setInterval(() => {
      const p = Math.min(1, (Date.now() - started) / STORY_DURATION);
      setProgress(p);
      if (p >= 1) { window.clearInterval(timer); goNext(); }
    }, 50);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, paused, replyOpen, emojiOpen, sequence.length]);

  // Keyboard navigation
  useEffect(() => {
    if (index === null) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (emojiOpen)  { setEmojiOpen(false);  return; }
        if (replyOpen)  { setReplyOpen(false);   return; }
        onClose();
      }
      if (e.key === "ArrowLeft")  goPrev();
      if (e.key === "ArrowRight") goNext();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, sequence, emojiOpen, replyOpen]);

  /**
   * Puts one reaction into the map, with the profile of the person who made
   * it. The name and the avatar always come from the profile row, so a
   * reaction is always attached to one real person.
   */
  async function applyReactionRow(row: StoryReaction) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("id, username, display_name, avatar_url, gender")
      .eq("id", row.user_id)
      .maybeSingle();

    const withProfile: StoryReactionWithProfile = {
      ...row,
      reactor: profile ?? null,
    };

    setStoryReactions((p) => ({
      ...p,
      [row.story_id]: [
        ...(p[row.story_id] || []).filter((r) => r.user_id !== row.user_id),
        withProfile,
      ],
    }));
  }

  // Load reactions for visible author
  useEffect(() => {
    if (!story) return;
    const ids = sequence.filter((s) => s.author_id === story.author_id).map((s) => s.id);
    if (ids.length === 0) return;
    void (async () => {
      const { data } = await supabase
        .from("story_reactions")
        .select("*")
        .in("story_id", ids);

      const rows = (data || []) as StoryReaction[];

      // The reactor's profile is fetched on its own rather than through a
      // join, so the panel does not depend on the name of a foreign key.
      const userIds = Array.from(new Set(rows.map((r) => r.user_id)));

      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, username, display_name, avatar_url, gender")
        .in("id", userIds.length ? userIds : ["00000000-0000-0000-0000-000000000000"]);

      const byId = new Map((profiles || []).map((p: any) => [p.id, p]));

      const grouped: Record<string, StoryReactionWithProfile[]> = {};

      rows.forEach((r) => {
        grouped[r.story_id] = [
          ...(grouped[r.story_id] || []),
          { ...r, reactor: byId.get(r.user_id) ?? null },
        ];
      });

      setStoryReactions((p) => ({ ...p, ...grouped }));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story?.id]);

  // A reaction made by somebody else has to appear on this screen without a
  // refresh, so the panel listens to the table itself.
  useEffect(() => {
    const channel = supabase
      .channel("story-reactions-live")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "story_reactions" },
        (payload) => {
          void applyReactionRow(payload.new as StoryReaction);
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "story_reactions" },
        (payload) => {
          void applyReactionRow(payload.new as StoryReaction);
        }
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "story_reactions" },
        (payload) => {
          const old = payload.old as StoryReaction;
          if (!old?.id) return;

          setStoryReactions((p) => {
            const next: Record<string, StoryReactionWithProfile[]> = {};

            for (const key of Object.keys(p)) {
              next[key] = p[key].filter((r) => r.id !== old.id);
            }

            return next;
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  async function toggleReaction(target: StoryWithAuthor, emoji: string) {
    setEmojiOpen(false);
    const mine = (storyReactions[target.id] || []).find((r) => r.user_id === currentUserId);

    if (mine && mine.emoji === emoji) {
      setStoryReactions((p) => ({ ...p, [target.id]: (p[target.id] || []).filter((r) => r.user_id !== currentUserId) }));
      await supabase.from("story_reactions").delete().eq("id", mine.id);
      return;
    }
    if (mine) {
      setStoryReactions((p) => ({ ...p, [target.id]: (p[target.id] || []).map((r) => r.user_id === currentUserId ? { ...r, emoji } : r) }));
      await supabase.from("story_reactions").update({ emoji }).eq("id", mine.id);
      return;
    }

    const optimistic: StoryReactionWithProfile = {
      id: `tmp-${Date.now()}`,
      story_id: target.id,
      user_id: currentUserId,
      emoji,
      created_at: new Date().toISOString(),
      reactor: null,
    };
    setStoryReactions((p) => ({ ...p, [target.id]: [...(p[target.id] || []), optimistic] }));

    const { data, error } = await supabase
      .from("story_reactions")
      .upsert({ story_id: target.id, user_id: currentUserId, emoji }, { onConflict: "story_id,user_id" })
      .select().single();

    if (error || !data) {
      toast.error("Could not react. Has migration 037 been applied?");
      setStoryReactions((p) => ({ ...p, [target.id]: (p[target.id] || []).filter((r) => r.id !== optimistic.id) }));
      return;
    }
    setStoryReactions((p) => ({ ...p, [target.id]: (p[target.id] || []).map((r) => r.id === optimistic.id ? data : r) }));

    // Send DM + notification to the story author (best-effort)
    if (target.author_id !== currentUserId) {
      void (async () => {
        try {
          const res  = await fetch("/api/conversations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ participantId: target.author_id }) });
          const json = await res.json().catch(() => ({}));
          if (json.conversationId) {
            const { error: msgErr } = await supabase.from("messages").insert({ conversation_id: json.conversationId, sender_id: currentUserId, content: `${emoji} reacted to your story`, story_id: target.id });
            if (msgErr) {
              // story_id column may not exist yet — send plain DM
              await supabase.from("messages").insert({ conversation_id: json.conversationId, sender_id: currentUserId, content: `${emoji} reacted to your story` });
            }
          }
        } catch { /* network hiccup */ }
        void notifyUser({
          userId: target.author_id,
          actorId: currentUserId,
          category: "story_replies",
          type: "story_reaction",
          entityId: target.id,
          entityType: "story",
          message: `Someone reacted ${emoji} to your story`,
        }).catch(() => {});
      })();
    }
  }

  async function sendReply() {
    if (!story) return;
    const text = replyText.trim();
    if (!text) return;
    const res  = await fetch("/api/conversations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ participantId: story.author_id }) });
    const json = await res.json().catch(() => ({}));
    if (!json.conversationId) { toast.error("Could not open that chat."); return; }
    const { error } = await supabase.from("messages").insert({ conversation_id: json.conversationId, sender_id: currentUserId, content: text.slice(0, 2000), story_id: story.id });
    if (error) {
      if (error.message?.includes("story_id")) {
        const { error: err2 } = await supabase.from("messages").insert({ conversation_id: json.conversationId, sender_id: currentUserId, content: `↩ ${text.slice(0, 2000)}` });
        if (err2) { toast.error("Could not send reply."); return; }
      } else { toast.error("Could not reply."); return; }
    }
    void notifyUser({
      userId: story.author_id,
      actorId: currentUserId,
      category: "story_replies",
      type: "story_reply",
      entityId: story.id,
      entityType: "story",
      message: "Someone replied to your story",
    }).catch(() => {});
    setReplyOpen(false);
    setReplyText("");
    toast.success(`Reply sent to ${story.author.display_name}.`);
  }

  async function openViewers() {
    if (!story) return;
    setViewersOpen(true);
    setViewersLoading(true);
    const { data: links } = await supabase.from("story_views").select("viewer_id, created_at").eq("story_id", story.id).order("created_at", { ascending: false }).limit(200);
    const ids = (links || []).map((l) => l.viewer_id);
    if (ids.length === 0) { setViewers([]); setViewersLoading(false); return; }
    const { data: profiles } = await supabase.from("profiles").select("*").in("id", ids);
    const byId = new Map((profiles || []).map((p) => [p.id, p]));
    setViewers((links || []).map((l) => ({ ...l, profile: byId.get(l.viewer_id) })));
    setViewersLoading(false);
  }

  async function handleDelete(storyId: string) {
    const target = sequence.find((s) => s.id === storyId);
    setIndex(null);
    if (target?.media_url && !target.media_url.startsWith("http")) {
      try { await supabase.storage.from("stories").remove([target.media_url]); } catch { /* already gone */ }
    }
    await supabase.from("stories").delete().eq("id", storyId).eq("author_id", currentUserId);
    onDelete?.(storyId);
    refreshStoryRings();
    toast.success("Story deleted.");
  }

  function onLayerDown() { downAtRef.current = Date.now(); setPaused(true); videoRef.current?.pause(); }
  function resumeMedia() { setPaused(false); if (videoRef.current) void videoRef.current.play().catch(() => {}); }
  function onLayerUp(e: React.PointerEvent<HTMLDivElement>) {
    const held = Date.now() - downAtRef.current;
    resumeMedia();
    if (held < 250) {
      const rect = e.currentTarget.getBoundingClientRect();
      if (e.clientX - rect.left < rect.width * 0.3) goPrev(); else goNext();
    }
  }

  if (!story) return null;
  const overlay = overlayText(story);

  // Everyone who reacted to the story on screen. The panel lists them by
  // name; the compact indicator shows how many there are.
  const reactorList = storyReactions[story.id] || [];
  const reactionCount = reactorList.length;
  const reactionEmojis = Array.from(
    new Set(reactorList.map((r) => r.emoji))
  ).slice(0, 3);

  return (
    <div className="fixed inset-0 z-[70] bg-black flex items-center justify-center select-none" role="dialog" aria-label="Story viewer">
      {/* Close emoji picker when clicking outside */}
      {emojiOpen && <div className="fixed inset-0 z-[71]" onClick={() => setEmojiOpen(false)} />}

      {/* Progress bar */}
      <div className="absolute top-2 left-2 right-2 flex gap-1 z-30">
        {authorStories.map((s, gi) => (
          <div key={s.id} className="h-0.5 flex-1 rounded-full overflow-hidden" style={{ backgroundColor: "rgba(255,255,255,0.25)" }}>
            {gi < authorIndex ? (
              <div className="h-full w-full" style={{ backgroundColor: "rgba(255,255,255,0.9)" }} />
            ) : gi === authorIndex ? (
              <div className="h-full" style={{ width: `${Math.round(progress * 100)}%`, backgroundColor: "rgba(255,255,255,0.9)", transition: "width 60ms linear" }} />
            ) : null}
          </div>
        ))}
      </div>

      {/* Author header */}
      <div className="absolute top-4 left-3 right-3 z-30 flex items-center gap-3">
        <Link href={`/profile/${story.author.username}`} onClick={() => setIndex(null)}>
          <Avatar src={story.author.avatar_url} name={story.author.display_name} gender={story.author.gender} size={36} userId={story.author.id} />
        </Link>
        <div className="min-w-0">
          <p className="text-white font-semibold text-sm truncate">
            {story.author.display_name}<AccountBadge account={story.author} />
          </p>
          <p className="text-xs" style={{ color: "rgba(255,255,255,0.7)" }}>
            {formatRelativeTime(story.created_at)}{story.audience === "friends" ? " · friends only" : ""}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2 flex-shrink-0">
          {/* The profile is always one click away from the story, whatever the
              story came from. */}
          <Link
            href={`/profile/${story.author.username}`}
            onClick={() => setIndex(null)}
            className="flex items-center gap-1.5 text-xs font-semibold text-white/90 hover:text-white px-2.5 py-1.5 rounded-full transition-colors"
            style={{ backgroundColor: "rgba(255,255,255,0.14)" }}
          >
            <User className="w-3.5 h-3.5" /> View Profile
          </Link>
          {isOwnStory && (
            <>
              <button onClick={() => void openViewers()} className="flex items-center gap-1 text-xs text-white/80 hover:text-white" aria-label="See who watched">
                <Eye className="w-4 h-4" /> {story.view_count}
              </button>
              <button onClick={() => void handleDelete(story.id)} className="text-red-400 hover:text-red-300" aria-label="Delete story">
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
          <button onClick={onClose} className="text-white p-1" aria-label="Close">
            <X className="w-6 h-6" />
          </button>
        </div>
      </div>

      {/* Tap layer (under header + footer) */}
      <div className="absolute inset-0 z-10" onPointerDown={onLayerDown} onPointerUp={onLayerUp} onPointerLeave={resumeMedia} />

      {/* Media */}
      <div className="relative z-0 max-w-sm w-full mx-auto">
        {mediaError ? (
          <div className="flex flex-col items-center justify-center gap-3 px-8 py-16 text-center">
            <AlertTriangle className="w-8 h-8" style={{ color: STORY_GOLD }} />
            <p className="text-white/80 text-sm">This story is no longer available.</p>
          </div>
        ) : story.media_type === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={story.id} src={story.media_url} alt={story.caption || "Story"} className="w-full max-h-[80vh] object-contain"
            onLoad={() => setMediaLoading(false)} onError={() => { setMediaLoading(false); setMediaError(true); }} />
        ) : (
          <video key={story.id} ref={videoRef} src={story.media_url} autoPlay={!dataSaver} playsInline
            preload={dataSaver ? "metadata" : "auto"}
            onLoadedData={() => setMediaLoading(false)}
            onPlay={() => setStoryPlaying(true)}
            onError={() => { setMediaLoading(false); setMediaError(true); }}
            onTimeUpdate={(e) => { const v = e.currentTarget; if (v.duration > 0) setProgress(Math.min(1, v.currentTime / v.duration)); }}
            onEnded={goNext}
            className="w-full max-h-[80vh] object-contain" />
        )}

        {/* Data Saver: a story video waits for the reader instead of starting
            by itself, so nothing is downloaded on a metered connection. */}
        {dataSaver && story.media_type === "video" && !mediaError && !storyPlaying && (
          <button
            type="button"
            onClick={() => void videoRef.current?.play().catch(() => {})}
            className="absolute inset-0 z-20 flex items-center justify-center"
            aria-label="Play this story"
          >
            <span className="w-16 h-16 rounded-full bg-black/50 flex items-center justify-center">
              <Play className="w-7 h-7 text-white" fill="currentColor" />
            </span>
          </button>
        )}

        {mediaLoading && !mediaError && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <Loader2 className="w-8 h-8 animate-spin text-white/80" />
          </div>
        )}

        {story.caption && (
          <div className={`absolute left-4 right-4 text-center pointer-events-none ${overlay.place}`}>
            <p className={`inline-block ${overlay.fontClass} px-3 py-1.5 rounded-xl`}
              style={{ color: overlay.color, textShadow: "0 1px 10px rgba(0,0,0,0.65)" }}>
              {story.caption}
            </p>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="absolute bottom-3 left-3 right-3 z-30">
        {isOwnStory ? (
          /* The owner's own reactions are shown in the panel at the
             bottom-left, so the footer only speaks up when there are none. */
          reactionCount === 0 ? (
            <p className="text-xs text-white/60 px-1">No reactions yet.</p>
          ) : null
        ) : replyOpen ? (
          /* Reply input */
          <div className="flex items-center gap-2">
            <input autoFocus value={replyText} onChange={(e) => setReplyText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void sendReply(); } }}
              placeholder={`Reply to ${story.author.display_name}…`} maxLength={2000}
              className="input flex-1 text-sm bg-black/40 border-white/20 text-white placeholder-white/50" />
            <button onClick={() => void sendReply()} className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white" aria-label="Send reply">
              <Send className="w-4 h-4" />
            </button>
            <button onClick={() => { setReplyOpen(false); setReplyText(""); }} className="p-2 rounded-xl text-white/70 hover:text-white" aria-label="Cancel">
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : (
          /* Default footer: reply bar + Facebook-style emoji picker trigger */
          <div className="relative flex items-center gap-1.5">
            <button onClick={() => { setReplyOpen(true); setEmojiOpen(false); }}
              className="flex-1 min-w-0 px-3 py-2 rounded-full text-sm text-white text-left truncate"
              style={{ background: "rgba(255,255,255,0.15)" }}>
              Reply to {story.author.display_name.split(" ")[0]}…
            </button>

            {/* Facebook-style emoji picker button — shows current reaction or smiley.
                The picker itself is rendered above the footer, because inside it
                the click-away overlay would cover it and eat every click. */}
            <button
              onClick={() => setEmojiOpen((o) => !o)}
              className="w-10 h-10 rounded-full flex items-center justify-center text-xl transition-transform hover:scale-110 flex-shrink-0"
              style={{ background: "rgba(255,255,255,0.15)" }}
              aria-label="React to story">
              {(storyReactions[story.id] || []).find((r) => r.user_id === currentUserId)?.emoji ?? "😊"}
            </button>
          </div>
        )}
      </div>

      {/* Click-away layer for the reaction panel. */}
      {rxPanelOpen && (
        <div className="fixed inset-0 z-[72]" onClick={() => setRxPanelOpen(false)} />
      )}

      {/* The emoji picker lives above the footer so the click-away overlay
          cannot cover it — while it was inside the footer, every click on an
          emoji was taken by the overlay and the reaction never happened. */}
      {emojiOpen && (
        <div
          className="absolute bottom-16 right-3 z-[73] flex gap-1.5 px-3 py-2.5 rounded-full shadow-xl"
          style={{ background: "rgba(30,30,30,0.95)", backdropFilter: "blur(8px)" }}
        >
          {REACTION_EMOJIS.map((e) => {
            const isSelected =
              (storyReactions[story.id] || []).find(
                (r) => r.user_id === currentUserId
              )?.emoji === e;

            return (
              <button
                key={e}
                onClick={() => void toggleReaction(story, e)}
                aria-label={`React with ${e}`}
                className="relative text-2xl leading-none transition-transform hover:scale-125 active:scale-110"
                style={{ transform: isSelected ? "scale(1.3)" : undefined }}
              >
                {e}
                {isSelected && (
                  <span
                    className="absolute -top-1 -right-1 w-2 h-2 rounded-full"
                    style={{ background: STORY_GOLD }}
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Reactions: a compact indicator at the bottom-left that opens a list
          of the people who reacted, their names and their emoji. */}
      {reactionCount > 0 && (
        <div className="absolute bottom-16 left-3 z-[73] flex flex-col items-start gap-2">
          {rxPanelOpen && (
            <div
              className="w-64 max-h-60 overflow-y-auto rounded-2xl border shadow-2xl divide-y divide-white/10"
              style={{
                background: "rgba(12, 28, 22, 0.96)",
                borderColor: "rgba(214, 184, 117, 0.35)",
                backdropFilter: "blur(10px)",
              }}
            >
              {reactorList.map((r) => (
                <div
                  key={r.user_id}
                  className="flex items-center gap-2.5 px-3 py-2"
                >
                  <Avatar
                    src={r.reactor?.avatar_url ?? null}
                    name={r.reactor?.display_name || "Member"}
                    size={30}
                    userId={r.user_id}
                  />

                  <span className="min-w-0 flex-1 truncate text-sm text-white">
                    {r.reactor?.display_name || "Member"}
                  </span>

                  <span className="text-lg leading-none flex-shrink-0">
                    {r.emoji}
                  </span>
                </div>
              ))}
            </div>
          )}

          <button
            onClick={() => setRxPanelOpen((o) => !o)}
            className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-white transition-transform hover:scale-105"
            style={{ background: "rgba(255,255,255,0.15)", backdropFilter: "blur(4px)" }}
            aria-label={
              rxPanelOpen
                ? "Hide reactions"
                : `Show ${reactionCount} reaction${reactionCount === 1 ? "" : "s"}`
            }
            aria-expanded={rxPanelOpen}
          >
            {reactionEmojis.map((e) => (
              <span key={e} className="text-base leading-none">
                {e}
              </span>
            ))}

            <span className="font-semibold text-xs">{reactionCount}</span>
          </button>
        </div>
      )}

      {/* Viewers modal */}
      <Modal open={viewersOpen} onClose={() => setViewersOpen(false)} title="Who watched" size="sm">
        {viewersLoading ? (
          <p className="py-6 text-center text-sm" style={{ color: "var(--text-secondary)" }}>Loading…</p>
        ) : viewers.length === 0 ? (
          <p className="py-6 text-center text-sm" style={{ color: "var(--text-secondary)" }}>No views yet.</p>
        ) : (
          <div className="max-h-[50vh] overflow-y-auto divide-y" style={{ borderColor: "var(--border)" }}>
            {viewers.map((v) => (
              <div key={`${v.viewer_id}-${v.created_at}`} className="flex items-center gap-3 py-2.5">
                <Avatar src={v.profile?.avatar_url} name={v.profile?.display_name || "User"} gender={v.profile?.gender ?? null} size={40} userId={v.viewer_id} />
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-sm truncate" style={{ color: "var(--text-primary)" }}>
                    {v.profile?.display_name || "User"}
                  </p>
                  <p className="text-xs" style={{ color: "var(--text-secondary)" }}>{formatRelativeTime(v.created_at)}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
