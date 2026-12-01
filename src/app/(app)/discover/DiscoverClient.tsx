"use client";

import { useState } from "react";
import Link from "next/link";
import { Users, Globe, TrendingUp, UserPlus, Newspaper, Radio, Gamepad2, Clapperboard, ArrowRight, GraduationCap, Play, Star, ExternalLink, Fingerprint, Lock } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { PostCard } from "@/components/posts/PostCard";
import { PageLogo } from "@/components/pages/PageLogo";
import { StudyRoom } from "@/components/study/StudyRoom";
import { useFullscreen } from "@/lib/useFullscreen";
import { sendFriendRequest } from "@/lib/actions/friends";
import type { Profile, PostWithAuthor, Group, SiteShortcut, StudyBook, Page } from "@/lib/supabase/types";
import type { PoolReel } from "@/lib/reel-pool";
import toast from "react-hot-toast";
import { pluralize } from "@/lib/utils";
import { formatRelativeTime } from "@/lib/utils";

// The address printed under a featured site, without the scheme nobody reads.
const hostOf = (url: string) => url.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");

interface NewsEntry {
  channel: string;
  title: string;
  link: string;
  description: string;
  pubDate: string;
}

interface StudyCard {
  id: string;
  title: string;
  url: string;
  cover_url: string | null;
  description: string | null;
  created_at: string;
  added_by: { id: string; username: string; display_name: string; avatar_url: string | null } | null;
}

interface DiscoverClientProps {
  suggestedPeople: Profile[];
  publicGroups: (Group & { owner: Profile })[];
  trendingPosts: PostWithAuthor[];
  currentUserId: string;
  news: NewsEntry[];
  studyResources: StudyCard[];
  studySites: SiteShortcut[];
  featuredSites: SiteShortcut[];
  studyBooks: StudyBook[];
  watchReels: PoolReel[];
  hashingOpen?: boolean;
  liveOpen?: boolean;
  /** Pages for organisations and public figures (migration 043). */
  publicPages?: Page[];
}

