"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { notifyUser } from "@/lib/notify";
import {
  GROUP_PERMISSIONS,
  type GroupVisibility,
} from "@/lib/groups";

/**
 * Groups — the administration of a community.
 *
 * A group is a community with a chat, a list of members and a set of people
 * who look after it. Everything that matters is decided by the database
 * (migration 046): who may write, who may announce, who may approve a join
 * request and who may change a role. These actions only report honestly what
 * the database said.
 */

const MISSING_046 =
  "Groups need a one-time database update (migration 046) before CONNEXA can run them properly.";

function isMissingTable(message: string) {
  return /does not exist|not found|schema cache/i.test(message);
}

async function currentUserId() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, userId: user?.id ?? null };
}

/* ---------------------------------------------------------------------------
   Creating and changing a group
   --------------------------------------------------------------------------- */

export async function createGroup(input: {
  name: string;
  description?: string | null;
  category?: string | null;
  visibility?: GroupVisibility;
  image_url?: string | null;
  cover_url?: string | null;
}) {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { error: "Unauthorized" };

  const name = (input.name || "").trim();
  if (name.length < 2 || name.length > 100) {
    return { error: "Give the group a name of 2 to 100 characters." };
  }

  const visibility: GroupVisibility =
    input.visibility === "private" || input.visibility === "hidden" ? input.visibility : "public";

  const { data: group, error } = await supabase
    .from("groups")
    .insert({
      name,
      description: (input.description || "").trim() || null,
      category: (input.category || "community").trim() || "community",
      visibility,
      image_url: input.image_url || null,
      cover_url: input.cover_url || null,
      owner_id: userId,
    })
    .select("id")
    .single();

  if (error || !group) {
    if (error && isMissingTable(error.message)) return { error: MISSING_046 };
    return { error: error?.message || "The group could not be created." };
  }

  // The owner is the first member. The database makes this true whatever the
  // screen sends.
  const { error: memberError } = await supabase
    .from("group_memberships")
    .insert({ group_id: group.id, user_id: userId, role: "owner", status: "member" });

  if (memberError) {
    if (isMissingTable(memberError.message)) return { error: MISSING_046 };
    return { error: memberError.message };
  }

  revalidatePath("/groups");
  return { success: true, id: group.id };
}

export async function updateGroupSettings(input: {
  groupId: string;
  name?: string | null;
  description?: string | null;
  category?: string | null;
  visibility?: GroupVisibility | null;
  members_can_post?: "members" | "admins" | null;
  rules?: string | null;
  image_url?: string | null;
  cover_url?: string | null;
}) {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { error: "Unauthorized" };
  if (!input.groupId) return { error: "Which group?" };

  const { error } = await supabase.rpc("update_group_settings", {
    p_group: input.groupId,
    p_name: input.name ?? null,
    p_description: input.description ?? null,
    p_category: input.category ?? null,
    p_visibility: input.visibility ?? null,
    p_members_can_post: input.members_can_post ?? null,
    p_rules: input.rules ?? null,
    p_image_url: input.image_url ?? null,
    p_cover_url: input.cover_url ?? null,
  });

  if (error) {
    if (isMissingTable(error.message) || /function/i.test(error.message)) return { error: MISSING_046 };
    return { error: error.message };
  }

  revalidatePath("/groups");
  revalidatePath(`/groups/${input.groupId}`);
  return { success: true };
}

/* ---------------------------------------------------------------------------
   Joining and leaving
   --------------------------------------------------------------------------- */

export async function joinGroup(groupId: string) {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { error: "Unauthorized" };
  if (!groupId) return { error: "Which group?" };

  const { data: existing } = await supabase
    .from("group_memberships")
    .select("status")
    .eq("group_id", groupId)
    .eq("user_id", userId)
    .maybeSingle();

  if (existing?.status === "member") return { success: true, joined: true };
  if (existing?.status === "pending") {
    return { success: true, joined: false, message: "Your request is waiting for an administrator." };
  }

  const { error } = await supabase
    .from("group_memberships")
    .insert({ group_id: groupId, user_id: userId });

  if (error) {
    if (isMissingTable(error.message)) return { error: MISSING_046 };
    // The database refused: the group is hidden, or it is full, or the reader
    // is blocked.
    return { error: "That group could not be joined. " + error.message };
  }

  revalidatePath("/groups");
  return { success: true, joined: true };
}

export async function leaveGroup(groupId: string) {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { error: "Unauthorized" };

  const { error } = await supabase
    .from("group_memberships")
    .delete()
    .eq("group_id", groupId)
    .eq("user_id", userId);

  if (error) {
    if (isMissingTable(error.message)) return { error: MISSING_046 };
    return { error: error.message };
  }

  revalidatePath("/groups");
  return { success: true };
}

/* ---------------------------------------------------------------------------
   Invitations
   --------------------------------------------------------------------------- */

