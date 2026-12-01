import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { signPostMedia } from "@/lib/media";
import { attachSharedPosts } from "@/lib/shared-posts";
import { attachFeedActivity } from "@/lib/feed-activity";
import { selectPosts } from "@/lib/feed";
import {
  readDataSaver,
  DATA_SAVER_IMAGE_WIDTH,
  DATA_SAVER_IMAGE_QUALITY,
} from "@/lib/data-saver";
import type { PostWithAuthor } from "@/lib/supabase/types";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;

/**
 * One page of the home feed.
 *
 * Three ways to ask for it:
 *
 *  - `?at=&id=&score=&now=` walks the feed by a cursor. `feed_posts`
 *    (migration 043) ranks and pages in the database, so a post that arrives
 *    while the reader is scrolling never shifts the page underneath them.
 *  - `?page=` pages by offset. Without that migration this is the only way
 *    to ask, and it is the behaviour the feed has always had, so nothing
 *    breaks before the paste.
 *  - `?after=` asks only for the posts that arrived since a moment in time.
 *    That is how a post from somebody else reaches the feed without a
 *    reload.
 */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const params = req.nextUrl.searchParams;
  const cursorAt = params.get("at");
  const cursorId = params.get("id");
  const cursorScore = params.get("score");
  const after = params.get("after");
  const page = Math.max(1, Number(params.get("page")) || 1);
  const limit = Math.min(Math.max(Number(params.get("limit")) || PAGE_SIZE, 1), 40);

  // The moment the reader started scrolling. Every page of one scroll is
  // ranked against this same clock, so the order of the feed never shifts
  // halfway down it.
  const now = params.get("now") || new Date().toISOString();

  const [friendsRes, followingRes] = await Promise.all([
    supabase.from("friendships").select("friend_id").eq("user_id", user.id),
    supabase.from("followers").select("following_id").eq("follower_id", user.id),
  ]);

  const friendIds = Array.from(new Set((friendsRes.data || []).map((f) => f.friend_id)));
  const followingIds = Array.from(new Set((followingRes.data || []).map((f) => f.following_id)));

  // What the reader is allowed to see in the feed: their own posts, the
  // public posts of anybody, and the friends-only posts of their friends.
  const feedFilter = friendIds.length > 100
    ? `visibility.eq.public,visibility.eq.friends,author_id.eq.${user.id}`
    : friendIds.length > 0
      ? `visibility.eq.public,and(visibility.eq.friends,author_id.in.(${[user.id, ...friendIds].join(",")})),author_id.eq.${user.id}`
      : `visibility.eq.public,author_id.eq.${user.id}`;

  let rows: any[] = [];
  let hasMore = false;
  let mode: "cursor" | "offset" = "offset";
  let nextCursor: { at: string; id: string; score: number | null } | null = null;

  if (after) {
    // Only what arrived since then.
    rows = await selectPosts(
      supabase,
      (select) =>
        supabase
          .from("posts")
          .select(select)
          .is("group_id", null)
          .or(feedFilter)
          .gt("created_at", after)
          .order("created_at", { ascending: false })
          .limit(10)
    );
  } else {
    // The ranked, cursor-paged feed.
    const { data: ranked, error: rpcError } = await supabase.rpc("feed_posts", {
      p_user: user.id,
      p_limit: limit + 1,
      p_cursor_at: cursorAt,
      p_cursor_id: cursorId,
      p_cursor_score: cursorScore ? Number(cursorScore) : null,
      p_now: now,
    });

    if (!rpcError) {
      // The ranked feed is available: walk it by its cursor.
      mode = "cursor";
      hasMore = (ranked?.length ?? 0) > limit;
      const ids = (ranked || []).slice(0, limit).map((r: { id: string }) => r.id);

      const posts = await selectPosts(
        supabase,
        (select) => supabase.from("posts").select(select).in("id", ids)
      );

      const byId = new Map((posts || []).map((p: any) => [p.id, p]));
      rows = ids.map((id) => byId.get(id)).filter(Boolean);

      const last = (ranked || [])[Math.min(ids.length, (ranked || []).length) - 1];
      if (last && ids.length > 0) {
        nextCursor = { at: last.created_at, id: last.id, score: last.rank_score };
      }
    } else {
      // The plain, time-ordered feed.
      const from = (page - 1) * limit;

      const posts = await selectPosts(
        supabase,
        (select) =>
          supabase
            .from("posts")
            .select(select)
            .is("group_id", null)
            .or(feedFilter)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, from + limit)
      );

      rows = posts || [];
      hasMore = rows.length === limit;

      const last = rows[rows.length - 1];
      if (last) nextCursor = { at: last.created_at, id: last.id, score: null };
    }
  }

  if (rows.length === 0) {
    return NextResponse.json({ posts: [], nextCursor: null, hasMore: false, mode });
  }

  // The reader's own reactions and saved posts, for the cards.
  const postIds = rows.map((p) => p.id);
  const [ownReactions, ownSaved] = await Promise.all([
    supabase.from("reactions").select("post_id, type").eq("user_id", user.id).in("post_id", postIds),
    supabase.from("saved_posts").select("post_id").eq("user_id", user.id).in("post_id", postIds),
  ]);

  const reactionMap = Object.fromEntries((ownReactions.data || []).map((r: any) => [r.post_id, r.type]));
  const savedSet = new Set((ownSaved.data || []).map((s) => s.post_id));

  const withState = rows.map((p) => ({
    ...p,
    user_reaction: reactionMap[p.id] || null,
    is_saved: savedSet.has(p.id),
  }));

  const enriched = await attachFeedActivity(
    supabase,
    await signPostMedia(
      supabase,
      await attachSharedPosts(supabase, withState),
      // Data Saver: the pictures in the feed are asked for smaller.
      (await readDataSaver(supabase, user.id))
        ? { width: DATA_SAVER_IMAGE_WIDTH, quality: DATA_SAVER_IMAGE_QUALITY }
        : {}
    ) as unknown as PostWithAuthor[]
  );

  return NextResponse.json({
    posts: enriched,
    nextCursor,
    hasMore,
    mode,
    friends: friendIds.length,
    following: followingIds.length,
  });
}