export function DiscoverClient({ suggestedPeople, publicGroups, trendingPosts, currentUserId, news, studyResources, studySites, featuredSites, studyBooks, watchReels, hashingOpen = false, liveOpen = true, publicPages = [] }: DiscoverClientProps) {
  const [sentTo, setSentTo] = useState<Set<string>>(new Set());
  const [tab, setTab] = useState<"for-you" | "featured" | "study">("for-you");
  const room = useFullscreen<HTMLDivElement>();
  const [story, setStory] = useState<NewsEntry | null>(null);
  const [storyData, setStoryData] = useState<{ title: string; image: string | null; paragraphs: string[] } | null>(null);
  const [storyError, setStoryError] = useState<string | null>(null);

  // The story is read here rather than opened somewhere else: the server pulls
  // the article and the paragraphs render in this modal.
  async function openStory(n: NewsEntry) {
    setStory(n);
    setStoryData(null);
    setStoryError(null);
    try {
      const res = await fetch(`/api/news?url=${encodeURIComponent(n.link)}`);
      const json = await res.json();
      if (!res.ok) { setStoryError(json.error || "The story could not be read just now."); return; }
      setStoryData(json);
    } catch {
      setStoryError("The story could not be read just now.");
    }
  }

  // Asked for inside the click itself, so the browser honours it; a browser that
  // refuses (iPhone Safari has no element fullscreen) fills the viewport by CSS.
  function enterRoom() {
    setTab("study");
    room.enter();
  }
  function leaveRoom() {
    room.exit();
    setTab("for-you");
  }

  async function handleAddFriend(userId: string) {
    const res = await sendFriendRequest(userId);
    if (res.error) { toast.error(res.error); return; }
    setSentTo((p) => new Set(p).add(userId));
    toast.success("Friend request sent!");
  }

  return (
    <div className="space-y-8">
      {/* Hero banner */}
      <div className="relative overflow-hidden rounded-2xl p-6 sm:p-8 text-white"
        style={{ background: "linear-gradient(135deg, rgb(var(--a-900)), rgb(var(--a-700)) 55%, rgb(var(--b-600)))" }}>
        <div className="absolute -top-10 -right-10 w-40 h-40 rounded-full bg-white/10 blur-2xl" />
        <h1 className="text-2xl sm:text-3xl font-extrabold relative z-10">What&apos;s happening around you</h1>
        <p className="text-sm sm:text-base opacity-80 mt-1 max-w-lg relative z-10">
          World news, live moments, trending posts and people you should know — all in one place.
        </p>
        <div className="flex flex-wrap gap-2 mt-5 relative z-10">
          <Link href="/live" className="inline-flex items-center gap-2 bg-white/15 hover:bg-white/25 backdrop-blur px-4 py-2 rounded-xl text-sm font-semibold transition-colors">
            {liveOpen ? <Radio className="w-4 h-4" /> : <Lock className="w-4 h-4" />} Go Live
            {!liveOpen && <span className="text-[10px] font-extrabold uppercase tracking-wide px-1.5 py-px rounded" style={{ background: "var(--brand-gold)", color: "var(--brand-green)" }}>PRO</span>}
          </Link>
          <Link href="/games" className="inline-flex items-center gap-2 bg-white/15 hover:bg-white/25 backdrop-blur px-4 py-2 rounded-xl text-sm font-semibold transition-colors">
            <Gamepad2 className="w-4 h-4" /> Play games
          </Link>
          <Link href="/groups" className="inline-flex items-center gap-2 bg-white/15 hover:bg-white/25 backdrop-blur px-4 py-2 rounded-xl text-sm font-semibold transition-colors">
            <Users className="w-4 h-4" /> Join a community
          </Link>
          {hashingOpen && (
            <Link href="/hashing" className="inline-flex items-center gap-2 bg-white/15 hover:bg-white/25 backdrop-blur px-4 py-2 rounded-xl text-sm font-semibold transition-colors">
              <Fingerprint className="w-4 h-4" /> Hashing bot
            </Link>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 -mt-3">
        <button
          onClick={() => setTab("for-you")}
          className={"px-4 py-2 rounded-xl text-sm font-semibold border transition-colors " + (tab === "for-you" ? "text-white" : "hover:opacity-80")}
          style={tab === "for-you"
            ? { backgroundColor: "rgb(var(--a-800))", borderColor: "rgb(var(--a-800))" }
            : { backgroundColor: "var(--bg-card)", borderColor: "var(--border)", color: "var(--text-secondary)" }}
        >
          For you
        </button>
        <button
          onClick={() => setTab("featured")}
          className={"inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold border transition-colors " + (tab === "featured" ? "text-white" : "hover:opacity-80")}
          style={tab === "featured"
            ? { backgroundColor: "rgb(var(--a-800))", borderColor: "rgb(var(--a-800))" }
            : { backgroundColor: "var(--bg-card)", borderColor: "var(--border)", color: "var(--text-secondary)" }}
        >
          <Star className="w-4 h-4" /> Featured
        </button>
        <button
          onClick={enterRoom}
          className={"inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold border transition-colors " + (tab === "study" ? "text-white" : "hover:opacity-80")}
          style={tab === "study"
            ? { backgroundColor: "rgb(var(--a-800))", borderColor: "rgb(var(--a-800))" }
            : { backgroundColor: "var(--bg-card)", borderColor: "var(--border)", color: "var(--text-secondary)" }}
        >
          <GraduationCap className="w-4 h-4" /> Study Room
        </button>
      </div>

      {tab === "for-you" && (
        <>

      {/* News */}
      {news.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-bold flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
              <Newspaper className="w-5 h-5" style={{ color: "rgb(var(--a-800))" }} /> Latest news
            </h2>
            <span className="text-xs font-semibold px-2 py-1 rounded-full"
              style={{ backgroundColor: "rgb(var(--a-800) / 0.1)", color: "rgb(var(--a-800))" }}>
              BBC News
            </span>
          </div>
          <div className="rail flex gap-3 pb-2 snap-x snap-mandatory md:grid md:grid-cols-2 md:overflow-visible">
            {news.slice(0, 8).map((n) => (
              <button key={n.link} type="button" onClick={() => openStory(n)}
                className="card p-4 min-w-[75%] sm:min-w-[45%] md:min-w-0 snap-start hover:shadow-md transition-shadow flex flex-col gap-1.5 text-left">
                <div className="flex items-center gap-2 text-xs" style={{ color: "var(--text-secondary)" }}>
                  <span className="font-bold uppercase tracking-wide" style={{ color: "rgb(var(--a-600))" }}>{n.channel}</span>
                  <span>·</span>
                  <span>{(() => { const d = new Date(n.pubDate); return isNaN(d.getTime()) ? "" : formatRelativeTime(d.toISOString()); })()}</span>
                  <ArrowRight className="w-3.5 h-3.5 ml-auto" />
                </div>
                <p className="font-semibold text-sm leading-snug" style={{ color: "var(--text-primary)" }}>{n.title}</p>
                <p className="text-xs line-clamp-2" style={{ color: "var(--text-secondary)" }}>{n.description}</p>
                <p className="text-[11px] font-bold uppercase tracking-wide mt-auto pt-1" style={{ color: "rgb(var(--a-800))" }}>Read it here</p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Go live banner */}
      <Link href={liveOpen ? "/live" : "/pro#upgrade"} className="card p-4 flex items-center gap-4 hover:shadow-md transition-shadow border-l-4 !border-l-red-500">
        <div className="w-12 h-12 rounded-full bg-red-500/10 flex items-center justify-center flex-shrink-0">
          {liveOpen ? <Clapperboard className="w-6 h-6 text-red-500" /> : <Lock className="w-6 h-6 text-red-500" />}
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-sm flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
            Share a live moment
            {!liveOpen && <img src="/crown.png" alt="CONNEXA PRO" width={16} height={16} className="w-4 h-4" />}
          </p>
          <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
            {liveOpen
              ? "Go to your camera studio, record, and post it straight to your feed."
              : "The live room is a CONNEXA PRO feature. Upgrade to broadcast to your followers."}
          </p>
        </div>
        <span className="text-xs font-bold px-3 py-1.5 rounded-full flex-shrink-0 inline-flex items-center gap-1.5"
          style={liveOpen ? { backgroundColor: "#ef4444", color: "#fff" } : { backgroundColor: "var(--brand-gold)", color: "var(--brand-green)" }}>
          {liveOpen ? "GO LIVE" : <><Lock className="w-3 h-3" /> UNLOCK</>}
        </span>
      </Link>

      {/* Watch — a fresh online reel mix on every refresh */}
      {watchReels.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-bold flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
              <Clapperboard className="w-5 h-5" style={{ color: "rgb(var(--a-800))" }} /> Watch
            </h2>
            <Link href="/feed?tab=reels" className="text-sm hover:underline" style={{ color: "rgb(var(--a-800))" }}>Open Reels</Link>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {watchReels.slice(0, 8).map((r) => (
              <Link key={`${r.platform}-${r.external_id}`} href="/feed?tab=reels"
                className="rounded-2xl overflow-hidden border transition-transform hover:scale-[1.02]"
                style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border)" }}>
                <div className="relative h-40 bg-black">
                  {r.platform === "youtube" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`https://img.youtube.com/vi/${r.external_id}/hqdefault.jpg`} alt={r.caption}
                      loading="lazy" className="h-full w-full object-cover opacity-90" />
                  ) : (
                    <div className="h-full w-full flex items-center justify-center bg-gradient-to-br from-black via-[#10151f] to-black">
                      <Clapperboard className="w-8 h-8 text-white/40" />
                    </div>
                  )}
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="w-10 h-10 rounded-full bg-black/50 backdrop-blur flex items-center justify-center">
                      <Play className="w-5 h-5 text-white fill-white" />
                    </span>
                  </span>
                  <span className="absolute bottom-1.5 left-1.5 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-black/60 text-white">
                    {r.platform === "tiktok" ? "TikTok" : "YouTube"}
                  </span>
                </div>
                <p className="text-xs p-2.5 line-clamp-2" style={{ color: "var(--text-secondary)" }}>{r.caption}</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Suggested people */}
      {suggestedPeople.length > 0 && (
        <section>
          <h2 className="text-lg font-bold mb-3 flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
            <Users className="w-5 h-5" style={{ color: "rgb(var(--a-800))" }} /> People you may know
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {suggestedPeople.map((person) => (
              <div key={person.id} className="card p-4 flex items-center gap-3">
                <Avatar src={person.avatar_url} name={person.display_name} gender={person.gender} size={48} userId={person.id} username={person.username} />
                <div className="flex-1 min-w-0">
                  <Link
                    href={`/profile/${person.username}`}
                    className="font-semibold text-sm hover:underline block truncate"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {person.display_name}
                  </Link>
                  <p className="text-xs truncate" style={{ color: "var(--text-secondary)" }}>
                    @{person.username}
                  </p>
                  {person.bio && (
                    <p className="text-xs truncate mt-0.5" style={{ color: "var(--text-secondary)" }}>
                      {person.bio}
                    </p>
                  )}
                </div>
                <Button
                  size="sm"
                  variant={sentTo.has(person.id) ? "ghost" : "primary"}
                  icon={<UserPlus className="w-3.5 h-3.5" />}
                  onClick={() => !sentTo.has(person.id) && handleAddFriend(person.id)}
                  disabled={sentTo.has(person.id)}
                >
                  {sentTo.has(person.id) ? "Sent" : "Add"}
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Public groups */}
      {publicGroups.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-bold flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
              <Globe className="w-5 h-5" style={{ color: "rgb(var(--a-800))" }} /> Public communities
            </h2>
            <Link href="/groups" className="text-sm hover:underline" style={{ color: "rgb(var(--a-800))" }}>See all</Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {publicGroups.slice(0, 4).map((g) => (
              <Link key={g.id} href={`/groups/${g.id}`} className="card p-4 flex items-center gap-3 hover:shadow-md transition-shadow">
                <div className="w-12 h-12 rounded-xl flex-shrink-0 flex items-center justify-center overflow-hidden"
                  style={{ background: "rgb(var(--a-800) / 0.1)" }}>
                  {g.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={g.image_url} alt={g.name} className="w-full h-full object-cover" />
                  ) : (
                    <Users className="w-6 h-6" style={{ color: "rgb(var(--a-800))" }} />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="font-semibold truncate" style={{ color: "var(--text-primary)" }}>{g.name}</p>
                  <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    {pluralize(g.member_count, "member")}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Public pages — organisations and public figures with a voice here */}
      {publicPages.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-bold flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
              <Newspaper className="w-5 h-5" style={{ color: "rgb(var(--a-800))" }} /> Pages
            </h2>
            <Link href="/pages" className="text-sm hover:underline" style={{ color: "rgb(var(--a-800))" }}>See all</Link>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {publicPages.slice(0, 6).map((p) => (
              <Link key={p.id} href={`/pages/${p.username}`} className="card p-3 flex flex-col items-center text-center gap-2 hover:shadow-md transition-shadow">
                <PageLogo src={p.avatar_url} name={p.name} size={56} />
                <p className="font-semibold text-sm truncate w-full" style={{ color: "var(--text-primary)" }}>
                  {p.name}
                </p>
                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                  {pluralize(p.follower_count, "follower")}
                </p>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Trending posts */}
      {trendingPosts.length > 0 && (
        <section>
          <h2 className="text-lg font-bold mb-3 flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
            <TrendingUp className="w-5 h-5" style={{ color: "rgb(var(--a-800))" }} /> Trending posts
          </h2>
          <div className="space-y-4">
            {trendingPosts.map((post) => (
              <PostCard key={post.id} post={post} currentUserId={currentUserId} />
            ))}
          </div>
        </section>
      )}

      {suggestedPeople.length === 0 && publicGroups.length === 0 && trendingPosts.length === 0 && (
        <div className="text-center py-16">
          <p className="text-lg font-semibold" style={{ color: "var(--text-primary)" }}>Nothing to discover yet</p>
          <p className="text-sm mt-1" style={{ color: "var(--text-secondary)" }}>
            As more people join CONNEXA, suggested content will appear here.
          </p>
        </div>
      )}

        </>
      )}

      {tab === "featured" && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
              <Star className="w-5 h-5" style={{ color: "rgb(var(--a-800))" }} /> Featured sites
            </h2>
            <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
              {pluralize(featuredSites.length, "site")} picked by the team
            </span>
          </div>

          {featuredSites.length === 0 ? (
            <div className="card p-8 text-center space-y-2">
              <Globe className="w-7 h-7 mx-auto" style={{ color: "var(--text-secondary)" }} />
              <p className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>Nothing is featured yet</p>
              <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                An admin publishes sites from Admin &rarr; Sites, and they appear here.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {featuredSites.map((s) => (
                <div key={s.id} className="card p-4 flex gap-3">
                  <div className="w-12 h-12 rounded-xl overflow-hidden flex items-center justify-center flex-none border"
                    style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}>
                    {s.logo_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={s.logo_url} alt="" className="w-full h-full object-contain" loading="lazy" />
                    ) : (
                      <Globe className="w-5 h-5" style={{ color: "var(--text-secondary)" }} />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-bold text-sm truncate" style={{ color: "var(--text-primary)" }}>{s.name}</p>
                      {s.site_category && (
                        <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full flex-none"
                          style={{ backgroundColor: "rgb(var(--a-800) / 0.12)", color: "rgb(var(--a-800))" }}>
                          {s.site_category}
                        </span>
                      )}
                    </div>
                    {s.description && (
                      <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>{s.description}</p>
                    )}
                    <p className="text-[11px] mt-1 truncate" style={{ color: "var(--text-secondary)" }}>{hostOf(s.url)}</p>
                    <a href={s.url} target="_blank" rel="noopener noreferrer"
                      className="btn-primary text-xs inline-flex items-center gap-1.5 mt-2.5">
                      Visit Website <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <div ref={room.ref} className={`room-shell${room.active ? " pseudo-full" : ""}`}>
        {tab === "study" && (
          <StudyRoom
            initial={studyResources}
            currentUserId={currentUserId}
            sites={studySites}
            books={studyBooks}
            isFullscreen={room.active}
            onToggleFullscreen={room.toggle}
            onLeave={leaveRoom}
          />
        )}
      </div>

      <Modal open={!!story} onClose={() => setStory(null)} title={story?.title} size="xl">
        <div className="p-5 space-y-4">
          {storyError && (
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>{storyError}</p>
          )}
          {!storyError && !storyData && (
            <p className="text-sm animate-pulse" style={{ color: "var(--text-secondary)" }}>Reading the story…</p>
          )}
          {storyData && (
            <>
              {storyData.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={storyData.image} alt="" className="w-full max-h-72 object-cover rounded-xl" loading="lazy" />
              )}
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-secondary)" }}>
                {story?.channel} · {story?.description}
              </p>
              {storyData.paragraphs.map((p, i) => (
                <p key={i} className="text-sm leading-relaxed" style={{ color: "var(--text-primary)" }}>{p}</p>
              ))}
              <p className="text-[11px] pt-2 border-t" style={{ borderColor: "var(--border)", color: "var(--text-secondary)" }}>
                Reported by BBC News, read here on CONNEXA.
              </p>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
