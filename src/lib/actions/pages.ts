"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import type { Page } from "@/lib/supabase/types";

/**
 * Public pages.
 *
 * A page is a voice that is not a person: a newsroom, a club, a public
 * figure. Its posts live in the ordinary `posts` table, so comments,
 * reactions, shares and the feed behave exactly as they do for people.
 *
 * Everything here needs migration 043. Before that paste the tables are not
 * there, and every action says so plainly instead of failing halfway.
 */

const MIGRATION_NOTE =
  "Public pages need a one-time database update (migration 043) before CONNEXA can store them.";

/** A page's username: lowercase letters, digits and underscores. */
function normaliseUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 30);
}

async function isAdmin(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string
): Promise<boolean> {
  const { data } = await supabase
    .from("profiles")
    .select("is_admin")
    .eq("id", userId)
    .maybeSingle();
  return !!data?.is_admin;
}

/** True when the pages table is really there. */
async function pagesTableExists(supabase: Awaited<ReturnType<typeof createClient>>): Promise<boolean> {
  const { error } = await supabase.from("pages").select("id").limit(1);
  if (!error) return true;
  // A missing table and a missing column both come back as an error; either
  // way the page system cannot work until the migration is pasted.
  return false;
}

/**
 * Follows or unfollows a page.
 *
 * The database keeps the follower number correct on its own, so the browser
 * only has to say which way the button should go.
 */
