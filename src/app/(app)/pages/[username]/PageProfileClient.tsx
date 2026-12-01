"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BadgeCheck,
  Building2,
  Globe,
  Link2,
  MapPin,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { PageLogo } from "@/components/pages/PageLogo";
import { PostCard } from "@/components/posts/PostCard";
import { togglePageFollow } from "@/lib/actions/pages";
import { cn } from "@/lib/utils";
import type { Page, PostWithAuthor } from "@/lib/supabase/types";
import toast from "react-hot-toast";

interface PageProfileClientProps {
  page: Page;
  isFollowing: boolean;
  currentUserId: string | null;
  followers: { user_id: string; created_at: string; profile: any }[];
  initialPosts: PostWithAuthor[];
}

type Tab = "posts" | "about" | "followers";

export function PageProfileClient({
  page,
  isFollowing,
  currentUserId,
  followers,
  initialPosts,
}: PageProfileClientProps) {
  const [following, setFollowing] = useState(isFollowing);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("posts");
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
    setFollowing(next);
    toast.success(next ? `Following ${page.name}.` : `Unfollowed ${page.name}.`);
    router.refresh();
  }

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "posts", label: "Posts", count: initialPosts.length },
    { key: "about", label: "About" },
    { key: "followers", label: "Followers", count: page.follower_count },
  ];

  return (
    <div className="space-y-4">
      {/* Cover */}
      <div className="card overflow-hidden">
        {page.cover_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={page.cover_url}
            alt={`${page.name} cover`}
            className="h-40 sm:h-56 w-full object-cover"
          />
        ) : (
          <div
            className="h-40 sm:h-56 w-full"
            style={{ background: "linear-gradient(135deg, #12372A 0%, #1c5c46 55%, #D6B875 130%)" }}
          />
        )}
      </div>

      <div className="card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end gap-4">
          <div className="-mt-12 sm:-mt-16">
            <span className="inline-block rounded-2xl bg-[var(--bg-card)] p-2 shadow-sm">
              <PageLogo src={page.avatar_url} name={page.name} size={112} />
            </span>
          </div>

          <div className="flex-1 min-w-0 space-y-1">
            <h1 className="text-2xl font-bold text-[var(--text-primary)] flex items-center gap-2 flex-wrap">
              {page.name}
              {page.is_verified && (
                <span title={page.is_official ? "Official CONNEXA page" : "Verified page"}>
                  <BadgeCheck
                    width={22}
                    height={22}
                    fill={page.is_official ? "#D6B875" : "#16a34a"}
                    stroke="#fff"
                    strokeWidth={1.4}
                  />
                </span>
              )}
              {page.is_official && (
                <span className="text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-[rgb(var(--a-600))] text-white">
                  Official
                </span>
              )}
              {page.is_suspended && (
                <span className="text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-red-500 text-white">
                  Suspended
                </span>
              )}
            </h1>

            <p className="text-sm text-[var(--text-secondary)] flex items-center gap-3 flex-wrap">
              <span className="flex items-center gap-1">
                <Users className="w-3.5 h-3.5" />
                {page.follower_count.toLocaleString()} {page.follower_count === 1 ? "follower" : "followers"}
              </span>
              <span className="flex items-center gap-1">
                <Building2 className="w-3.5 h-3.5" />
                {page.category}
              </span>
            </p>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={follow}
              disabled={busy}
              className={cn(
                "rounded-xl px-5 py-2.5 text-sm font-semibold transition-colors disabled:opacity-60",
                following
                  ? "bg-[var(--bg-soft)] text-[var(--text-primary)] hover:bg-[var(--border)]"
                  : "text-white hover:opacity-90"
              )}
              style={following ? undefined : { backgroundColor: "rgb(var(--a-600))" }}
            >
              {busy ? "Working…" : following ? "Following" : "Follow"}
            </button>
            {page.website && (
              <a
                href={page.website}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="rounded-xl px-3 py-2.5 text-sm font-semibold bg-[var(--bg-soft)] text-[var(--text-primary)] hover:bg-[var(--border)] inline-flex items-center gap-1.5"
              >
                <Globe className="w-4 h-4" />
                Website
              </a>
            )}
          </div>
        </div>

        {page.description && (
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{page.description}</p>
        )}

        <p className="text-[11px] leading-snug text-[var(--text-muted)] border-t border-[var(--border)] pt-3 flex items-start gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 mt-px flex-shrink-0" />
          {page.is_official
            ? "An official CONNEXA page, run with this organisation."
            : `A community page on CONNEXA about ${page.name}. It is not affiliated with, or endorsed by, ${page.name}. Please report anything that misuses its name.`}
        </p>
      </div>

      {/* Tabs */}
      <div className="card px-2">
        <div className="flex">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                "flex-1 py-3 text-sm font-semibold transition-colors border-b-2 -mb-px",
                tab === t.key
                  ? "border-[rgb(var(--a-600))] text-[var(--text-primary)]"
                  : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              {t.label}
              {typeof t.count === "number" && (
                <span className="ml-1.5 text-xs text-[var(--text-secondary)]">{t.count}</span>
              )}
            </button>
          ))}
        </div>
      </div>

      {tab === "posts" && (
        <div className="space-y-4">
          {initialPosts.length === 0 ? (
            <div className="card p-10 text-center">
              <p className="font-semibold text-[var(--text-primary)]">No posts yet</p>
              <p className="text-sm text-[var(--text-secondary)] mt-1">
                When this page publishes, its posts appear here and in the feed of everybody who
                follows it.
              </p>
            </div>
          ) : (
            initialPosts.map((post) => (
              <PostCard key={post.id} post={post} currentUserId={currentUserId ?? undefined} />
            ))
          )}
        </div>
      )}

      {tab === "about" && (
        <div className="card p-5 space-y-4">
          <h2 className="font-bold text-[var(--text-primary)]">Page information</h2>

          <dl className="space-y-3 text-sm">
            <div className="flex items-start gap-3">
              <dt className="w-32 flex-shrink-0 text-[var(--text-secondary)]">Category</dt>
              <dd className="text-[var(--text-primary)] capitalize">{page.category}</dd>
            </div>

            <div className="flex items-start gap-3">
              <dt className="w-32 flex-shrink-0 text-[var(--text-secondary)]">Name</dt>
              <dd className="text-[var(--text-primary)]">{page.name}</dd>
            </div>

            <div className="flex items-start gap-3">
              <dt className="w-32 flex-shrink-0 text-[var(--text-secondary)]">Username</dt>
              <dd className="text-[var(--text-primary)]">@{page.username}</dd>
            </div>

            {page.website && (
              <div className="flex items-start gap-3">
                <dt className="w-32 flex-shrink-0 text-[var(--text-secondary)]">Website</dt>
                <dd className="min-w-0">
                  <a
                    href={page.website}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex items-center gap-1.5 text-[rgb(var(--a-600))] hover:underline break-all"
                  >
                    <Link2 className="w-3.5 h-3.5 flex-shrink-0" />
                    {page.website}
                  </a>
                </dd>
              </div>
            )}

            {page.location && (
              <div className="flex items-start gap-3">
                <dt className="w-32 flex-shrink-0 text-[var(--text-secondary)]">Location</dt>
                <dd className="flex items-center gap-1.5 text-[var(--text-primary)]">
                  <MapPin className="w-3.5 h-3.5" />
                  {page.location}
                </dd>
              </div>
            )}

            <div className="flex items-start gap-3">
              <dt className="w-32 flex-shrink-0 text-[var(--text-secondary)]">Verification</dt>
              <dd className="text-[var(--text-primary)]">
                {page.is_verified
                  ? page.is_official
                    ? "Verified — an official CONNEXA page."
                    : "Verified — CONNEXA has confirmed this page speaks for the organisation it names."
                  : "Not verified."}
              </dd>
            </div>

            <div className="flex items-start gap-3">
              <dt className="w-32 flex-shrink-0 text-[var(--text-secondary)]">Created</dt>
              <dd className="text-[var(--text-primary)]">
                {new Date(page.created_at).toLocaleDateString(undefined, {
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })}
              </dd>
            </div>
          </dl>

          {page.bio && (
            <div className="border-t border-[var(--border)] pt-4">
              <p className="text-sm text-[var(--text-secondary)] whitespace-pre-wrap">{page.bio}</p>
            </div>
          )}
        </div>
      )}

      {tab === "followers" && (
        <div className="card divide-y divide-[var(--border)]">
          {followers.length === 0 ? (
            <p className="p-10 text-center text-sm text-[var(--text-secondary)]">
              Nobody follows this page yet.
            </p>
          ) : (
            followers.map((f) => (
              <div key={f.user_id} className="flex items-center gap-3 p-3">
                <Avatar
                  src={f.profile.avatar_url}
                  name={f.profile.display_name}
                  gender={f.profile.gender}
                  size={44}
                  username={f.profile.username}
                  userId={f.profile.id}
                />
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/profile/${f.profile.username}`}
                    className="font-semibold text-sm text-[var(--text-primary)] hover:underline block truncate"
                  >
                    {f.profile.display_name}
                  </Link>
                  <p className="text-xs text-[var(--text-secondary)] truncate">@{f.profile.username}</p>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
