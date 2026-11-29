import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The columns a post card needs.
 *
 * The page a post belongs to is joined in when the pages table is there.
 * Before migration 043 that column does not exist and PostgREST refuses the
 * whole query, so the plain form is used instead. The feed keeps working
 * either way.
 */
export const POST_SELECT_WITH_PAGE = "*, author:profiles(*), media:post_media(*), page:pages(*)";
export const POST_SELECT_PLAIN = "*, author:profiles(*), media:post_media(*)";

/**
 * Runs a posts query and returns the rows, with the page attached when the
 * database is able to.
 */
export async function selectPosts<T = any>(
  supabase: SupabaseClient<any>,
  build: (select: string) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const withPage = await build(POST_SELECT_WITH_PAGE);
  if (!withPage.error) return withPage.data ?? [];
  const plain = await build(POST_SELECT_PLAIN);
  return plain.data ?? [];
}
