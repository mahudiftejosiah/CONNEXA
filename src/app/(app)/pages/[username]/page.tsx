import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signPostMedia } from "@/lib/media";
import { attachSharedPosts } from "@/lib/shared-posts";
import { AppLayout } from "@/components/layout/AppLayout";
import { PageProfileClient } from "./PageProfileClient";
import type { Metadata } from "next";

interface Props { params: Promise<{ username: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  return { title: `@${username}` };
}

export default async function PageProfilePage({ params }: Props) {
  const { username } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const probe = await supabase.from("pages").select("id").limit(1);
  if (probe.error) notFound();

  const { data: page } = await supabase
    .from("pages")
    .select("*")
    .eq("username", username)
    .maybeSingle();

  if (!page) notFound();

  // A suspended page is only visible to the administrator who suspended it.
  if (page.is_suspended) {
    const { data: me } = user
      ? await supabase.from("profiles").select("is_admin").eq("id", user.id).maybeSingle()
      : { data: null };
    if (!me?.is_admin) notFound();
  }

  const [followRes, followerRowsRes] = await Promise.all([
    user
      ? supabase.from("page_followers").select("id").eq("page_id", page.id).eq("user_id", user.id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from("page_followers")
      .select("user_id, created_at, profile:profiles(id, username, display_name, avatar_url, gender)")
      .eq("page_id", page.id)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const followers = (followerRowsRes.data || [])
    .map((f: any) => ({ ...f, profile: Array.isArray(f.profile) ? f.profile[0] : f.profile }))
    .filter((f: any) => f.profile);

  // The page's timeline: its own posts, newest first.
  const { data: rawPosts } = await supabase
    .from("posts")
    .select("*, author:profiles(*), media:post_media(*)")
    .eq("page_id", page.id)
    .eq("visibility", "public")
    .order("created_at", { ascending: false })
    .limit(50);

  let posts: any[] = rawPosts || [];

  if (user && posts.length > 0) {
    const postIds = posts.map((p) => p.id);
    const [reactionsRes, savedRes] = await Promise.all([
      supabase.from("reactions").select("post_id, type").eq("user_id", user.id).in("post_id", postIds),
      supabase.from("saved_posts").select("post_id").eq("user_id", user.id).in("post_id", postIds),
    ]);
    const reactionMap = Object.fromEntries((reactionsRes.data || []).map((r) => r.type ? [r.post_id, r.type] : []));
    const savedSet = new Set((savedRes.data || []).map((s) => s.post_id));
    posts = posts.map((p) => ({
      ...p,
      user_reaction: reactionMap[p.id] || null,
      is_saved: savedSet.has(p.id),
      page,
    }));
    posts = await signPostMedia(supabase, await attachSharedPosts(supabase, posts));
  } else if (posts.length > 0) {
    posts = posts.map((p) => ({ ...p, page }));
    posts = await signPostMedia(supabase, await attachSharedPosts(supabase, posts));
  }

  return (
    <AppLayout>
      <PageProfileClient
        page={page as any}
        isFollowing={!!followRes.data}
        currentUserId={user?.id ?? null}
        followers={followers as any}
        initialPosts={posts as any}
      />
    </AppLayout>
  );
}
