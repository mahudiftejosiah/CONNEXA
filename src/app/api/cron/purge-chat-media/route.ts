import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { purgeExpiredChatMedia } from "@/lib/purge-chat-media";

export const dynamic = "force-dynamic";

/**
 * Removes chat media that has reached its 24-hour deadline.
 *
 * It runs two ways:
 *
 *  - on a timer (Vercel cron, see vercel.json), so the cleanup does not
 *    depend on anybody opening the app;
 *  - when a signed-in reader opens their chats, so the backlog is cleared
 *    between the timer runs.
 *
 * A request without a valid session and without the cron secret is refused:
 * the cleanup uses the service role and must not be open to the world.
 */
export async function GET(req: Request) {
  // The secret Vercel sends with a scheduled request.
  const cronSecret = process.env.CRON_SECRET;
  const cronHeader = req.headers.get("authorization");
  const isCron = !!cronSecret && cronHeader === `Bearer ${cronSecret}`;

  if (!isCron) {
    // No cron secret configured? Then only a signed-in reader may trigger it.
    // The check uses the ordinary client, because the admin client carries the
    // service role and would not see the reader's session.
    const userClient = await createClient();
    const { data } = await userClient.auth.getUser();
    if (!data?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const result = await purgeExpiredChatMedia();

  return NextResponse.json({
    ok: result.failures.length === 0,
    cleared: result.cleared,
    filesRemoved: result.removed,
    failures: result.failures,
  });
}
