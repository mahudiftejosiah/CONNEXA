import type { SupabaseClient } from "@supabase/supabase-js";

const SIGNED_URL_TTL_SECONDS = 60 * 60 * 6;

/**
 * How a file is served.
 *
 * Data Saver asks for a smaller copy of an image: the storage service
 * resizes it on the way out, so the reader downloads a fraction of the bytes.
 */
export type MediaSignOptions = {
  /** Serve images at this width instead of the original size. */
  width?: number;
  /** Image quality, 20-100. */
  quality?: number;
};

// Accepts both the browser client and the SSR client (typed with the Database
// schema) without fighting supabase-js generic variance.
type MediaClient = { storage: SupabaseClient["storage"] };

async function signPaths(
  supabase: MediaClient,
  bucket: string,
  paths: (string | null | undefined)[],
  options: MediaSignOptions = {}
): Promise<Map<string, string>> {
  // Legacy rows may still hold absolute URLs (avatars/covers are public by design).
  const unique = Array.from(
    new Set(paths.filter((p): p is string => !!p && !/^[a-z][a-z0-9+.-]*:\/\//i.test(p)))
  );
  const map = new Map<string, string>();
  if (unique.length === 0) return map;

  // Without a width the bulk call is one round trip for the whole list.
  if (!options.width) {
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrls(unique, SIGNED_URL_TTL_SECONDS);
    if (!error && data) {
      data.forEach((entry, i) => {
        if (entry?.signedUrl) map.set(unique[i], entry.signedUrl);
      });
    }
    return map;
  }

  // With a width every file needs its own signature, because the resize is
  // baked into it. The calls run together, so this is one round trip's worth
  // of waiting rather than one after another.
  const signed = await Promise.all(
    unique.map(async (path) => {
      const { data, error } = await supabase.storage
        .from(bucket)
        .createSignedUrl(path, SIGNED_URL_TTL_SECONDS, {
          transform: {
            width: options.width,
            resize: "cover",
            quality: options.quality ?? 55,
          },
        });
      return error ? null : data?.signedUrl ?? null;
    })
  );
  signed.forEach((url, i) => {
    if (url) map.set(unique[i], url);
  });
  return map;
}

/**
 * Replaces storage paths in `media[].url` (and shared-post media) with
 * time-limited signed URLs. Mutates and returns the same array.
 *
 * Only images are resized. A video or a voice note is signed as it is: the
 * storage service cannot shrink one, and pretending otherwise would break
 * the file.
 */
export async function signPostMedia<T>(
  supabase: MediaClient,
  posts: T[],
  options: MediaSignOptions = {}
): Promise<T[]> {
  const imagePaths: string[] = [];
  const otherPaths: string[] = [];

  for (const p of posts as any[]) {
    for (const list of [p?.media, p?.shared_post?.media]) {
      if (!Array.isArray(list)) continue;
      for (const m of list) {
        if (!m?.url) continue;
        if (m?.type === "image") imagePaths.push(m.url);
        else otherPaths.push(m.url);
      }
    }
  }

  const [imageMap, otherMap] = await Promise.all([
    signPaths(supabase, "post-media", imagePaths, options),
    signPaths(supabase, "post-media", otherPaths),
  ]);

  if (imageMap.size === 0 && otherMap.size === 0) return posts;

  for (const p of posts as any[]) {
    for (const list of [p?.media, p?.shared_post?.media]) {
      if (Array.isArray(list)) {
        for (const m of list) {
          if (imageMap.has(m.url)) m.url = imageMap.get(m.url)!;
          else if (otherMap.has(m.url)) m.url = otherMap.get(m.url)!;
        }
      }
    }
  }
  return posts;
}

/**
 * Replaces `media_url` storage paths on story rows with signed URLs. Only a
 * story that is a picture is resized; a video is signed as it is.
 */
export async function signStoryMedia<T>(
  supabase: MediaClient,
  stories: T[],
  options: MediaSignOptions = {}
): Promise<T[]> {
  const imagePaths: (string | null | undefined)[] = [];
  const otherPaths: (string | null | undefined)[] = [];

  for (const s of stories as any[]) {
    if (!s?.media_url) continue;
    if (s?.media_type === "image") imagePaths.push(s.media_url);
    else otherPaths.push(s.media_url);
  }

  const [imageMap, otherMap] = await Promise.all([
    signPaths(supabase, "stories", imagePaths, options),
    signPaths(supabase, "stories", otherPaths),
  ]);

  if (imageMap.size === 0 && otherMap.size === 0) return stories;

  for (const s of stories as any[]) {
    if (imageMap.has(s.media_url)) s.media_url = imageMap.get(s.media_url)!;
    else if (otherMap.has(s.media_url)) s.media_url = otherMap.get(s.media_url)!;
  }
  return stories;
}

/**
 * Public URL for a file in the single PRO bucket. Rows keep the storage path so
 * an administrator can replace or delete the object without touching the table.
 */
export function proMediaUrl(supabase: MediaClient, path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) return path;
  return supabase.storage.from("pro-media").getPublicUrl(path).data.publicUrl;
}

const PRO_MEDIA_MAX_BYTES = 25 * 1024 * 1024; // 25MB

/**
 * Sends a PRO upload from the browser straight to storage. Routing it through a
 * server action caps the request at the host's body limit (measured in single
 * megabytes), which no real audio track fits under.
 */
export async function uploadProMediaFile(
  supabase: MediaClient & { auth: SupabaseClient["auth"] },
  file: File,
  folder: string
): Promise<{ path: string; url: string } | { error: string }> {
  if (file.size === 0) return { error: "Choose a file first." };
  if (file.size > PRO_MEDIA_MAX_BYTES) return { error: "That file is over 25 MB." };
  const { data } = await supabase.auth.getUser();
  const userId = data.user?.id;
  if (!userId) return { error: "Your session expired. Sign in again." };
  const safeFolder = folder.replace(/[^a-z0-9_-]/gi, "").slice(0, 24) || "misc";
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
  const path = `${userId}/${safeFolder}/${Date.now()}-${safeName}`;
  const { error } = await supabase.storage.from("pro-media").upload(path, file, {
    upsert: false,
    contentType: file.type || undefined,
  });
  if (error) {
    return {
      error: /bucket/i.test(error.message)
        ? "Uploads need migration 031 (the pro-media bucket)."
        : "That upload was refused. " + error.message,
    };
  }
  const { data: pub } = supabase.storage.from("pro-media").getPublicUrl(path);
  return { path, url: pub.publicUrl };
}