export async function inviteToGroup(groupId: string, inviteeId: string) {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { error: "Unauthorized" };
  if (!groupId || !inviteeId) return { error: "Who should be invited?" };
  if (inviteeId === userId) return { error: "You are already in the group." };

  const { error } = await supabase
    .from("group_invites")
    .insert({ group_id: groupId, inviter_id: userId, invitee_id: inviteeId });

  if (error) {
    if (isMissingTable(error.message)) return { error: MISSING_046 };
    return { error: error.message };
  }

  const { data: group } = await supabase
    .from("groups")
    .select("name")
    .eq("id", groupId)
    .maybeSingle();

  await notifyUser(
    {
      userId: inviteeId,
      actorId: userId,
      category: "follows",
      type: "group_invite",
      entityId: groupId,
      entityType: "group",
      message: `You were invited to join ${group?.name || "a group"}`,
    },
    supabase
  );

  return { success: true };
}

export async function respondToGroupInvite(inviteId: string, accept: boolean) {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { error: "Unauthorized" };

  const { data: invite, error: readError } = await supabase
    .from("group_invites")
    .select("*")
    .eq("id", inviteId)
    .maybeSingle();

  if (readError) {
    if (isMissingTable(readError.message)) return { error: MISSING_046 };
    return { error: readError.message };
  }
  if (!invite) return { error: "That invitation is no longer there." };
  if (invite.invitee_id !== userId) return { error: "That invitation is not yours." };

  const { error: updateError } = await supabase
    .from("group_invites")
    .update({
      status: accept ? "accepted" : "declined",
      responded_at: new Date().toISOString(),
    })
    .eq("id", inviteId);

  if (updateError) {
    if (isMissingTable(updateError.message)) return { error: MISSING_046 };
    return { error: updateError.message };
  }

  if (accept) {
    // The database sees the accepted invitation and lets them in at once.
    const { error: memberError } = await supabase
      .from("group_memberships")
      .insert({ group_id: invite.group_id, user_id: userId });

    if (memberError) {
      if (isMissingTable(memberError.message)) return { error: MISSING_046 };
      return { error: memberError.message };
    }
  }

  revalidatePath("/groups");
  return { success: true };
}

/* ---------------------------------------------------------------------------
   The administration of a group
   --------------------------------------------------------------------------- */

export async function respondToGroupRequest(groupId: string, personId: string, accept: boolean) {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { error: "Unauthorized" };

  const { error } = await supabase.rpc("respond_to_group_request", {
    p_group: groupId,
    p_person: personId,
    p_accept: accept,
  });

  if (error) {
    if (isMissingTable(error.message) || /function/i.test(error.message)) return { error: MISSING_046 };
    return { error: error.message };
  }

  if (accept) {
    const { data: group } = await supabase
      .from("groups")
      .select("name")
      .eq("id", groupId)
      .maybeSingle();

    await notifyUser(
      {
        userId: personId,
        actorId: userId,
        category: "follows",
        type: "group_approved",
        entityId: groupId,
        entityType: "group",
        message: `You were accepted into ${group?.name || "the group"}`,
      },
      supabase
    );
  }

  revalidatePath(`/groups/${groupId}`);
  return { success: true };
}

export async function removeGroupMember(groupId: string, personId: string) {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { error: "Unauthorized" };

  const { error } = await supabase.rpc("remove_group_member", {
    p_group: groupId,
    p_person: personId,
  });

  if (error) {
    if (isMissingTable(error.message) || /function/i.test(error.message)) return { error: MISSING_046 };
    return { error: error.message };
  }

  revalidatePath(`/groups/${groupId}`);
  return { success: true };
}

export async function setGroupMemberRole(
  groupId: string,
  personId: string,
  role: "owner" | "admin" | "moderator" | "member",
  customRoleId?: string | null
) {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { error: "Unauthorized" };

  const { error } = await supabase.rpc("set_group_member_role", {
    p_group: groupId,
    p_person: personId,
    p_role: role,
    p_custom_role: customRoleId ?? null,
  });

  if (error) {
    if (isMissingTable(error.message) || /function/i.test(error.message)) return { error: MISSING_046 };
    return { error: error.message };
  }

  revalidatePath(`/groups/${groupId}`);
  return { success: true };
}

/* ---------------------------------------------------------------------------
   Custom roles
   --------------------------------------------------------------------------- */

export async function createGroupRole(
  groupId: string,
  name: string,
  permissions: string[]
) {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { error: "Unauthorized" };

  const label = (name || "").trim();
  if (label.length < 1 || label.length > 40) {
    return { error: "Give the role a name of up to 40 characters." };
  }

  const allowed = GROUP_PERMISSIONS.map((p) => p.key);
  const chosen = permissions.filter((p) => allowed.includes(p as (typeof allowed)[number]));
  if (chosen.length === 0) {
    return { error: "Give the role at least one permission." };
  }

  const { error } = await supabase
    .from("group_roles")
    .insert({ group_id: groupId, name: label, permissions: chosen, created_by: userId });

  if (error) {
    if (isMissingTable(error.message)) return { error: MISSING_046 };
    return { error: error.message };
  }

  revalidatePath(`/groups/${groupId}`);
  return { success: true };
}

