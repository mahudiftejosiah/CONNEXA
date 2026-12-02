"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  FolderPlus, Lock, Globe, Users, Heart, MessageCircle, Share2,
  Trash2, Pencil, X, Check, Plus, Image as ImageIcon,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { MediaViewer, type ViewerMedia } from "@/components/ui/MediaViewer";
import { createClient } from "@/lib/supabase/client";
import { prepareMediaFile } from "@/lib/media-upload";
import {
  createCollection,
  updateCollection,
  deleteCollection,
  addCollectionItem,
  removeCollectionItem,
  toggleCollectionFollow,
  toggleCollectionItemLike,
  addCollectionComment,
  signCollectionMedia,
} from "@/lib/actions/collections";
import type { PostWithAuthor } from "@/lib/supabase/types";
import toast from "react-hot-toast";

type CollectionRow = {
  id: string;
  owner_id: string;
  name: string;
  description: string | null;
  cover_url: string | null;
  privacy: "public" | "friends" | "private";
  created_at: string;
};

type ItemRow = {
  id: string;
  collection_id: string;
  media_url: string | null;
  media_kind: "image" | "video" | null;
  post_id: string | null;
  caption: string | null;
  position: number;
};

type CommentRow = {
  id: string;
  item_id: string;
  author_id: string;
  content: string;
  created_at: string;
  author?: { id: string; username: string; display_name: string; avatar_url: string | null; gender?: string | null };
};

const PRIVACY_OPTIONS = [
  { value: "public", label: "Public", icon: Globe },
  { value: "friends", label: "Friends", icon: Users },
  { value: "private", label: "Only me", icon: Lock },
] as const;

interface CollectionsPanelProps {
  profileId: string;
  /** The person's handle, so a shared link points at the profile that owns it. */
  username: string;
  isOwn: boolean;
  currentUserId: string | null;
  /** The collection a shared link points at. */
  initialCollectionId?: string | null;
  /** The person's own posts, so a post can be added to a collection. */
  myPosts?: PostWithAuthor[];
}

