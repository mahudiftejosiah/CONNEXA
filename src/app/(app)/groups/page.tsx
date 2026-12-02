import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppLayout } from "@/components/layout/AppLayout";
import { GroupsClient } from "./GroupsClient";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Groups" };

export default async function GroupsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // The groups the reader is in.
  const { data: myMemberships } = await supabase
    .from("group_memberships")
    .select("*, group:groups(*, owner:profiles(id, display_name, username, avatar_url, gender))")
    .eq("user_id", user.id)
    .eq("status", "member")
    .order("created_at", { ascending: false });

  // A request the reader is waiting on.
  const { data: myRequests } = await supabase
    .from("group_memberships")
    .select("*, group:groups(id, name, visibility)")
    .eq("user_id", user.id)
    .eq("status", "pending");

  // The groups the reader looks after, and the people waiting to come in.
  const { data: adminMemberships } = await supabase
    .from("group_memberships")
    .select("group_id")
    .eq("user_id", user.id)
    .eq("status", "member")
    .in("role", ["owner", "admin"]);

  const adminGroupIds = (adminMemberships || []).map((m) => m.group_id);

  const { data: joinRequests } = adminGroupIds.length
    ? await supabase
        .from("group_memberships")
        .select("*, profile:profiles(id, display_name, username, avatar_url, gender)")
        .in("group_id", adminGroupIds)
        .eq("status", "pending")
    : { data: [] };

  // Invitations waiting for the reader.
  const { data: invitations } = await supabase
    .from("group_invites")
    .select("*, group:groups(id, name, visibility, image_url, cover_url)")
    .eq("invitee_id", user.id)
    .eq("status", "pending");

  // The groups anybody may look at. The function knows about hidden groups and
  // about people who blocked each other; before migration 046 it does not
  // exist, so the list is built the old way.
  let discover: any[] = [];
  const { data: discovered } = await supabase.rpc("discover_groups", {
    p_search: null,
    p_category: null,
    p_limit: 24,
  });
  if (discovered) {
    discover = discovered;
  } else {
    const { data: fallback } = await supabase
      .from("groups")
      .select("id, name, description, image_url, cover_url, category, visibility, member_count, owner_id")
      .eq("visibility", "public")
      .order("member_count", { ascending: false })
      .limit(24);
    discover = (fallback || []).map((g) => ({ ...g, is_member: false }));
  }

  // The groups that suit the reader's interests.
  let recommended: any[] = [];
  const { data: suggested } = await supabase.rpc("recommended_groups", { p_limit: 6 });
  if (suggested) {
    recommended = suggested;
  } else {
    recommended = discover
      .filter((g) => !g.is_member)
      .slice(0, 6)
      .map((g) => ({
        id: g.id,
        name: g.name,
        description: g.description,
        image_url: g.image_url,
        cover_url: g.cover_url,
        category: g.category,
        member_count: g.member_count,
      }));
  }

  const myGroupIds = new Set((myMemberships || []).map((m) => m.group_id));
  const visibleDiscover = discover.filter((g) => !myGroupIds.has(g.id));

  return (
    <AppLayout>
      <GroupsClient
        myMemberships={(myMemberships || []) as any}
        myRequests={(myRequests || []) as any}
        joinRequests={(joinRequests || []) as any}
        invitations={(invitations || []) as any}
        discover={visibleDiscover as any}
        recommended={recommended as any}
        currentUserId={user.id}
      />
    </AppLayout>
  );
}
