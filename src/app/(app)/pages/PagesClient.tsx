"use client";

import { useMemo, useState } from "react";
import { Search, ShieldQuestion, Star } from "lucide-react";
import { PageCard } from "@/components/pages/PageCard";
import type { Page } from "@/lib/supabase/types";

interface PagesClientProps {
  initialPages: Page[];
  followingIds: string[];
  needsMigration?: boolean;
}

type Filter = "all" | "following" | "featured" | "verified";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All pages" },
  { key: "following", label: "Following" },
  { key: "featured", label: "Featured" },
  { key: "verified", label: "Verified" },
];

export function PagesClient({ initialPages, followingIds, needsMigration }: PagesClientProps) {
  const [pages, setPages] = useState<Page[]>(initialPages);
  const [following, setFollowing] = useState<Set<string>>(new Set(followingIds));
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return pages.filter((p) => {
      if (filter === "following" && !following.has(p.id)) return false;
      if (filter === "featured" && !p.is_featured) return false;
      if (filter === "verified" && !p.is_verified) return false;
      if (!term) return true;
      return (
        p.name.toLowerCase().includes(term) ||
        (p.username || "").toLowerCase().includes(term) ||
        (p.description || "").toLowerCase().includes(term) ||
        (p.category || "").toLowerCase().includes(term)
      );
    });
  }, [pages, filter, search, following]);

  if (needsMigration) {
    return (
      <div className="max-w-2xl mx-auto card p-8 text-center space-y-3">
        <ShieldQuestion className="w-10 h-10 mx-auto text-[var(--text-secondary)]" />
        <h1 className="text-xl font-bold text-[var(--text-primary)]">Pages are not switched on yet</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          The pages system needs a one-time database update (migration 043) before CONNEXA can
          store them. Everything else on the site works without it.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold text-[var(--text-primary)]">Pages</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Organisations and public figures with a voice on CONNEXA. Follow a page and its posts
          join your home feed.
        </p>
      </header>

      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-secondary)]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search pages"
            aria-label="Search pages"
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-card)] pl-9 pr-3 py-2.5 text-sm outline-none focus:border-[rgb(var(--a-500))]"
          />
        </div>

        <div className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={
                filter === f.key
                  ? "shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold text-white"
                  : "shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium bg-[var(--bg-soft)] text-[var(--text-secondary)] hover:bg-[var(--border)]"
              }
              style={filter === f.key ? { backgroundColor: "rgb(var(--a-600))" } : undefined}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="card p-10 text-center space-y-2">
          <Star className="w-8 h-8 mx-auto text-[var(--text-secondary)]" />
          <p className="font-semibold text-[var(--text-primary)]">
            {search ? "No page matches that search" : "No pages here yet"}
          </p>
          <p className="text-sm text-[var(--text-secondary)]">
            {search
              ? "Try another word, or clear the search."
              : "An administrator creates and verifies pages from the admin dashboard."}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((page) => (
            <PageCard
              key={page.id}
              page={page}
              following={following.has(page.id)}
              onFollowChange={(id, isFollowing) => {
                setFollowing((prev) => {
                  const next = new Set(prev);
                  if (isFollowing) next.add(id);
                  else next.delete(id);
                  return next;
                });
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
