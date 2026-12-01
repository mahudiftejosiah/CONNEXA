import { createClient } from "@/lib/supabase/client";

/**
 * One place decides whether a notification may be written.
 *
 * The database holds the reader's choices (`can_notify`), so a screen cannot
 * quietly ignore them. Every place that writes a notification goes through
 * here, which is what makes "switch this category off" mean something.
 */
export type NotifyCategory =
  | "likes"
  | "comments"
  | "follows"
  | "friend_requests"
  | "friend_accepted"
  | "messages"
  | "message_requests"
  | "story_replies"
  | "mentions"
  | "tags"
  | "marketplace"
  | "security";

export interface NotifyInput {
  /** Who the notice is for. */
  userId: string | null | undefined;
  category: NotifyCategory;
  /** The type string stored on the row, e.g. "post_reaction". */
  type: string;
  message: string;
  entityId?: string | null;
  entityType?: string | null;
  actorId?: string | null;
  /** The page's own handle, so the notice can open that page. */
  pageUsername?: string | null;
}

/**
 * Writes a notification unless the reader has switched this category off or
 * said that this person may not notify them.
 *
 * Before migration 044 the `can_notify` function does not exist. The
 * notification is then written as it always was — a missing preference must
 * never swallow a notice that is already working.
 */
/**
 * The client this module needs. The browser client and the server client are
 * both accepted, so a notification can be written from either side.
 */
type NotifyClient = {
  from: (table: string) => any;
  rpc: (fn: any, args?: any) => any;
};

export async function notifyUser(
  input: NotifyInput,
  client?: NotifyClient
): Promise<boolean> {
  const { userId, category, type, message, entityId, entityType, actorId, pageUsername } = input;
  if (!userId) return false;

  const supabase = client ?? createClient();

  const { data: allowed, error } = await supabase.rpc("can_notify", {
    p_target: userId,
    p_category: category,
  });

  if (!error && allowed === false) return false;

  const row: Record<string, unknown> = {
    user_id: userId,
    actor_id: actorId ?? null,
    type,
    entity_id: entityId ?? null,
    entity_type: entityType ?? null,
    message,
  };
  if (pageUsername) row.page_username = pageUsername;

  const { error: insertError } = await supabase.from("notifications").insert(row);
  if (insertError) {
    // A failed notice must never break the thing that caused it.
    console.warn("notification not written:", insertError.message);
    return false;
  }
  return true;
}
