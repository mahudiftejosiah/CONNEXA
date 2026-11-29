"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  BadgeCheck,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Link2,
  Newspaper,
  Pencil,
  Plus,
  Send,
  ShieldAlert,
  Star,
  Trash2,
  UserCheck,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal, ConfirmDialog } from "@/components/ui/Modal";
import { PageLogo } from "@/components/pages/PageLogo";
import {
  createPage,
  createPagePost,
  deletePage,
  fetchPagePreview,
  setPageFlags,
  updatePage,
} from "@/lib/actions/pages";
import { createClient } from "@/lib/supabase/client";
import type { Page } from "@/lib/supabase/types";
import toast from "react-hot-toast";

const CATEGORIES = [
  "news",
  "media",
  "sports",
  "music",
  "politics",
  "business",
  "education",
  "technology",
  "community",
];

interface PageForm {
  id?: string;
  name: string;
  username: string;
  description: string;
  bio: string;
  category: string;
  website: string;
  location: string;
  avatar_url: string;
  cover_url: string;
}

const EMPTY_FORM: PageForm = {
  name: "",
  username: "",
  description: "",
  bio: "",
  category: "community",
  website: "",
  location: "",
  avatar_url: "",
  cover_url: "",
};

/**
 * The administrator's page desk.
 *
 * A page is a voice that is not a person. Creating one here is the only way
 * a page comes into existence, and only the administrator decides which
 * pages are verified, featured, suspended or removed.
 */
