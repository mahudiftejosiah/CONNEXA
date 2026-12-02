"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";

/**
 * Collections — a named album on somebody's profile.
 *
 * Every rule that matters (who may read a collection, who may like an item
 * in it, who may comment) is a rule of the database, so these actions only
 * have to report honestly what the database said.
 */

const MISSING_045 =
  "Collections need a one-time database update (migration 045) before CONNEXA can store them.";

function isMissingTable(message: string) {
  return /does not exist|not found|schema cache/i.test(message);
}

export async function createCollection(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  const name = ((formData.get("name") as string) || "").trim();
  const description = ((formData.get("description") as string) || "").trim();
  const privacy = (formData.get("privacy") as string) || "public";

  if (name.length < 1 || name.length > 80) {
    return { error: "Give the collection a name of up to 80 characters." };
  }
  if (privacy !== "public" && privacy !== "friends" && privacy !== "private") {
    return { error: "That is not a privacy CONNEXA knows." };
  }

  // The limit of ten is a trigger in the database, so the message comes from
  // there and is the same for everybody.
  const { data, error } = await supabase
    .from("collections")
    .insert({
      owner_id: user.id,
      name,
      description: description || null,
      privacy,
    })
    .select("id")
    .single();

  if (error) {
    if (isMissingTable(error.message)) return { error: MISSING_045 };
    if (/10 collections/i.test(error.message)) {
      return { error: "An account can hold 10 collections at a time. Remove one first." };
    }
    return { error: error.message };
  }

  revalidatePath("/settings/collections");
  return { success: true, id: data.id };
}

export async function updateCollection(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  const id = (formData.get("id") as string) || "";
  const name = ((formData.get("name") as string) || "").trim();
  const description = ((formData.get("description") as string) || "").trim();
  const privacy = (formData.get("privacy") as string) || "public";
  const coverUrl = ((formData.get("cover_url") as string) || "").trim();

  if (!id) return { error: "Which collection?" };
  if (name.length < 1 || name.length > 80) {
    return { error: "Give the collection a name of up to 80 characters." };
  }
  if (privacy !== "public" && privacy !== "friends" && privacy !== "private") {
    return { error: "That is not a privacy CONNEXA knows." };
  }

  const { error } = await supabase
    .from("collections")
    .update({
      name,
      description: description || null,
      privacy,
      cover_url: coverUrl || null,
    })
    .eq("id", id)
    .eq("owner_id", user.id);

  if (error) {
    if (isMissingTable(error.message)) return { error: MISSING_045 };
    return { error: error.message };
  }

  revalidatePath("/settings/collections");
  revalidatePath("/profile");
  return { success: true };
}

export async function deleteCollection(collectionId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  const { error } = await supabase
    .from("collections")
    .delete()
    .eq("id", collectionId)
    .eq("owner_id", user.id);

  if (error) {
    if (isMissingTable(error.message)) return { error: MISSING_045 };
    return { error: error.message };
  }

  revalidatePath("/settings/collections");
  revalidatePath("/profile");
  return { success: true };
}

/**
 * Adds something to a collection: either a file the person uploaded for it,
 * or a post they already wrote.
 */
export async function addCollectionItem(
  collectionId: string,
  item: {
    media_url?: string | null;
    media_kind?: "image" | "video" | null;
    post_id?: string | null;
    caption?: string | null;
  }
) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  if (!collectionId) return { error: "Which collection?" };
  if (!item.media_url && !item.post_id) {
    return { error: "There is nothing to add." };
  }

  // The new item goes at the end of the album.
  const { count: existing } = await supabase
    .from("collection_items")
    .select("id", { count: "exact", head: true })
    .eq("collection_id", collectionId);

  const position = typeof existing === "number" ? existing : 0;

  const { error } = await supabase.from("collection_items").insert({
    collection_id: collectionId,
    media_url: item.media_url ?? null,
    media_kind: item.media_kind ?? null,
    post_id: item.post_id ?? null,
    caption: item.caption ?? null,
    position,
  });

  if (error) {
    if (isMissingTable(error.message)) return { error: MISSING_045 };
    return { error: error.message };
  }

  revalidatePath("/profile");
  return { success: true };
}

