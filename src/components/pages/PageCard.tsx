"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BadgeCheck, Building2, Globe } from "lucide-react";
import { PageLogo } from "@/components/pages/PageLogo";
import { togglePageFollow } from "@/lib/actions/pages";
import { cn } from "@/lib/utils";
import type { Page } from "@/lib/supabase/types";
import toast from "react-hot-toast";

interface PageCardProps {
  page: Page;
  following?: boolean;
  onFollowChange?: (pageId: string, following: boolean) => void;
  /** A page that CONNEXA runs with a partner says so, and says nothing else. */
  showDisclaimer?: boolean;
}

/**
 * One page in a list.
 *
 * The tick means CONNEXA has confirmed the page speaks for the organisation
 * it names. It does not mean the organisation has any deal with CONNEXA —
 * every page says so in as many words.
 */
export function PageCard({ page, following = false, onFollowChange, showDisclaimer = true }: PageCardProps) {
  const [isFollowing, setIsFollowing] = useState(following);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function follow() {
    if (busy) return;
    setBusy(true);
    const result = await togglePageFollow(page.id);
    setBusy(false);

    if (result && "error" in result && result.error) {
      toast.error(result.error);
      return;
    }
    const next = !!(result && "following" in result && result.following);
    setIsFollowing(next);
    onFollowChange?.(page.id, next);
    toast.success(next ? `Following ${page.name}.` : `Unfollowed ${page.name}.`);
    router.refresh();
  }

  return (
    <article className="card p-4 flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <Link href={`/pages/${page.username}`} className="flex-shrink-0" aria-label={`Open ${page.name}`}>
          <PageLogo src={page.avatar_url} name={page.name} size={56} />
        </Link>

        <div className="min-w-0 flex-1">
          <Link href={`/pages/${page.username}`} className="group inline-flex items-center gap-1.5 max-w-full">
            <span className="font-semibold text-[var(--text-primary)] truncate group-hover:underline">
              {page.name}
            </span>
            {page.is_verified && (
              <span title={page.is_official ? "Official CONNEXA page" : "Verified page"}>
                <BadgeCheck
                  width={16}
                  height={16}
                  fill={page.is_official ? "#D6B875" : "#16a34a"}
                  stroke="#fff"
                  strokeWidth={1.4}
                  className="flex-shrink-0"
                />
              </span>
            )}
          </Link>

          <p className="text-xs text-[var(--text-secondary)] flex items-center gap-1 mt-0.5">
            <Building2 className="w-3 h-3" />
            {page.category}
            {page.website && (
              <>
                <span aria-hidden="true">·</span>
                <Globe className="w-3 h-3" />
                <span className="truncate">{page.website.replace(/^https?:\/\//, "")}</span>
              </>
            )}
          </p>

          <p className="text-xs text-[var(--text-secondary)] mt-1">
            {page.follower_count.toLocaleString()}{" "}
            {page.follower_count === 1 ? "follower" : "followers"}
            {page.post_count > 0 && ` · ${page.post_count} posts`}
          </p>
        </div>
      </div>

      {page.description && (
        <p className="text-sm text-[var(--text-secondary)] line-clamp-2">{page.description}</p>
      )}

      {showDisclaimer && (
        <p className="text-[11px] leading-snug text-[var(--text-muted)] border-t border-[var(--border)] pt-2">
          {page.is_official
            ? "An official CONNEXA page, run with this organisation."
            : `A community page on CONNEXA about ${page.name}. It is not affiliated with, or endorsed by, ${page.name}.`}
        </p>
      )}

      <button
        type="button"
        onClick={follow}
        disabled={busy}
        className={cn(
          "w-full rounded-xl py-2 text-sm font-semibold transition-colors disabled:opacity-60",
          isFollowing
            ? "bg-[var(--bg-soft)] text-[var(--text-primary)] hover:bg-[var(--border)]"
            : "text-white hover:opacity-90"
        )}
        style={isFollowing ? undefined : { backgroundColor: "rgb(var(--a-600))" }}
      >
        {busy ? "Working…" : isFollowing ? "Following" : "Follow"}
      </button>
    </article>
  );
}