export function PagesPanel() {
  const [pages, setPages] = useState<Page[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [form, setForm] = useState<PageForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [acting, setActing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Page | null>(null);
  const [posting, setPosting] = useState<Page | null>(null);
  const [postText, setPostText] = useState("");
  const [postFiles, setPostFiles] = useState<File[]>([]);
  const [postingBusy, setPostingBusy] = useState(false);

  const load = useCallback(async () => {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("pages")
      .select("*")
      .order("is_featured", { ascending: false })
      .order("follower_count", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(200);

    if (error) {
      setMissing(true);
      setPages([]);
      return;
    }
    setMissing(false);
    setPages(data || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function flag(page: Page, key: keyof Page, value: boolean) {
    setActing(page.id + key);
    const result = await setPageFlags(page.id, { [key]: value } as any);
    setActing(null);
    if (result && "error" in result && result.error) {
      toast.error(result.error);
      return;
    }
    setPages((prev) => prev?.map((p) => (p.id === page.id ? { ...p, [key]: value } : p)) ?? null);
    toast.success("Page updated.");
  }

  async function readFromWebsite() {
    if (!form) return;
    setPreviewing(true);
    const result: any = await fetchPagePreview(form.website);
    setPreviewing(false);

    if (!result || result.error) {
      toast.error(result?.error || "That website could not be read.");
      return;
    }
    setForm((f) =>
      f
        ? {
            ...f,
            name: f.name || result.name || "",
            username:
              f.username ||
              (result.name || "")
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "_")
                .replace(/^_+|_+$/g, "")
                .slice(0, 30),
            description: f.description || result.description || "",
            avatar_url: f.avatar_url || result.avatar_url || "",
            website: f.website || result.website || "",
          }
        : f
    );
    toast.success("Read from the organisation's own website.");
  }

  async function save() {
    if (!form) return;
    setSaving(true);
    const data = new FormData();
    Object.entries(form).forEach(([k, v]) => data.set(k, v ?? ""));
    const result: any = form.id
      ? await updatePage(data)
      : await createPage(data);
    setSaving(false);

    if (result?.error) {
      toast.error(result.error);
      return;
    }
    toast.success(form.id ? "Page updated." : "Page created.");
    setForm(null);
    load();
  }

  async function remove() {
    if (!removing) return;
    setActing(removing.id + "delete");
    const result: any = await deletePage(removing.id);
    setActing(null);
    if (result?.error) {
      toast.error(result.error);
      return;
    }
    toast.success("Page removed.");
    setRemoving(null);
    load();
  }

  async function publish() {
    if (!posting) return;
    const data = new FormData();
    data.set("page_id", posting.id);
    data.set("content", postText);
    postFiles.forEach((f) => data.append("media", f));

    setPostingBusy(true);
    const result: any = await createPagePost(data);
    setPostingBusy(false);

    if (result?.error) {
      toast.error(result.error);
      return;
    }
    toast.success("Published to the page.");
    setPosting(null);
    setPostText("");
    setPostFiles([]);
  }

  if (missing) {
    return (
      <div className="card p-8 text-center space-y-2">
        <ShieldAlert className="w-9 h-9 mx-auto text-[var(--text-secondary)]" />
        <h3 className="font-bold text-[var(--text-primary)]">Pages are not switched on yet</h3>
        <p className="text-sm text-[var(--text-secondary)]">
          The pages system needs a one-time database update (migration 043). Until that is pasted,
          nothing here can be created, verified or removed.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="card p-5 space-y-2">
        <h3 className="font-semibold flex items-center gap-2">
          <Newspaper className="w-4 h-4" /> Public pages
        </h3>
        <p className="text-sm text-[var(--text-secondary)]">
          A page is an organisation&apos;s or a public figure&apos;s own voice on CONNEXA. Its
          posts go into the ordinary feed, so followers see them where they see everything else.
        </p>
        <p className="text-sm text-[var(--text-secondary)]">
          <b>Only use a page&apos;s own picture and words.</b> Type the organisation&apos;s official
          website and CONNEXA reads the name, the description and the logo that the organisation
          publishes there. A verified page that is not marked <b>official</b> says on its face that
          it is a community page and is not endorsed by the organisation it names.
        </p>
      </div>

      <div className="flex justify-end">
        <Button icon={<Plus className="w-4 h-4" />} onClick={() => setForm({ ...EMPTY_FORM })}>
          Create a page
        </Button>
      </div>

      <div className="card overflow-hidden">
        <div className="p-4 border-b border-[var(--border)]">
          <p className="text-sm font-semibold">Pages ({pages?.length ?? 0})</p>
        </div>

        {pages === null ? (
          <p className="text-sm text-[var(--text-secondary)] p-6 text-center">Loading…</p>
        ) : pages.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)] p-6 text-center">
            No pages yet. Create one above.
          </p>
        ) : (
          <div className="divide-y divide-[var(--border)]">
            {pages.map((p) => (
              <div key={p.id} className="p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <PageLogo src={p.avatar_url} name={p.name} size={48} />
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm text-[var(--text-primary)] flex items-center gap-1.5 flex-wrap">
                      {p.name}
                      {p.is_verified && (
                        <BadgeCheck
                          width={15}
                          height={15}
                          fill={p.is_official ? "#D6B875" : "#16a34a"}
                          stroke="#fff"
                          strokeWidth={1.4}
                        />
                      )}
                      {p.is_featured && (
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-brand-gold-400/20 text-brand-gold-500">
                          Featured
                        </span>
                      )}
                      {p.is_suspended && (
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-red-500/20 text-red-600">
                          Suspended
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)] truncate">
                      @{p.username} · {p.category} · {p.follower_count} followers · {p.post_count} posts
                    </p>
                    {p.website && (
                      <a
                        href={p.website}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="text-xs text-[rgb(var(--a-600))] hover:underline inline-flex items-center gap-1 truncate"
                      >
                        <Link2 className="w-3 h-3" />
                        {p.website.replace(/^https?:\/\//, "")}
                      </a>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <Link
                      href={`/pages/${p.username}`}
                      className="p-2 rounded-lg hover:bg-[var(--border)] text-[var(--text-secondary)]"
                      aria-label={`Open ${p.name}`}
                      title="Open the page"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </Link>
                    <button
                      onClick={() =>
                        setForm({
                          id: p.id,
                          name: p.name,
                          username: p.username,
                          description: p.description || "",
                          bio: p.bio || "",
                          category: p.category,
                          website: p.website || "",
                          location: p.location || "",
                          avatar_url: p.avatar_url || "",
                          cover_url: p.cover_url || "",
                        })
                      }
                      className="p-2 rounded-lg hover:bg-[var(--border)] text-[var(--text-secondary)]"
                      aria-label={`Edit ${p.name}`}
                      title="Edit"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setRemoving(p)}
                      className="p-2 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 text-red-500"
                      aria-label={`Remove ${p.name}`}
                      title="Remove"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant={p.is_verified ? "secondary" : "outline"}
                    loading={acting === p.id + "is_verified"}
                    onClick={() => flag(p, "is_verified", !p.is_verified)}
                    icon={<BadgeCheck className="w-3.5 h-3.5" />}
                  >
                    {p.is_verified ? "Verified" : "Verify"}
                  </Button>

                  <Button
                    size="sm"
                    variant={p.is_official ? "secondary" : "outline"}
                    loading={acting === p.id + "is_official"}
                    onClick={() => flag(p, "is_official", !p.is_official)}
                    icon={<UserCheck className="w-3.5 h-3.5" />}
                  >
                    {p.is_official ? "Official partner" : "Mark official"}
                  </Button>

                  <Button
                    size="sm"
                    variant={p.is_featured ? "secondary" : "outline"}
                    loading={acting === p.id + "is_featured"}
                    onClick={() => flag(p, "is_featured", !p.is_featured)}
                    icon={<Star className="w-3.5 h-3.5" />}
                  >
                    {p.is_featured ? "Featured" : "Feature"}
                  </Button>

                  <Button
                    size="sm"
                    variant={p.is_suspended ? "danger" : "outline"}
                    loading={acting === p.id + "is_suspended"}
                    onClick={() => flag(p, "is_suspended", !p.is_suspended)}
                    icon={<ShieldAlert className="w-3.5 h-3.5" />}
                  >
                    {p.is_suspended ? "Suspended" : "Suspend"}
                  </Button>

                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setPosting(p);
                      setPostText("");
                      setPostFiles([]);
                    }}
                    icon={<Send className="w-3.5 h-3.5" />}
                  >
                    Post as page
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create / edit */}
      <Modal
        open={!!form}
        onClose={() => setForm(null)}
        title={form?.id ? "Edit page" : "Create a page"}
        size="xl"
      >
        {form && (
          <div className="space-y-4">
            <div className="card p-4 space-y-2 bg-[var(--bg-soft)]">
              <p className="text-sm font-semibold flex items-center gap-2">
                <Globe className="w-4 h-4" /> Start from the official website
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Type the organisation&apos;s own address below and press the button. CONNEXA reads
                the name, description and logo that the organisation publishes there — never an
                invented one.
              </p>
              <div className="flex gap-2">
                <input
                  value={form.website}
                  onChange={(e) => setForm({ ...form, website: e.target.value })}
                  placeholder="https://www.example.org"
                  className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm outline-none focus:border-[rgb(var(--a-500))]"
                />
                <Button onClick={readFromWebsite} loading={previewing} type="button">
                  Read it
                </Button>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">Page name</span>
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="BBC News"
                  className="w-full mt-1 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm outline-none focus:border-[rgb(var(--a-500))]"
                />
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">Username</span>
                <input
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                  placeholder="bbc_news"
                  className="w-full mt-1 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm outline-none focus:border-[rgb(var(--a-500))]"
                />
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">Category</span>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="w-full mt-1 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm outline-none focus:border-[rgb(var(--a-500))]"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">Website</span>
                <input
                  value={form.website}
                  onChange={(e) => setForm({ ...form, website: e.target.value })}
                  placeholder="https://www.example.org"
                  className="w-full mt-1 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm outline-none focus:border-[rgb(var(--a-500))]"
                />
              </label>

              <label className="block sm:col-span-2">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  Description
                </span>
                <textarea
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  rows={2}
                  placeholder="One or two lines about this page."
                  className="w-full mt-1 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm outline-none focus:border-[rgb(var(--a-500))]"
                />
              </label>

              <label className="block sm:col-span-2">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">About</span>
                <textarea
                  value={form.bio}
                  onChange={(e) => setForm({ ...form, bio: e.target.value })}
                  rows={3}
                  placeholder="The longer story of the page."
                  className="w-full mt-1 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm outline-none focus:border-[rgb(var(--a-500))]"
                />
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  Logo address
                </span>
                <input
                  value={form.avatar_url}
                  onChange={(e) => setForm({ ...form, avatar_url: e.target.value })}
                  placeholder="https://…"
                  className="w-full mt-1 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm outline-none focus:border-[rgb(var(--a-500))]"
                />
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  Cover address
                </span>
                <input
                  value={form.cover_url}
                  onChange={(e) => setForm({ ...form, cover_url: e.target.value })}
                  placeholder="https://…"
                  className="w-full mt-1 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm outline-none focus:border-[rgb(var(--a-500))]"
                />
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">Location</span>
                <input
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  placeholder="London, United Kingdom"
                  className="w-full mt-1 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm outline-none focus:border-[rgb(var(--a-500))]"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setForm(null)} type="button">
                Cancel
              </Button>
              <Button onClick={save} loading={saving} type="button">
                {form.id ? "Save changes" : "Create page"}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Post as the page */}
      <Modal
        open={!!posting}
        onClose={() => setPosting(null)}
        title={posting ? `Post as ${posting.name}` : "Post"}
        size="lg"
      >
        <div className="space-y-3">
          <textarea
            value={postText}
            onChange={(e) => setPostText(e.target.value)}
            rows={4}
            placeholder="What does the page have to say?"
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm outline-none focus:border-[rgb(var(--a-500))]"
          />
          <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)] cursor-pointer">
            <ImageIcon className="w-4 h-4" />
            <input
              type="file"
              accept="image/*,video/*"
              multiple
              onChange={(e) => setPostFiles(Array.from(e.target.files || []))}
              className="text-sm"
            />
          </label>
          {postFiles.length > 0 && (
            <p className="text-xs text-[var(--text-secondary)]">
              {postFiles.length} file{postFiles.length === 1 ? "" : "s"} ready.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setPosting(null)} type="button">
              Cancel
            </Button>
            <Button onClick={publish} loading={postingBusy} type="button">
              Publish
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        onConfirm={remove}
        title="Remove this page?"
        message={
          removing
            ? `“${removing.name}” and the posts it published will be removed. Nothing belonging to a person is touched.`
            : ""
        }
        confirmLabel="Remove page"
        danger
      />
    </div>
  );
}
