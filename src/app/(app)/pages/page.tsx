import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppLayout } from "@/components/layout/AppLayout";
import { PagesClient } from "./PagesClient";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Pages" };

export default async function PagesPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Before migration 043 the table is not there at all. The check below says
  // so plainly instead of the page pretending to be empty.
  const probe = await supabase.from("pages").select("id").limit(1);
  const missing = !!probe.error;

  let pages: any[] = [];
  let followingIds: string[] = [];

  if (!missing) {
    const [pagesRes, followsRes] = await Promise.all([
      supabase
        .from("pages")
        .select("*")
        .eq("is_suspended", false)
        .order("is_featured", { ascending: false })
        .order("follower_count", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(120),
      supabase.from("page_followers").select("page_id").eq("user_id", user.id),
    ]);
    pages = pagesRes.data || [];
    followingIds = (followsRes.data || []).map((f) => f.page_id);
  }

  return (
    <AppLayout>
      <PagesClient
        initialPages={pages}
        followingIds={followingIds}
        needsMigration={missing}
      />
    </AppLayout>
  );
}
