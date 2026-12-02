"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Plus, Users, Lock, Globe, EyeOff, X, Search, ImagePlus,
  ShieldCheck, Check, Ban, Clock, UserPlus, Star,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/Input";
import { EmptyState } from "@/components/ui/EmptyState";
import { createClient } from "@/lib/supabase/client";
import { prepareMediaFile } from "@/lib/media-upload";
import { pluralize } from "@/lib/utils";
import { GROUP_CATEGORIES, GROUP_VISIBILITY_OPTIONS } from "@/lib/groups";
import {
  createGroup,
  joinGroup,
  respondToGroupInvite,
  respondToGroupRequest,
  leaveGroup,
} from "@/lib/actions/groups";
import toast from "react-hot-toast";

type ProfileLite = {
  id: string;
  display_name: string;
  username: string;
  avatar_url: string | null;
  gender?: string | null;
};

type GroupLite = {
  id: string;
  name: string;
  description?: string | null;
  image_url?: string | null;
  cover_url?: string | null;
  category?: string | null;
  visibility: "public" | "private" | "hidden";
  member_count?: number;
  owner_id?: string;
};

type MembershipWithGroup = {
  group_id: string;
  role: string;
  status?: string;
  custom_role_id?: string | null;
  group: GroupLite & { owner?: ProfileLite | null };
};

type PendingRequest = {
  group_id: string;
  status?: string;
  group: { id: string; name: string; visibility: string };
};

type JoinRequest = {
  id: string;
  group_id: string;
  user_id: string;
  status?: string;
  profile?: ProfileLite | null;
};

type Invite = {
  id: string;
  group_id: string;
  inviter_id: string;
  status: string;
  group: {
    id: string;
    name: string;
    visibility: string;
    image_url: string | null;
    cover_url: string | null;
  };
};

type DiscoverGroup = {
  id: string;
  name: string;
  description: string | null;
  image_url: string | null;
  cover_url: string | null;
  category: string | null;
  visibility: string;
  member_count: number;
  owner_name?: string | null;
  owner_username?: string | null;
  is_member?: boolean;
};

interface GroupsClientProps {
  myMemberships: MembershipWithGroup[];
  myRequests: PendingRequest[];
  joinRequests: JoinRequest[];
  invitations: Invite[];
  discover: DiscoverGroup[];
  recommended: DiscoverGroup[];
  currentUserId: string;
}

