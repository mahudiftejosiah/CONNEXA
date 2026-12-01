import { createAdminClient } from "@/lib/supabase/server";

/**
 * Removes chat media that has reached its 24-hour deadline.
 *
 * The database holds the deadline and clears the media record; the file
 * itself is then deleted from Storage, so the picture really is gone and
 * cannot be downloaded through any link.
 *
 * Only ever call this from the server: it uses the service role.
 */
export async function purgeExpiredChatMedia(): Promise<{
  cleared: number;
  removed: number;
  failures: string[];
}> {
  const supabase = await createAdminClient();

  const { data, error } = await supabase.rpc("purge_expired_chat_media");

  if (error) {
    // Before migration 044 there is nothing to purge, and the site is fine.
    return { cleared: 0, removed: 0, failures: [error.message] };
  }

  const row = Array.isArray(data) ? data[0] : data;
  const files: { bucket: string; path: string }[] = row?.files ?? [];

  // Group the files by bucket: the Storage API removes one bucket at a time.
  const byBucket = new Map<string, string[]>();
  for (const file of files) {
    if (!file?.bucket || !file?.path) continue;
    const list = byBucket.get(file.bucket) ?? [];
    list.push(file.path);
    byBucket.set(file.bucket, list);
  }

  let removed = 0;
  const failures: string[] = [];

  for (const [bucket, list] of Array.from(byBucket.entries())) {
    if (list.length === 0) continue;
    const { error: removeError } = await supabase.storage
      .from(bucket)
      .remove(list);
    if (removeError) failures.push(`${bucket}: ${removeError.message}`);
    else removed += list.length;
  }

  return { cleared: row?.cleared_messages ?? 0, removed, failures };
}
