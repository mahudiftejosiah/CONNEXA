import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Reads the reader's Data Saver choice.
 *
 * The column arrives with migration 044. Before that paste the read fails,
 * and Data Saver is simply off — the site behaves exactly as it always has.
 */
export async function readDataSaver(
  supabase: Pick<SupabaseClient, "from">,
  userId: string
): Promise<boolean> {
  const { data, error } = await supabase
    .from("user_preferences")
    .select("data_saver")
    .eq("user_id", userId)
    .limit(1);

  if (error || !data || data.length === 0) return false;
  return (data[0] as { data_saver?: boolean | null }).data_saver === true;
}

/**
 * The width a picture is served at when Data Saver is on.
 *
 * A phone screen is about 400 pixels wide; 640 leaves room for a large
 * screen without carrying a full-size photograph over a slow connection.
 */
export const DATA_SAVER_IMAGE_WIDTH = 640;

/** The image quality used when Data Saver is on (the service allows 20-100). */
export const DATA_SAVER_IMAGE_QUALITY = 55;