export function GroupsClient({
  myMemberships,
  myRequests,
  joinRequests,
  invitations,
  discover: initialDiscover,
  recommended,
  currentUserId,
}: GroupsClientProps) {
  const router = useRouter();
  const supabase = createClient();

  const [tab, setTab] = useState<"my" | "discover" | "requests">("my");
  const [discover, setDiscover] = useState<DiscoverGroup[]>(initialDiscover);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>("");
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [requests, setRequests] = useState(joinRequests);
  const [invites, setInvites] = useState(invitations);

  const pendingRequests = useMemo(
    () => requests.length + invites.length + myRequests.length,
    [requests.length, invites.length, myRequests.length]
  );

  // Search and the category filter are done by the database, so a group that
  // is not on the first page is still found. Before migration 046 the
  // function does not exist and the list that was already loaded is used.
  useEffect(() => {
    const term = search.trim();
    if (!term && !category) {
      setDiscover(initialDiscover);
      return;
    }

    const timer = setTimeout(async () => {
      const { data, error } = await supabase.rpc("discover_groups", {
        p_search: term || null,
        p_category: category || null,
        p_limit: 30,
      });

      if (error || !data) {
        setDiscover(
          initialDiscover.filter((g) => {
            const matchesTerm =
              !term ||
              g.name.toLowerCase().includes(term.toLowerCase()) ||
              (g.description || "").toLowerCase().includes(term.toLowerCase());
            const matchesCategory = !category || g.category === category;
            return matchesTerm && matchesCategory;
          })
        );
        return;
      }
      setDiscover(data as DiscoverGroup[]);
    }, 300);

    return () => clearTimeout(timer);
  }, [search, category, initialDiscover, supabase]);

  async function handleJoin(group: DiscoverGroup) {
    setBusyId(group.id);
    const res = await joinGroup(group.id);
    setBusyId(null);
    if (res.error) { toast.error(res.error); return; }
    if (res.message) { toast.success(res.message); return; }
    toast.success(`Joined ${group.name}.`);
    router.refresh();
  }

  async function handleAnswerInvite(invite: Invite, accept: boolean) {
    setBusyId(invite.id);
    const res = await respondToGroupInvite(invite.id, accept);
    setBusyId(null);
    if (res.error) { toast.error(res.error); return; }
    setInvites((list) => list.filter((i) => i.id !== invite.id));
    toast.success(accept ? "You are in the group." : "The invitation was turned down.");
    router.refresh();
  }

  async function handleAnswerRequest(request: JoinRequest, accept: boolean) {
    setBusyId(request.id);
    const res = await respondToGroupRequest(request.group_id, request.user_id, accept);
    setBusyId(null);
    if (res.error) { toast.error(res.error); return; }
    setRequests((list) => list.filter((r) => r.id !== request.id));
    toast.success(accept ? "They are in the group." : "The request was turned down.");
    router.refresh();
  }

  async function handleLeave(groupId: string) {
    setBusyId(groupId);
    const res = await leaveGroup(groupId);
    setBusyId(null);
    if (res.error) { toast.error(res.error); return; }
    toast.success("You left the group.");
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-[var(--text-primary)]">Groups</h1>
        <Button size="sm" icon={<Plus className="w-4 h-4" />} onClick={() => setCreating(true)}>
          Create
        </Button>
      </div>

      {/* Tabs */}
      <div className="card flex overflow-hidden">
        {([
          ["my", "My Groups", myMemberships.length],
          ["discover", "Discover", discover.length],
          ["requests", "Requests", pendingRequests],
        ] as const).map(([key, label, count]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`flex-1 py-3 text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              tab === key
                ? "text-brand-green-800 dark:text-brand-gold-400 border-b-2 border-brand-green-800 dark:border-brand-gold-400"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            {label}
            {count > 0 && (
              <span className="text-xs bg-[var(--border)] px-1.5 py-0.5 rounded-full">{count}</span>
            )}
          </button>
        ))}
      </div>

      {/* My groups */}
      {tab === "my" && (
        myMemberships.length === 0 ? (
          <EmptyState
            icon={<Users className="w-8 h-8" />}
            title="No groups yet"
            description="Create a group or find one in Discover."
            action={<Button onClick={() => setTab("discover")}>Discover groups</Button>}
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {myMemberships.map((m) => (
              <GroupCard
                key={m.group_id}
                group={m.group}
                role={m.role}
                onLeave={() => void handleLeave(m.group_id)}
                leaving={busyId === m.group_id}
              />
            ))}
          </div>
        )
      )}

      {/* Discover */}
      {tab === "discover" && (
        <div className="space-y-4">
          <div className="card p-4 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search groups…"
                className="input pl-9"
                aria-label="Search groups"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                onClick={() => setCategory("")}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                  category === ""
                    ? "bg-[rgb(var(--a-800))] text-white"
                    : "bg-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                All
              </button>
              {GROUP_CATEGORIES.map((c) => (
                <button
                  key={c.value}
                  onClick={() => setCategory(category === c.value ? "" : c.value)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    category === c.value
                      ? "bg-[rgb(var(--a-800))] text-white"
                      : "bg-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          {recommended.length > 0 && !search && !category && (
            <div>
              <h2 className="font-bold text-[var(--text-primary)] mb-2 flex items-center gap-1.5">
                <Star className="w-4 h-4 text-brand-gold-400" />
                Suggested for you
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {recommended.map((g) => (
                  <DiscoverCard
                    key={`rec-${g.id}`}
                    group={g}
                    busy={busyId === g.id}
                    onJoin={() => void handleJoin(g)}
                  />
                ))}
              </div>
            </div>
          )}

          {discover.length === 0 ? (
            <EmptyState
              icon={<Globe className="w-8 h-8" />}
              title="No groups found"
              description="Try another search, or be the first to create one."
              action={<Button onClick={() => setCreating(true)}>Create a group</Button>}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {discover.map((g) => (
                <DiscoverCard
                  key={g.id}
                  group={g}
                  busy={busyId === g.id}
                  onJoin={() => void handleJoin(g)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Requests */}
      {tab === "requests" && (
        <div className="space-y-4">
          {invites.length > 0 && (
            <div className="card p-4 space-y-3">
              <h2 className="font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                <UserPlus className="w-4 h-4" />
                Invitations
              </h2>
              {invites.map((invite) => (
                <div key={invite.id} className="flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm truncate">{invite.group.name}</p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      You were invited to this group.
                    </p>
                  </div>
                  <Button
                    size="sm"
                    loading={busyId === invite.id}
                    onClick={() => void handleAnswerInvite(invite, true)}
                  >
                    Accept
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void handleAnswerInvite(invite, false)}
                  >
                    Decline
                  </Button>
                </div>
              ))}
            </div>
          )}

          {requests.length > 0 && (
            <div className="card p-4 space-y-3">
              <h2 className="font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                People waiting to come in
              </h2>
              {requests.map((request) => (
                <div key={request.id} className="flex items-center gap-3">
                  <Avatar
                    src={request.profile?.avatar_url}
                    name={request.profile?.display_name || "Someone"}
                    gender={request.profile?.gender ?? null}
                    size={36}
                    userId={request.user_id}
                    username={request.profile?.username ?? null}
                  />
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm truncate">
                      {request.profile?.display_name || "Someone"}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Asked to join this group.
                    </p>
                  </div>
                  <Button
                    size="sm"
                    loading={busyId === request.id}
                    onClick={() => void handleAnswerRequest(request, true)}
                  >
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Ban className="w-4 h-4" />}
                    onClick={() => void handleAnswerRequest(request, false)}
                  >
                    Turn down
                  </Button>
                </div>
              ))}
            </div>
          )}

          {myRequests.length > 0 && (
            <div className="card p-4 space-y-3">
              <h2 className="font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                <Clock className="w-4 h-4" />
                Your requests
              </h2>
              {myRequests.map((request) => (
                <div key={request.group_id} className="flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm truncate">{request.group.name}</p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Waiting for an administrator to say yes.
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={busyId === request.group_id}
                    onClick={() => void handleLeave(request.group_id)}
                  >
                    Withdraw
                  </Button>
                </div>
              ))}
            </div>
          )}

          {pendingRequests === 0 && (
            <EmptyState
              icon={<Check className="w-8 h-8" />}
              title="Nothing waiting"
              description="No invitations and no requests right now."
            />
          )}
        </div>
      )}

      {creating && (
        <CreateGroupModal
          currentUserId={currentUserId}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function VisibilityIcon({ visibility }: { visibility: string }) {
  if (visibility === "private") return <Lock className="w-3 h-3" />;
  if (visibility === "hidden") return <EyeOff className="w-3 h-3" />;
  return <Globe className="w-3 h-3" />;
}

function GroupCard({
  group,
  role,
  onLeave,
  leaving,
}: {
  group: GroupLite & { owner?: ProfileLite | null };
  role: string;
  onLeave: () => void;
  leaving: boolean;
}) {
  return (
    <div className="card p-4 flex items-start gap-3">
      <Link href={`/groups/${group.id}`} className="flex items-start gap-3 flex-1 min-w-0">
        <div className="w-12 h-12 rounded-xl bg-brand-green-800/10 flex items-center justify-center flex-shrink-0 overflow-hidden">
          {group.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={group.image_url}
              alt={group.name}
              width={48}
              height={48}
              className="object-cover w-full h-full"
            />
          ) : (
            <Users className="w-6 h-6 text-brand-green-800 dark:text-brand-gold-400" />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-[var(--text-primary)] truncate">{group.name}</p>
          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] mt-0.5">
            <VisibilityIcon visibility={group.visibility} />
            <span>{group.visibility}</span>
            {typeof group.member_count === "number" && (
              <>
                <span>·</span>
                <span>{pluralize(group.member_count, "member")}</span>
              </>
            )}
          </div>
          <span className="text-xs text-brand-green-800 dark:text-brand-gold-400 font-medium capitalize">
            {role}
          </span>
        </div>
      </Link>
      <Button size="sm" variant="ghost" loading={leaving} onClick={onLeave}>
        Leave
      </Button>
    </div>
  );
}

function DiscoverCard({
  group,
  busy,
  onJoin,
}: {
  group: DiscoverGroup;
  busy: boolean;
  onJoin: () => void;
}) {
  return (
    <div className="card overflow-hidden">
      {group.cover_url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={group.cover_url} alt="" className="w-full h-24 object-cover" />
      )}
      <div className="p-4">
        <Link href={`/groups/${group.id}`} className="flex items-start gap-3">
          <div className="w-12 h-12 rounded-xl bg-brand-green-800/10 flex items-center justify-center flex-shrink-0 overflow-hidden">
            {group.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={group.image_url} alt={group.name} className="w-full h-full object-cover" />
            ) : (
              <Users className="w-6 h-6 text-brand-green-800 dark:text-brand-gold-400" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-[var(--text-primary)] truncate">{group.name}</p>
            <p className="text-xs text-[var(--text-secondary)]">
              {pluralize(group.member_count ?? 0, "member")}
              {group.category ? ` · ${group.category}` : ""}
            </p>
            {group.description && (
              <p className="text-xs text-[var(--text-secondary)] mt-1 line-clamp-2">
                {group.description}
              </p>
            )}
          </div>
        </Link>
        <Button size="sm" className="w-full mt-3" loading={busy} onClick={onJoin}>
          Join group
        </Button>
      </div>
    </div>
  );
}

function CreateGroupModal({
  currentUserId,
  onClose,
  onCreated,
}: {
  currentUserId: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const supabase = createClient();
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("community");
  const [visibility, setVisibility] = useState<"public" | "private" | "hidden">("public");
  const [picture, setPicture] = useState<File | null>(null);
  const [cover, setCover] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const pictureRef = useRef<HTMLInputElement>(null);
  const coverRef = useRef<HTMLInputElement>(null);

  async function upload(file: File, prefix: string) {
    const prepared = await prepareMediaFile(file);
    const ext =
      prepared.file.type === "image/png"
        ? "png"
        : prepared.file.type === "image/webp"
          ? "webp"
          : "jpg";
    const path = `${currentUserId}/${prefix}_${Date.now()}.${ext}`;
    const { error } = await supabase.storage
      .from("groups")
      .upload(path, prepared.file, {
        contentType: prepared.file.type || "image/jpeg",
        upsert: true,
      });
    if (error) return null;
    return supabase.storage.from("groups").getPublicUrl(path).data.publicUrl;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;

    setSaving(true);
    let imageUrl: string | null = null;
    let coverUrl: string | null = null;

    if (picture) {
      const url = await upload(picture, "picture");
      if (!url) {
        setSaving(false);
        toast.error("The group picture could not be uploaded.");
        return;
      }
      imageUrl = url;
    }
    if (cover) {
      const url = await upload(cover, "cover");
      if (!url) {
        setSaving(false);
        toast.error("The cover picture could not be uploaded.");
        return;
      }
      coverUrl = url;
    }

    const res = await createGroup({
      name: name.trim(),
      description: description.trim() || null,
      category,
      visibility,
      image_url: imageUrl,
      cover_url: coverUrl,
    });

    setSaving(false);
    if (res.error) { toast.error(res.error); return; }
    toast.success("Group created.");
    onCreated();
    if (res.id) router.push(`/groups/${res.id}`);
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="card w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold">Create group</h2>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-[var(--border)]" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="Group name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={100}
            required
          />

          <Textarea
            label="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            maxLength={2000}
          />

          <div>
            <label className="label" htmlFor="group-category">Category</label>
            <select
              id="group-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="input"
            >
              {GROUP_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <p className="label">Who can find and join it</p>
            <div className="space-y-2">
              {GROUP_VISIBILITY_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => setVisibility(o.value)}
                  className={`w-full text-left px-3 py-2 rounded-xl text-sm transition-colors ${
                    visibility === o.value
                      ? "bg-[rgb(var(--a-800))] text-white"
                      : "bg-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span className="font-semibold">{o.label}</span>
                  <span className="block text-xs opacity-90">{o.hint}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="label">Group picture</p>
              <input
                ref={pictureRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  setPicture(e.target.files?.[0] ?? null);
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="secondary"
                icon={<ImagePlus className="w-4 h-4" />}
                onClick={() => pictureRef.current?.click()}
              >
                {picture ? "Chosen" : "Choose"}
              </Button>
            </div>
            <div>
              <p className="label">Cover picture</p>
              <input
                ref={coverRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  setCover(e.target.files?.[0] ?? null);
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="secondary"
                icon={<ImagePlus className="w-4 h-4" />}
                onClick={() => coverRef.current?.click()}
              >
                {cover ? "Chosen" : "Choose"}
              </Button>
            </div>
          </div>

          <div className="flex gap-3">
            <Button type="submit" loading={saving} className="flex-1">
              Create
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
