import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signPostMedia } from "@/lib/media";
import { AppLayout } from "@/components/layout/AppLayout";
import { GroupDetailClient } from "./GroupDetailClient";
import type { Metadata } from "next";

interface Props { params: Promise<{ id: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("groups").select("name").eq("id", id).single();
  return { title: data?.name || "Group" };
}

export default async function GroupDetailPage({ params }: Props) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: group } = await supabase
    .from("groups")
    .select("*, owner:profiles(id, display_name, username, avatar_url, gender)")
    .eq("id", id)
    .single();

  if (!group) notFound();

  const { data: membership } = await supabase
    .from("group_memberships")
    .select("*")
    .eq("group_id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  const isMember = membership?.status === "member";

  // A private or a hidden group is only for the people who are in it.
  if ((group.visibility === "private" || group.visibility === "hidden") && !isMember) {
    return (
      <AppLayout>
        <div className="card p-8 text-center space-y-3">
          <h1 className="text-xl font-bold">
            {group.visibility === "hidden" ? "Hidden group" : "Private group"}
          </h1>
          <p className="text-[var(--text-secondary)]">
            {group.visibility === "hidden"
              ? "This group is not in the list of groups anybody can find. You need an invitation."
              : "You must be a member to see this group."}
          </p>
          <a
            href="/groups"
            className="inline-block text-sm font-semibold text-brand-green-800 dark:text-brand-gold-400"
          >
            Back to groups
          </a>
        </div>
      </AppLayout>
    );
  }

  // The posts of the group. The forum the group already had is kept.
  const { data: rawPosts } = await supabase
    .from("posts")
    .select("*, author:profiles(*), media:post_media(*)")
    .eq("group_id", id)
    .order("created_at", { ascending: false })
    .limit(20);
  const posts = await signPostMedia(supabase, rawPosts || []);

  // The members.
  const { data: members } = await supabase
    .from("group_memberships")
    .select("*, profile:profiles(id, display_name, username, avatar_url, gender)")
    .eq("group_id", id)
    .eq("status", "member")
    .limit(200);

  // The people waiting to come in, for the administration.
  const { data: pending } = await supabase
    .from("group_memberships")
    .select("*, profile:profiles(id, display_name, username, avatar_url, gender)")
    .eq("group_id", id)
    .eq("status", "pending")
    .limit(100);

  // The custom roles the administrators made.
  const { data: roles } = await supabase
    .from("group_roles")
    .select("*")
    .eq("group_id", id)
    .order("name", { ascending: true });

  // The polls of the group.
  const { data: polls } = await supabase
    .from("polls")
    .select("*, options:poll_options(*)")
    .eq("group_id", id)
    .order("created_at", { ascending: false })
    .limit(20);

  // The events of the group.
  const { data: events } = await supabase
    .from("events")
    .select("*")
    .eq("group_id", id)
    .gte("starts_at", new Date().toISOString())
    .order("starts_at", { ascending: true })
    .limit(20);

  // The chat of the group. It is made if it is not there yet.
  let conversationId: string | null = null;
  let permissions: string[] = [];

  if (isMember) {
    const { data: convId } = await supabase.rpc("get_or_create_group_conversation", {
      p_group: id,
    });
    if (convId) conversationId = convId as string;

    const { data: perms } = await supabase.rpc("group_member_permissions", {
      p_group: id,
      p_user: user.id,
    });
    if (Array.isArray(perms)) permissions = perms as string[];
  }

  return (
    <AppLayout>
      <GroupDetailClient
        group={group as any}
        membership={(membership as any) ?? null}
        isMember={isMember}
        posts={(posts || []) as any}
        members={(members || []) as any}
        pending={(pending || []) as any}
        roles={(roles || []) as any}
        polls={(polls || []) as any}
        events={(events || []) as any}
        conversationId={conversationId}
        permissions={permissions}
        currentUserId={user.id}
      />
    </AppLayout>
  );
}