export async function togglePageFollow(pageId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in to follow pages." };
  if (!pageId) return { error: "Unknown page." };

  if (!(await pagesTableExists(supabase))) return { error: MIGRATION_NOTE };

  const { data: existing } = await supabase
    .from("page_followers")
    .select("id")
    .eq("page_id", pageId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (existing) {
    const { error } = await supabase.from("page_followers").delete().eq("id", existing.id);
    if (error) return { error: error.message };
    revalidatePath("/pages");
    return { following: false };
  }

  const { error } = await supabase
    .from("page_followers")
    .insert({ page_id: pageId, user_id: user.id });
  if (error) return { error: error.message };

  revalidatePath("/pages");
  return { following: true };
}

/**
 * Creates a page. Only a site administrator may create one.
 */
export async function createPage(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in first." };

  if (!(await pagesTableExists(supabase))) return { error: MIGRATION_NOTE };
  if (!(await isAdmin(supabase, user.id))) return { error: "Only an administrator can create a page." };

  const name = ((formData.get("name") as string) || "").trim();
  const username = normaliseUsername((formData.get("username") as string) || name);
  const description = ((formData.get("description") as string) || "").trim();
  const bio = ((formData.get("bio") as string) || "").trim();
  const website = ((formData.get("website") as string) || "").trim();
  const location = ((formData.get("location") as string) || "").trim();
  const category = ((formData.get("category") as string) || "community").trim();
  const avatarUrl = ((formData.get("avatar_url") as string) || "").trim();
  const coverUrl = ((formData.get("cover_url") as string) || "").trim();

  if (!name) return { error: "Give the page a name." };
  if (username.length < 3) return { error: "The page username needs at least three characters." };
  if (website && !/^https?:\/\//i.test(website)) return { error: "The website must start with http:// or https://" };

  const { data: clash } = await supabase.from("pages").select("id").eq("username", username).maybeSingle();
  if (clash) return { error: "That page username is already taken." };

  const { data, error } = await supabase
    .from("pages")
    .insert({
      name,
      username,
      description: description || null,
      bio: bio || null,
      website: website || null,
      location: location || null,
      category: category || "community",
      avatar_url: avatarUrl || null,
      cover_url: coverUrl || null,
      created_by: user.id,
    })
    .select()
    .single();

  if (error) return { error: error.message };

  revalidatePath("/pages");
  return { success: true, page: data as Page };
}

/**
 * Edits a page. The four switches that decide how a page is presented
 * (verified, official, suspended, featured) belong to the site administrator
 * alone and are handled by setPageFlags.
 */
export async function updatePage(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in first." };

  if (!(await pagesTableExists(supabase))) return { error: MIGRATION_NOTE };

  const id = (formData.get("id") as string) || "";
  if (!id) return { error: "Unknown page." };

  const { data: page } = await supabase.from("pages").select("*").eq("id", id).maybeSingle();
  if (!page) return { error: "That page no longer exists." };

  const admin = await isAdmin(supabase, user.id);
  if (!admin && page.created_by !== user.id) {
    return { error: "You cannot edit this page." };
  }

  const name = ((formData.get("name") as string) || "").trim();
  const username = normaliseUsername((formData.get("username") as string) || page.username);
  const website = ((formData.get("website") as string) || "").trim();
  if (!name) return { error: "Give the page a name." };
  if (username.length < 3) return { error: "The page username needs at least three characters." };
  if (website && !/^https?:\/\//i.test(website)) return { error: "The website must start with http:// or https://" };

  const { data: clash } = await supabase.from("pages").select("id").eq("username", username).neq("id", id).maybeSingle();
  if (clash) return { error: "That page username is already taken." };

  const { error } = await supabase
    .from("pages")
    .update({
      name,
      username,
      description: ((formData.get("description") as string) || "").trim() || null,
      bio: ((formData.get("bio") as string) || "").trim() || null,
      website: website || null,
      location: ((formData.get("location") as string) || "").trim() || null,
      category: ((formData.get("category") as string) || "community").trim() || "community",
      avatar_url: ((formData.get("avatar_url") as string) || "").trim() || null,
      cover_url: ((formData.get("cover_url") as string) || "").trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);

  if (error) return { error: error.message };

  revalidatePath("/pages");
  revalidatePath(`/pages/${username}`);
  return { success: true };
}

/**
 * The administrator's switches: verified, official, suspended and featured.
 */
export async function setPageFlags(
  pageId: string,
  flags: { is_verified?: boolean; is_official?: boolean; is_suspended?: boolean; is_featured?: boolean }
) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in first." };
  if (!(await isAdmin(supabase, user.id))) return { error: "Only an administrator can do that." };
  if (!pageId) return { error: "Unknown page." };

  const patch: Record<string, boolean> = {};
  if (typeof flags.is_verified === "boolean") patch.is_verified = flags.is_verified;
  if (typeof flags.is_official === "boolean") patch.is_official = flags.is_official;
  if (typeof flags.is_suspended === "boolean") patch.is_suspended = flags.is_suspended;
  if (typeof flags.is_featured === "boolean") patch.is_featured = flags.is_featured;
  if (Object.keys(patch).length === 0) return { success: true };

  const { error } = await supabase.from("pages").update(patch).eq("id", pageId);
  if (error) return { error: error.message };

  revalidatePath("/pages");
  revalidatePath("/admin");
  return { success: true };
}

/**
 * Removes a page. Its own posts go with it — that is what a page is — and
 * nothing of any person is touched.
 */
export async function deletePage(pageId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in first." };
  if (!(await isAdmin(supabase, user.id))) return { error: "Only an administrator can remove a page." };
  if (!pageId) return { error: "Unknown page." };

  const { error } = await supabase.from("pages").delete().eq("id", pageId);
  if (error) return { error: error.message };

  revalidatePath("/pages");
  revalidatePath("/admin");
  return { success: true };
}

/**
 * Publishes a post as a page.
 *
 * The post goes into the ordinary posts table with the page named on it, so
 * the feed, the comments, the reactions and the notifications all treat it
 * like any other post.
 */
export async function createPagePost(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in first." };

  const pageId = (formData.get("page_id") as string) || "";
  const content = ((formData.get("content") as string) || "").trim();
  const files = formData.getAll("media") as File[];

  if (!pageId) return { error: "Choose which page publishes this." };
  if (!content && files.length === 0) return { error: "Write something or add media." };
  if (content.length > 5000) return { error: "Post content must be under 5000 characters." };

  const { data: page, error: pageError } = await supabase
    .from("pages")
    .select("*")
    .eq("id", pageId)
    .maybeSingle();

  if (pageError) return { error: MIGRATION_NOTE };
  if (!page) return { error: "That page no longer exists." };
  if (page.is_suspended) return { error: "That page is suspended." };

  const admin = await isAdmin(supabase, user.id);
  if (!admin && page.created_by !== user.id) {
    return { error: "You cannot post as this page." };
  }

  const { data: post, error: postError } = await supabase
    .from("posts")
    .insert({
      author_id: user.id,
      content,
      visibility: "public",
      group_id: null,
      page_id: pageId,
    })
    .select()
    .single();

  if (postError || !post) return { error: postError?.message || "Failed to publish." };

  const mediaInserts: {
    post_id: string;
    url: string;
    type: "image" | "video" | "audio";
    position: number;
  }[] = [];
  for (const file of files) {
    if (!file.size) continue;
    const isImage = file.type.startsWith("image/");
    const isVideo = file.type.startsWith("video/");
    if (!isImage && !isVideo) continue;
    const ext = file.name.split(".").pop()?.toLowerCase() || "bin";
    const path = `${user.id}/${post.id}_${Date.now()}.${ext}`;
    const { data: upload } = await supabase.storage
      .from("post-media")
      .upload(path, file, { upsert: false, contentType: file.type });
    if (upload) {
      mediaInserts.push({
        post_id: post.id,
        url: path,
        type: isImage ? "image" : "video",
        position: mediaInserts.length,
      });
    }
  }
  if (mediaInserts.length > 0) await supabase.from("post_media").insert(mediaInserts);

  revalidatePath("/feed");
  revalidatePath(`/pages/${page.username}`);
  revalidatePath("/pages");
  return { success: true, postId: post.id };
}

/**
 * Reads a page's own details from its official website, so the administrator
 * can fill a page in with the organisation's own words and its own picture
 * instead of an invented one.
 *
 * Only the page that the organisation itself publishes is read: the site
 * address that is typed in, and the og:image tag inside it.
 */
export async function fetchPagePreview(rawUrl: string) {
  const url = (rawUrl || "").trim();
  if (!url) return { error: "Type the page's website address first." };

  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
  } catch {
    return { error: "That does not look like a web address." };
  }

  if (parsed.protocol !== "https:") {
    return { error: "The address must start with https://" };
  }

  // Never read an address that points back into this machine or a private
  // network.
  const host = parsed.hostname.toLowerCase();
  const blocked =
    host === "localhost" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host);
  if (blocked) return { error: "That address cannot be read." };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const response = await fetch(parsed.toString(), {
      redirect: "follow",
      signal: controller.signal,
      headers: { "user-agent": "CONNEXA page setup", accept: "text/html,*/*" },
    });
    clearTimeout(timer);

    if (!response.ok) return { error: `That website answered ${response.status}.` };

    const html = (await response.text()).slice(0, 400_000);

    const meta = (property: string) => {
      const pattern = new RegExp(
        `<meta[^>]+(?:property|name)=["']${property}["'][^>]*>`,
        "i"
      );
      const tag = html.match(pattern)?.[0];
      if (!tag) return "";
      return (
        tag.match(/content=["']([^"']*)["']/i)?.[1] ??
        tag.match(/content=["']([^"']*)["'][^>]*$/i)?.[1] ??
        ""
      ).trim();
    };

    const titleTag = html.match(/<title[^>]*>([\s\S]{0,300}?)<\/title>/i)?.[1]?.trim() ?? "";
    const ogImage = meta("og:image") || meta("twitter:image");
    const ogDescription = meta("og:description") || meta("description");
    const ogTitle = meta("og:title");

    return {
      success: true,
      name: ogTitle || titleTag || parsed.hostname,
      description: ogDescription,
      avatar_url: ogImage,
      website: parsed.origin,
    };
  } catch {
    return { error: "That website could not be read. Fill the page in by hand." };
  }
}