export async function deleteGroupRole(roleId: string) {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { error: "Unauthorized" };

  const { error } = await supabase.from("group_roles").delete().eq("id", roleId);

  if (error) {
    if (isMissingTable(error.message)) return { error: MISSING_046 };
    return { error: error.message };
  }

  revalidatePath("/groups");
  return { success: true };
}

/* ---------------------------------------------------------------------------
   The group chat
   --------------------------------------------------------------------------- */

/** The conversation of a group, made if it is not there yet. */
export async function getGroupConversationId(groupId: string) {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { error: "Unauthorized" };

  const { data, error } = await supabase.rpc("get_or_create_group_conversation", {
    p_group: groupId,
  });

  if (error) {
    if (isMissingTable(error.message) || /function/i.test(error.message)) return { error: MISSING_046 };
    return { error: error.message };
  }

  return { conversationId: data as string };
}

/** What the reader may do in a group. */
export async function getGroupPermissions(groupId: string) {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { error: "Unauthorized", permissions: [] as string[] };

  const { data, error } = await supabase.rpc("group_member_permissions", {
    p_group: groupId,
    p_user: userId,
  });

  if (error) {
    if (isMissingTable(error.message) || /function/i.test(error.message)) {
      return { error: MISSING_046, permissions: [] as string[] };
    }
    return { error: error.message, permissions: [] as string[] };
  }

  return { permissions: (data as string[]) || [] };
}

/**
 * Pins an announcement to the top of the group chat.
 *
 * An announcement is an ordinary message with a title that the
 * administrators put at the top, so it can be replied to, reacted to and
 * edited like any other message.
 */
export async function postGroupAnnouncement(
  groupId: string,
  title: string,
  content: string
) {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { error: "Unauthorized" };

  const heading = (title || "").trim();
  const body = (content || "").trim();
  if (!heading) return { error: "An announcement needs a title." };
  if (!body) return { error: "An announcement needs something to say." };

  const opened = await getGroupConversationId(groupId);
  if (opened.error) return { error: opened.error };
  const conversationId = opened.conversationId;
  if (!conversationId) return { error: "The group chat could not be opened." };

  const { error } = await supabase
    .from("messages")
    .insert({
      conversation_id: conversationId,
      sender_id: userId,
      content: body,
      is_announcement: true,
      announcement_title: heading,
      pinned_at: new Date().toISOString(),
      pinned_by: userId,
    });

  if (error) {
    if (isMissingTable(error.message)) return { error: MISSING_046 };
    return { error: error.message };
  }

  revalidatePath(`/groups/${groupId}`);
  return { success: true };
}

/* ---------------------------------------------------------------------------
   Group polls and group events
   --------------------------------------------------------------------------- */

/**
 * A poll in a group. It is the same poll the rest of the site uses, with the
 * group written on it, so votes and results work exactly as they already do.
 */
export async function createGroupPoll(input: {
  groupId: string;
  question: string;
  options: string[];
  closesAt?: string | null;
}) {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { error: "Unauthorized" };

  const question = (input.question || "").trim();
  if (question.length < 3 || question.length > 300) {
    return { error: "Ask the question in 3 to 300 characters." };
  }

  const options = (input.options || [])
    .map((o) => o.trim())
    .filter((o) => o.length > 0)
    .slice(0, 8);
  if (options.length < 2) {
    return { error: "A poll needs at least two choices." };
  }

  const { data: poll, error } = await supabase
    .from("polls")
    .insert({
      owner_id: userId,
      question,
      group_id: input.groupId,
      closes_at: input.closesAt || null,
      published: true,
    })
    .select("id")
    .single();

  if (error || !poll) {
    if (error && isMissingTable(error.message)) return { error: MISSING_046 };
    return { error: error?.message || "The poll could not be created." };
  }

  const { error: optionError } = await supabase
    .from("poll_options")
    .insert(options.map((label, position) => ({ poll_id: poll.id, label, position })));

  if (optionError) {
    return { error: optionError.message };
  }

  revalidatePath(`/groups/${input.groupId}`);
  return { success: true, id: poll.id };
}

/** An event in a group. It is the same event the rest of the site uses. */
export async function createGroupEvent(input: {
  groupId: string;
  title: string;
  startsAt: string;
  description?: string | null;
  location?: string | null;
}) {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { error: "Unauthorized" };

  const title = (input.title || "").trim();
  if (title.length < 1 || title.length > 160) {
    return { error: "Give the event a name of up to 160 characters." };
  }
  if (!input.startsAt) return { error: "An event needs a date and a time." };

  const { error } = await supabase.from("events").insert({
    owner_id: userId,
    title,
    description: (input.description || "").trim() || null,
    starts_at: input.startsAt,
    location: (input.location || "").trim() || null,
    group_id: input.groupId,
    published: true,
  });

  if (error) {
    if (isMissingTable(error.message)) return { error: MISSING_046 };
    return { error: error.message };
  }

  revalidatePath(`/groups/${input.groupId}`);
  return { success: true };
}