export async function removeCollectionItem(itemId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  const { error } = await supabase.from("collection_items").delete().eq("id", itemId);

  if (error) {
    if (isMissingTable(error.message)) return { error: MISSING_045 };
    return { error: error.message };
  }

  revalidatePath("/profile");
  return { success: true };
}

/**
 * Follows or stops following a collection. The database refuses to follow a
 * collection that cannot be read, so a private collection cannot be
 * subscribed to by anybody else.
 */
export async function toggleCollectionFollow(collectionId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  const { data: existing } = await supabase
    .from("collection_followers")
    .select("collection_id")
    .eq("collection_id", collectionId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (existing) {
    const { error } = await supabase
      .from("collection_followers")
      .delete()
      .eq("collection_id", collectionId)
      .eq("user_id", user.id);

    if (error) {
      if (isMissingTable(error.message)) return { error: MISSING_045 };
      return { error: error.message };
    }
    return { success: true, following: false };
  }

  const { error } = await supabase
    .from("collection_followers")
    .insert({ collection_id: collectionId, user_id: user.id });

  if (error) {
    if (isMissingTable(error.message)) return { error: MISSING_045 };
    return { error: error.message };
  }
  return { success: true, following: true };
}

export async function toggleCollectionItemLike(itemId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  const { data: existing } = await supabase
    .from("collection_item_likes")
    .select("item_id")
    .eq("item_id", itemId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (existing) {
    const { error } = await supabase
      .from("collection_item_likes")
      .delete()
      .eq("item_id", itemId)
      .eq("user_id", user.id);

    if (error) {
      if (isMissingTable(error.message)) return { error: MISSING_045 };
      return { error: error.message };
    }
    return { success: true, liked: false };
  }

  const { error } = await supabase
    .from("collection_item_likes")
    .insert({ item_id: itemId, user_id: user.id });

  if (error) {
    if (isMissingTable(error.message)) return { error: MISSING_045 };
    return { error: error.message };
  }
  return { success: true, liked: true };
}

export async function addCollectionComment(itemId: string, content: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  const text = (content || "").trim();
  if (!text) return { error: "Write something first." };
  if (text.length > 2000) return { error: "That comment is too long." };

  const { error } = await supabase.from("collection_comments").insert({
    item_id: itemId,
    author_id: user.id,
    content: text,
  });

  if (error) {
    if (isMissingTable(error.message)) return { error: MISSING_045 };
    return { error: error.message };
  }

  revalidatePath("/profile");
  return { success: true };
}

/**
 * Hands out the links for the files in a collection.
 *
 * The bucket is private, so a link is only given to a reader who is allowed
 * to see the collection it belongs to. The check is the database's: the
 * query below only returns the items the reader may read, because the
 * privacy rules are row level security rules.
 */
export async function signCollectionMedia(paths: string[]) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  const wanted = paths.filter((p) => !!p && !/^[a-z][a-z0-9+.-]*:\/\//i.test(p));
  if (wanted.length === 0) return { urls: {} as Record<string, string> };

  // The items the reader may read. Anything not in this list is not signed.
  const { data: readable, error: readError } = await supabase
    .from("collection_items")
    .select("media_url")
    .in("media_url", wanted);

  if (readError) {
    if (isMissingTable(readError.message)) return { error: MISSING_045 };
    return { error: readError.message };
  }

  const allowed = new Set((readable || []).map((r) => r.media_url as string));
  const toSign = wanted.filter((p) => allowed.has(p));
  if (toSign.length === 0) return { urls: {} as Record<string, string> };

  const { data, error } = await supabase.storage
    .from("collection-media")
    .createSignedUrls(toSign, 60 * 60);

  if (error) return { error: error.message };

  const urls: Record<string, string> = {};
  (data || []).forEach((entry) => {
    if (entry?.path && entry?.signedUrl) urls[entry.path] = entry.signedUrl;
  });

  return { urls };
}