export function CollectionsPanel({
  profileId,
  username,
  isOwn,
  currentUserId,
  initialCollectionId = null,
  myPosts = [],
}: CollectionsPanelProps) {
  const supabase = createClient();

  const [collections, setCollections] = useState<CollectionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [items, setItems] = useState<ItemRow[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [likes, setLikes] = useState<Record<string, number>>({});
  const [myLikes, setMyLikes] = useState<Set<string>>(new Set());
  const [comments, setComments] = useState<Record<string, CommentRow[]>>({});
  const [followers, setFollowers] = useState(0);
  const [following, setFollowing] = useState(false);
  const [viewer, setViewer] = useState<ViewerMedia | null>(null);

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<CollectionRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState<Record<string, string>>({});
  const [commentOpen, setCommentOpen] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement>(null);
  const uploadTarget = useRef<string | null>(null);

  const loadCollections = useCallback(async () => {
    const { data, error } = await supabase
      .from("collections")
      .select("*")
      .eq("owner_id", profileId)
      .order("created_at", { ascending: false });

    if (error) {
      setLoading(false);
      return;
    }
    setCollections((data || []) as CollectionRow[]);
    setLoading(false);
  }, [supabase, profileId]);

  useEffect(() => {
    setLoading(true);
    void loadCollections();
  }, [loadCollections]);

  // A shared link opens the collection it points at, once the list has loaded.
  const openedShared = useRef(false);
  useEffect(() => {
    if (!initialCollectionId || openedShared.current || loading) return;
    openedShared.current = true;
    if (collections.some((c) => c.id === initialCollectionId)) {
      setOpenId(initialCollectionId);
    }
  }, [initialCollectionId, loading, collections]);

  const loadCollection = useCallback(
    async (id: string) => {
      const { data: itemRows } = await supabase
        .from("collection_items")
        .select("*")
        .eq("collection_id", id)
        .order("position", { ascending: true });

      const rows = (itemRows || []) as ItemRow[];
      setItems(rows);

      const ids = rows.map((r) => r.id);
      const paths = rows.map((r) => r.media_url).filter((p): p is string => !!p);

      // The links for the files are only given to a reader who may see them.
      if (paths.length > 0) {
        const signed = await signCollectionMedia(paths);
        if (!signed.error && signed.urls) setUrls(signed.urls);
      }

      if (ids.length > 0) {
        const [{ data: likeRows }, { data: commentRows }, { data: followRows }] =
          await Promise.all([
            supabase
              .from("collection_item_likes")
              .select("item_id, user_id")
              .in("item_id", ids),
            supabase
              .from("collection_comments")
              .select("*, author:profiles(id, username, display_name, avatar_url, gender)")
              .in("item_id", ids),
            supabase
              .from("collection_followers")
              .select("collection_id, user_id")
              .eq("collection_id", id),
          ]);

        const counts: Record<string, number> = {};
        const mine = new Set<string>();
        (likeRows || []).forEach((l: any) => {
          counts[l.item_id] = (counts[l.item_id] ?? 0) + 1;
          if (l.user_id === currentUserId) mine.add(l.item_id);
        });
        setLikes(counts);
        setMyLikes(mine);

        const grouped: Record<string, CommentRow[]> = {};
        (commentRows || []).forEach((c: any) => {
          grouped[c.item_id] = [...(grouped[c.item_id] || []), c as CommentRow];
        });
        setComments(grouped);

        const followList = followRows || [];
        setFollowers(followList.length);
        setFollowing(followList.some((f: any) => f.user_id === currentUserId));
      }
    },
    [supabase, currentUserId]
  );

  useEffect(() => {
    if (openId) void loadCollection(openId);
    else {
      setItems([]);
      setUrls({});
      setLikes({});
      setComments({});
    }
  }, [openId, loadCollection]);

  async function handleCreate(formData: FormData) {
    setBusy(true);
    const res = await createCollection(formData);
    setBusy(false);
    if (res.error) { toast.error(res.error); return; }
    setCreating(false);
    toast.success("Collection created.");
    await loadCollections();
  }

  async function handleUpdate(formData: FormData) {
    setBusy(true);
    const res = await updateCollection(formData);
    setBusy(false);
    if (res.error) { toast.error(res.error); return; }
    setEditing(null);
    toast.success("Collection saved.");
    await loadCollections();
    if (openId) void loadCollection(openId);
  }

  async function handleDelete(id: string) {
    setBusy(true);
    const res = await deleteCollection(id);
    setBusy(false);
    if (res.error) { toast.error(res.error); return; }
    if (openId === id) setOpenId(null);
    toast.success("Collection removed.");
    await loadCollections();
  }

  async function handleUpload(file: File) {
    const collectionId = uploadTarget.current;
    if (!collectionId) return;

    setBusy(true);
    const prepared = await prepareMediaFile(file);
    const isVideo = prepared.file.type.startsWith("video/");
    // The name always matches what is inside the file.
    const EXT: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "image/gif": "gif",
      "video/mp4": "mp4",
      "video/webm": "webm",
    };
    const ext = EXT[prepared.file.type] || (isVideo ? "mp4" : "jpg");
    const path = `${currentUserId}/collections/${collectionId}_${Date.now()}.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from("collection-media")
      .upload(path, prepared.file, {
        contentType: prepared.file.type || "image/jpeg",
        upsert: false,
      });

    if (uploadError) {
      setBusy(false);
      toast.error(
        /bucket/i.test(uploadError.message)
          ? "Uploads need migration 045 (the collection-media bucket)."
          : "That file could not be uploaded. " + uploadError.message
      );
      return;
    }

    const res = await addCollectionItem(collectionId, {
      media_url: path,
      media_kind: isVideo ? "video" : "image",
    });

    setBusy(false);
    if (res.error) { toast.error(res.error); return; }
    toast.success("Added to the collection.");
    void loadCollection(collectionId);
  }

  async function handleAddPost(collectionId: string, postId: string) {
    const res = await addCollectionItem(collectionId, { post_id: postId });
    if (res.error) { toast.error(res.error); return; }
    toast.success("Post added.");
    void loadCollection(collectionId);
  }

  async function handleRemoveItem(itemId: string) {
    const res = await removeCollectionItem(itemId);
    if (res.error) { toast.error(res.error); return; }
    if (openId) void loadCollection(openId);
  }

  async function handleLike(itemId: string) {
    const res = await toggleCollectionItemLike(itemId);
    if (res.error) { toast.error(res.error); return; }
    if (openId) void loadCollection(openId);
  }

  async function handleComment(itemId: string) {
    const text = (commentDraft[itemId] || "").trim();
    if (!text) return;
    const res = await addCollectionComment(itemId, text);
    if (res.error) { toast.error(res.error); return; }
    setCommentDraft((d) => ({ ...d, [itemId]: "" }));
    if (openId) void loadCollection(openId);
  }

  async function handleFollow() {
    if (!openId) return;
    const res = await toggleCollectionFollow(openId);
    if (res.error) { toast.error(res.error); return; }
    if (openId) void loadCollection(openId);
  }

  function handleShare() {
    if (!openId) return;
    // The handle, not the id: the profile route is /profile/<handle>.
    const url = `${window.location.origin}/profile/${username}?collection=${openId}`;
    if (navigator.share) {
      void navigator.share({ title: "A collection", url }).catch(() => {});
      return;
    }
    void navigator.clipboard
      ?.writeText(url)
      .then(() => toast.success("The link was copied."))
      .catch(() => toast.error("The link could not be copied."));
  }

  const open = collections.find((c) => c.id === openId) || null;

  if (loading) {
    return (
      <div className="card p-6">
        <p className="text-sm text-[var(--text-secondary)]">Loading collections…</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {isOwn && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-[var(--text-secondary)]">
            An account can hold 10 collections.
          </p>
          <Button
            size="sm"
            icon={<FolderPlus className="w-4 h-4" />}
            onClick={() => setCreating(true)}
            disabled={collections.length >= 10}
          >
            New collection
          </Button>
        </div>
      )}

      {collections.length === 0 ? (
        <EmptyState
          icon={<FolderPlus className="w-8 h-8" />}
          title="No collections yet"
          description={
            isOwn
              ? "Group your pictures and posts into albums."
              : "This person has not made any collections."
          }
        />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {collections.map((c) => {
            const Icon =
              c.privacy === "public" ? Globe : c.privacy === "friends" ? Users : Lock;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setOpenId(c.id)}
                className="card p-4 text-left hover:shadow-md transition-shadow"
              >
                <div
                  className="h-24 rounded-xl mb-3 flex items-center justify-center overflow-hidden"
                  style={{ backgroundColor: "var(--bg)" }}
                >
                  {c.cover_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.cover_url} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <FolderPlus className="w-7 h-7 text-[var(--text-secondary)]" />
                  )}
                </div>
                <p className="font-semibold text-sm truncate">{c.name}</p>
                <p className="text-xs text-[var(--text-secondary)] flex items-center gap-1 mt-0.5">
                  <Icon className="w-3 h-3" />
                  {c.privacy === "public"
                    ? "Public"
                    : c.privacy === "friends"
                      ? "Friends"
                      : "Only me"}
                </p>
              </button>
            );
          })}
        </div>
      )}

      {/* The collection itself */}
      {open && (
        <div className="card p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex-1 min-w-0">
              <h2 className="font-bold text-lg text-[var(--text-primary)] truncate">
                {open.name}
              </h2>
              {open.description && (
                <p className="text-sm text-[var(--text-secondary)] mt-0.5">
                  {open.description}
                </p>
              )}
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                {items.length} item{items.length === 1 ? "" : "s"} ·{" "}
                {followers} follower{followers === 1 ? "" : "s"}
              </p>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              {!isOwn && (
                <>
                  <Button
                    size="sm"
                    variant={following ? "secondary" : "primary"}
                    onClick={() => void handleFollow()}
                  >
                    {following ? "Following" : "Follow"}
                  </Button>
                  <Button size="sm" variant="ghost" icon={<Share2 className="w-4 h-4" />} onClick={handleShare}>
                    Share
                  </Button>
                </>
              )}
              {isOwn && (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Pencil className="w-4 h-4" />}
                    onClick={() => setEditing(open)}
                  >
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    icon={<Trash2 className="w-4 h-4" />}
                    loading={busy}
                    onClick={() => void handleDelete(open.id)}
                  >
                    Delete
                  </Button>
                </>
              )}
              <button
                type="button"
                onClick={() => setOpenId(null)}
                className="p-2 rounded-xl hover:bg-[var(--border)]"
                aria-label="Close the collection"
              >
                <X className="w-4 h-4 text-[var(--text-secondary)]" />
              </button>
            </div>
          </div>

          {isOwn && (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                icon={<Plus className="w-4 h-4" />}
                onClick={() => {
                  uploadTarget.current = open.id;
                  fileRef.current?.click();
                }}
              >
                Add a picture or video
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<ImageIcon className="w-4 h-4" />}
                onClick={() => setAddingTo(addingTo === open.id ? null : open.id)}
              >
                Add one of your posts
              </Button>
            </div>
          )}

          {addingTo === open.id && myPosts.length > 0 && (
            <div className="rounded-xl p-3 space-y-2" style={{ backgroundColor: "var(--bg)" }}>
              <p className="text-xs font-semibold text-[var(--text-secondary)]">
                Choose a post
              </p>
              <div className="max-h-48 overflow-y-auto space-y-1">
                {myPosts.slice(0, 20).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void handleAddPost(open.id, p.id)}
                    className="w-full text-left text-sm px-2 py-1.5 rounded-lg hover:bg-[var(--border)] truncate"
                  >
                    {p.content || "A post with no words"}
                  </button>
                ))}
              </div>
            </div>
          )}

          {items.length === 0 ? (
            <p className="text-sm text-[var(--text-secondary)]">
              Nothing in this collection yet.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {items.map((item) => {
                const src = item.media_url ? urls[item.media_url] : undefined;
                return (
                  <div key={item.id} className="rounded-xl overflow-hidden" style={{ backgroundColor: "var(--bg)" }}>
                    {item.media_url ? (
                      src ? (
                        <button
                          type="button"
                          onClick={() =>
                            setViewer({
                              url: src,
                              kind: item.media_kind === "video" ? "video" : "image",
                              name: item.caption,
                            })
                          }
                          className="block w-full aspect-square"
                          aria-label="Open this item"
                        >
                          {item.media_kind === "video" ? (
                            <video src={src} className="w-full h-full object-cover" preload="metadata" />
                          ) : (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={src} alt={item.caption || ""} className="w-full h-full object-cover" loading="lazy" />
                          )}
                        </button>
                      ) : (
                        <div className="aspect-square flex items-center justify-center text-xs text-[var(--text-secondary)]">
                          {item.media_kind === "video" ? "Video" : "Picture"}
                        </div>
                      )
                    ) : item.post_id ? (
                      <div className="p-3 aspect-square flex items-center justify-center text-center text-xs text-[var(--text-secondary)]">
                        A post of yours
                      </div>
                    ) : null}

                    {item.caption && (
                      <p className="text-xs px-2 py-1.5 truncate">{item.caption}</p>
                    )}

                    {/* The interactions. The database refuses every one of them
                        when the collection is not readable. */}
                    <div className="flex items-center gap-3 px-2 pb-2 text-xs">
                      <button
                        type="button"
                        onClick={() => void handleLike(item.id)}
                        className={`flex items-center gap-1 hover:underline ${
                          myLikes.has(item.id) ? "text-red-500" : "text-[var(--text-secondary)]"
                        }`}
                      >
                        <Heart className="w-3.5 h-3.5" />
                        {likes[item.id] ?? 0}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setCommentOpen(commentOpen === item.id ? null : item.id)
                        }
                        className="flex items-center gap-1 text-[var(--text-secondary)] hover:underline"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        {(comments[item.id] || []).length}
                      </button>
                      {isOwn && (
                        <button
                          type="button"
                          onClick={() => void handleRemoveItem(item.id)}
                          className="ml-auto text-[var(--text-secondary)] hover:text-red-500"
                          aria-label="Take this out of the collection"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {commentOpen === item.id && (
                      <div className="px-2 pb-2 space-y-2">
                        {(comments[item.id] || []).map((c) => (
                          <div key={c.id} className="flex gap-1.5 items-start">
                            <Avatar
                              src={c.author?.avatar_url}
                              name={c.author?.display_name || "Someone"}
                              gender={c.author?.gender ?? null}
                              size={20}
                              userId={c.author_id}
                              username={c.author?.username ?? null}
                            />
                            <p className="text-xs text-[var(--text-primary)] min-w-0">
                              <span className="font-semibold">
                                {c.author?.display_name || "Someone"}
                              </span>{" "}
                              {c.content}
                            </p>
                          </div>
                        ))}
                        <div className="flex gap-1.5">
                          <input
                            className="input text-xs py-1"
                            placeholder="Write a comment…"
                            value={commentDraft[item.id] || ""}
                            onChange={(e) =>
                              setCommentDraft((d) => ({ ...d, [item.id]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") void handleComment(item.id);
                            }}
                          />
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<Check className="w-3.5 h-3.5" />}
                            onClick={() => void handleComment(item.id)}
                            aria-label="Post the comment"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* New collection */}
      {creating && (
        <CollectionForm
          title="New collection"
          onClose={() => setCreating(false)}
          onSubmit={handleCreate}
          busy={busy}
        />
      )}

      {/* Edit collection */}
      {editing && (
        <CollectionForm
          title="Edit collection"
          collection={editing}
          onClose={() => setEditing(null)}
          onSubmit={handleUpdate}
          busy={busy}
        />
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/mp4,video/webm"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void handleUpload(f);
        }}
      />

      <MediaViewer media={viewer} onClose={() => setViewer(null)} />
    </div>
  );
}

/**
 * The form for a new collection and for changing one.
 */
function CollectionForm({
  title,
  collection,
  onClose,
  onSubmit,
  busy,
}: {
  title: string;
  collection?: CollectionRow;
  onClose: () => void;
  onSubmit: (formData: FormData) => Promise<void>;
  busy: boolean;
}) {
  const [privacy, setPrivacy] = useState<string>(collection?.privacy || "public");

  return (
    <div className="fixed inset-0 z-[90] bg-black/60 flex items-center justify-center p-4">
      <form
        className="card p-6 w-full max-w-md space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          fd.set("privacy", privacy);
          if (collection) fd.set("id", collection.id);
          await onSubmit(fd);
        }}
      >
        <h2 className="font-bold text-lg text-[var(--text-primary)]">{title}</h2>

        <div>
          <label className="label" htmlFor="col-name">Name</label>
          <input
            id="col-name"
            name="name"
            className="input"
            defaultValue={collection?.name || ""}
            maxLength={80}
            required
          />
        </div>

        <div>
          <label className="label" htmlFor="col-desc">Description</label>
          <textarea
            id="col-desc"
            name="description"
            className="input min-h-[70px]"
            defaultValue={collection?.description || ""}
            maxLength={500}
          />
        </div>

        <div>
          <p className="label">Who can see it</p>
          <div className="flex gap-2">
            {PRIVACY_OPTIONS.map((o) => (
              <button
                key={o.value}
                type="button"
                onClick={() => setPrivacy(o.value)}
                className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors ${
                  privacy === o.value
                    ? "bg-[rgb(var(--a-800))] text-white"
                    : "bg-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <o.icon className="w-4 h-4" />
                {o.label}
              </button>
            ))}
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-2">
            A private collection stays private even when somebody shares its link.
          </p>
        </div>

        <div className="flex gap-3">
          <Button type="submit" loading={busy}>
            Save
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}
