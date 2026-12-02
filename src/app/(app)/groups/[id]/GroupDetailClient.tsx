"use client";

import { useEffect, useState } from "react";
import {
  Users, Globe, Lock, EyeOff, UserMinus, Settings, MessageSquare,
  Megaphone, BarChart3, CalendarDays, Shield, UserPlus, Plus,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/Input";
import { CreatePost } from "@/components/posts/CreatePost";
import { PostCard } from "@/components/posts/PostCard";
import { EmptyState } from "@/components/ui/EmptyState";
import { GroupChat } from "@/components/groups/GroupChat";
import { createClient } from "@/lib/supabase/client";
import {
  GROUP_ROLE_LABELS,
  GROUP_VISIBILITY_OPTIONS,
} from "@/lib/groups";
import {
  joinGroup,
  leaveGroup,
  postGroupAnnouncement,
  removeGroupMember,
  setGroupMemberRole,
  updateGroupSettings,
  createGroupPoll,
  createGroupEvent,
  respondToGroupRequest,
} from "@/lib/actions/groups";
import type { Group, GroupMembership, PostWithAuthor, Profile } from "@/lib/supabase/types";
import toast from "react-hot-toast";
import { pluralize } from "@/lib/utils";
import { useRouter } from "next/navigation";

type TabId = "posts" | "chat" | "announcements" | "members" | "polls" | "events" | "settings";

type Member = GroupMembership & { profile: Profile };
type Pending = GroupMembership & { profile: Profile };
type GroupRole = {
  id: string;
  group_id: string;
  name: string;
  permissions: string[];
  created_by: string | null;
  created_at: string;
};
type Poll = {
  id: string;
  owner_id: string;
  question: string;
  closes_at: string | null;
  published: boolean;
  options?: { id: string; poll_id: string; label: string; position: number }[];
};
type GroupEvent = {
  id: string;
  owner_id: string;
  title: string;
  description: string | null;
  starts_at: string;
  location: string | null;
};

interface GroupDetailClientProps {
  group: Group & { owner: Profile };
  membership: GroupMembership | null;
  isMember: boolean;
  posts: PostWithAuthor[];
  members: Member[];
  pending: Pending[];
  roles: GroupRole[];
  polls: Poll[];
  events: GroupEvent[];
  conversationId: string | null;
  permissions: string[];
  currentUserId: string;
}

export function GroupDetailClient({
  group,
  membership,
  isMember,
  posts,
  members,
  pending,
  roles,
  polls,
  events,
  conversationId,
  permissions,
  currentUserId,
}: GroupDetailClientProps) {
  const router = useRouter();
  const [tab, setTab] = useState<TabId>(isMember ? "chat" : "posts");
  const [busy, setBusy] = useState(false);

  const isOwner = group.owner_id === currentUserId;
  const canAdmin = permissions.includes("manage_group") || isOwner;
  const canAnnounce = permissions.includes("announce") || isOwner;
  const canModerate = permissions.includes("remove_members") || isOwner;

  async function handleJoin() {
    setBusy(true);
    const res = await joinGroup(group.id);
    setBusy(false);
    if (res.error) { toast.error(res.error); return; }
    if (res.message) { toast.success(res.message); return; }
    toast.success("Joined the group.");
    router.refresh();
  }

  async function handleLeave() {
    if (isOwner) {
      toast.error("Transfer the ownership before you leave.");
      return;
    }
    setBusy(true);
    const res = await leaveGroup(group.id);
    setBusy(false);
    if (res.error) { toast.error(res.error); return; }
    toast.success("You left the group.");
    router.refresh();
  }

  const tabs: { id: TabId; label: string; icon: typeof Users; count?: number }[] = [
    { id: "posts", label: "Posts", icon: Users, count: posts.length },
    ...(isMember && conversationId ? [{ id: "chat" as TabId, label: "Chat", icon: MessageSquare }] : []),
    { id: "announcements", label: "Announcements", icon: Megaphone },
    { id: "members", label: "Members", icon: Users, count: members.length },
    { id: "polls", label: "Polls", icon: BarChart3, count: polls.length },
    { id: "events", label: "Events", icon: CalendarDays, count: events.length },
    ...(canAdmin ? [{ id: "settings" as TabId, label: "Manage", icon: Settings }] : []),
  ];

  return (
    <div className="space-y-4">
      {/* The header */}
      <div className="card overflow-hidden">
        <div
          className="h-36 relative"
          style={{ background: "linear-gradient(135deg, rgb(var(--a-800)), rgb(var(--a-700)))" }}
        >
          {group.cover_url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={group.cover_url} alt="" className="w-full h-full object-cover absolute inset-0" />
          )}
        </div>

        <div className="p-4">
          <div className="flex items-start justify-between gap-4">
            <div className="w-16 h-16 rounded-xl flex items-center justify-center overflow-hidden -mt-12 border-4"
              style={{ borderColor: "var(--bg-card)", background: "rgb(var(--a-800) / 0.1)" }}
            >
              {group.image_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={group.image_url} alt={group.name} className="w-full h-full object-cover" />
              ) : (
                <Users className="w-8 h-8" style={{ color: "rgb(var(--a-800))" }} />
              )}
            </div>

            <div className="flex gap-2 mt-1">
              {membership?.status === "member" ? (
                <Button size="sm" variant="ghost" icon={<UserMinus className="w-3.5 h-3.5" />} loading={busy} onClick={handleLeave}>
                  Leave
                </Button>
              ) : membership?.status === "pending" ? (
                <span className="text-xs text-[var(--text-secondary)] self-center">
                  Waiting for an administrator
                </span>
              ) : group.visibility === "public" ? (
                <Button size="sm" loading={busy} onClick={handleJoin}>Join group</Button>
              ) : (
                <span className="text-xs text-[var(--text-secondary)] self-center">
                  An invitation is needed
                </span>
              )}
            </div>
          </div>

          <h1 className="text-xl font-extrabold text-[var(--text-primary)] mt-2">{group.name}</h1>

          <div className="flex items-center gap-2 text-sm text-[var(--text-secondary)] mt-1">
            {group.visibility === "private" ? (
              <Lock className="w-3.5 h-3.5" />
            ) : group.visibility === "hidden" ? (
              <EyeOff className="w-3.5 h-3.5" />
            ) : (
              <Globe className="w-3.5 h-3.5" />
            )}
            <span className="capitalize">{group.visibility}</span>
            <span>·</span>
            <span>{pluralize(group.member_count ?? 0, "member")}</span>
            {group.category && (
              <>
                <span>·</span>
                <span className="capitalize">{group.category}</span>
              </>
            )}
          </div>

          {group.description && (
            <p className="text-sm text-[var(--text-secondary)] mt-2 leading-relaxed">{group.description}</p>
          )}

          {members.length > 0 && (
            <div className="flex items-center gap-1 mt-3">
              {members.slice(0, 5).map((m) => (
                <Avatar
                  key={m.user_id}
                  src={m.profile?.avatar_url}
                  name={m.profile?.display_name || "Someone"}
                  gender={m.profile?.gender ?? null}
                  size={28}
                  className="-ml-1 first:ml-0 border-2 border-[var(--bg-card)]"
                  userId={m.profile?.id}
                  username={m.profile?.username ?? null}
                />
              ))}
              {(group.member_count ?? 0) > 5 && (
                <span className="text-xs text-[var(--text-secondary)] ml-2">
                  +{(group.member_count ?? 0) - 5} more
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* The tabs */}
      <div
        className="flex overflow-x-auto gap-1 border-b pb-px"
        style={{ borderColor: "var(--border)" }}
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex items-center gap-1.5 px-3 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors ${
              tab === t.id
                ? "border-b-2 border-[rgb(var(--a-800))] text-[rgb(var(--a-800))] dark:text-brand-gold-400"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <t.icon className="w-4 h-4" />
            {t.label}
            {typeof t.count === "number" && t.count > 0 && (
              <span className="text-xs bg-[var(--border)] px-1.5 py-0.5 rounded-full">{t.count}</span>
            )}
          </button>
        ))}
      </div>

      {/* Posts — the forum the group already had */}
      {tab === "posts" && (
        <div className="space-y-4">
          {isMember && (
            <CreatePost
              profile={{
                id: currentUserId,
                display_name: "You",
                avatar_url: null,
                username: "",
                cover_url: null,
                bio: null,
                interests: null,
                website: null,
                location: null,
                is_admin: false,
                is_verified: false,
                profile_visibility: "public",
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              }}
              groupId={group.id}
              onCreated={() => router.refresh()}
            />
          )}

          {posts.length === 0 ? (
            <EmptyState
              icon={<Users className="w-8 h-8" />}
              title="No posts yet"
              description={isMember ? "Be the first to post in this group!" : "Join the group to see and create posts."}
            />
          ) : (
            posts.map((post) => (
              <PostCard key={post.id} post={post} currentUserId={currentUserId} />
            ))
          )}
        </div>
      )}

      {/* The chat */}
      {tab === "chat" && conversationId && (
        <GroupChat
          conversationId={conversationId}
          currentUserId={currentUserId}
          permissions={permissions}
        />
      )}

      {/* Announcements */}
      {tab === "announcements" && (
        <AnnouncementsTab
          groupId={group.id}
          conversationId={conversationId}
          canAnnounce={canAnnounce}
        />
      )}

      {/* Members */}
      {tab === "members" && (
        <MembersTab
          groupId={group.id}
          members={members}
          pending={pending}
          roles={roles}
          currentUserId={currentUserId}
          canModerate={canModerate}
          canManageRoles={permissions.includes("manage_roles") || isOwner}
          canApprove={permissions.includes("approve_members") || isOwner}
          isOwner={isOwner}
        />
      )}

      {/* Polls */}
      {tab === "polls" && (
        <PollsTab groupId={group.id} polls={polls} canCreate={permissions.includes("create_poll")} />
      )}

      {/* Events */}
      {tab === "events" && (
        <EventsTab groupId={group.id} events={events} canCreate={permissions.includes("create_event")} />
      )}

      {/* Manage */}
      {tab === "settings" && canAdmin && (
        <ManageTab group={group} onSaved={() => router.refresh()} />
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Announcements
   --------------------------------------------------------------------------- */

function AnnouncementsTab({
  groupId,
  conversationId,
  canAnnounce,
}: {
  groupId: string;
  conversationId: string | null;
  canAnnounce: boolean;
}) {
  const supabase = createClient();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      if (!conversationId) { setLoading(false); return; }
      const { data } = await supabase
        .from("messages")
        .select("*, sender:profiles(id, display_name, username, avatar_url, gender)")
        .eq("conversation_id", conversationId)
        .eq("is_announcement", true)
        .order("created_at", { ascending: false });

      setItems((data || []) as any[]);
      setLoading(false);
    })();
  }, [conversationId, supabase]);

  async function handlePost(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await postGroupAnnouncement(groupId, title, body);
    setBusy(false);
    if (res.error) { toast.error(res.error); return; }
    setTitle("");
    setBody("");
    toast.success("The announcement is pinned to the top of the chat.");
    window.location.reload();
  }

  return (
    <div className="space-y-4">
      {canAnnounce && (
        <form onSubmit={handlePost} className="card p-4 space-y-3">
          <h3 className="font-bold text-[var(--text-primary)]">Pin an announcement</h3>
          <Input
            label="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={140}
            required
          />
          <Textarea
            label="What is happening?"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            maxLength={4000}
            required
          />
          <Button type="submit" loading={busy}>Post the announcement</Button>
        </form>
      )}

      {loading ? (
        <p className="text-sm text-[var(--text-secondary)]">Loading…</p>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Megaphone className="w-8 h-8" />}
          title="No announcements"
          description="The administrators can pin important news at the top of the group."
        />
      ) : (
        <div className="space-y-3">
          {items.map((m) => (
            <div key={m.id} className="card p-4">
              <p className="flex items-center gap-1.5 text-xs font-bold text-brand-gold-500 mb-1">
                <Megaphone className="w-3.5 h-3.5" />
                {m.announcement_title || "Announcement"}
              </p>
              <p className="text-sm text-[var(--text-primary)] whitespace-pre-wrap">{m.content}</p>
              <p className="text-xs text-[var(--text-secondary)] mt-2">
                {m.sender?.display_name || "Someone"}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Members
   --------------------------------------------------------------------------- */

function MembersTab({
  groupId,
  members,
  pending,
  roles,
  currentUserId,
  canModerate,
  canManageRoles,
  canApprove,
  isOwner,
}: {
  groupId: string;
  members: Member[];
  pending: Pending[];
  roles: GroupRole[];
  currentUserId: string;
  canModerate: boolean;
  canManageRoles: boolean;
  canApprove: boolean;
  isOwner: boolean;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);

  async function handleRole(member: Member, role: string) {
    setBusyId(member.user_id);
    const res = await setGroupMemberRole(groupId, member.user_id, role as any, null);
    setBusyId(null);
    if (res.error) { toast.error(res.error); return; }
    toast.success("The role was changed.");
    router.refresh();
  }

  async function handleRemove(member: Member) {
    setBusyId(member.user_id);
    const res = await removeGroupMember(groupId, member.user_id);
    setBusyId(null);
    if (res.error) { toast.error(res.error); return; }
    toast.success("They are no longer in the group.");
    router.refresh();
  }

  async function handleApprove(member: Pending, accept: boolean) {
    setBusyId(member.user_id);
    const res = await respondToGroupRequest(groupId, member.user_id, accept);
    setBusyId(null);
    if (res.error) { toast.error(res.error); return; }
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {pending.length > 0 && (
        <div className="card p-4 space-y-3">
          <h3 className="font-bold text-[var(--text-primary)] flex items-center gap-1.5">
            <Shield className="w-4 h-4" />
            Waiting to come in
          </h3>
          {pending.map((p) => (
            <div key={p.id} className="flex items-center gap-3">
              <Avatar
                src={p.profile?.avatar_url}
                name={p.profile?.display_name || "Someone"}
                gender={p.profile?.gender ?? null}
                size={34}
                userId={p.user_id}
                username={p.profile?.username ?? null}
              />
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-sm truncate">
                  {p.profile?.display_name || "Someone"}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">Asked to join.</p>
              </div>
              {canApprove && (
                <>
                  <Button
                    size="sm"
                    loading={busyId === p.user_id}
                    onClick={() => void handleApprove(p, true)}
                  >
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void handleApprove(p, false)}
                  >
                    Turn down
                  </Button>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="card p-4 space-y-3">
        <h3 className="font-bold text-[var(--text-primary)] flex items-center gap-1.5">
          <UserPlus className="w-4 h-4" />
          Members
        </h3>

        {members.map((m) => (
          <div key={m.user_id} className="flex items-center gap-3">
            <Avatar
              src={m.profile?.avatar_url}
              name={m.profile?.display_name || "Someone"}
              gender={m.profile?.gender ?? null}
              size={34}
              userId={m.user_id}
              username={m.profile?.username ?? null}
            />
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-sm truncate">
                {m.profile?.display_name || "Someone"}
                {m.user_id === currentUserId && (
                  <span className="text-xs text-[var(--text-secondary)]"> (you)</span>
                )}
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                {GROUP_ROLE_LABELS[m.role] || m.role}
                {m.custom_role_id && (
                  <> · {roles.find((r) => r.id === m.custom_role_id)?.name || "a custom role"}</>
                )}
              </p>
            </div>

            {canManageRoles && m.user_id !== currentUserId && (
              <select
                value={m.role}
                disabled={busyId === m.user_id}
                onChange={(e) => void handleRole(m, e.target.value)}
                className="input text-xs py-1 w-auto"
                aria-label={`The role of ${m.profile?.display_name}`}
              >
                <option value="member">Member</option>
                <option value="moderator">Moderator</option>
                <option value="admin">Administrator</option>
              </select>
            )}

            {canModerate && !isOwner && m.user_id !== currentUserId && m.role !== "owner" && (
              <Button
                size="sm"
                variant="ghost"
                loading={busyId === m.user_id}
                onClick={() => void handleRemove(m)}
              >
                Remove
              </Button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Polls
   --------------------------------------------------------------------------- */

function PollsTab({
  groupId,
  polls,
  canCreate,
}: {
  groupId: string;
  polls: Poll[];
  canCreate: boolean;
}) {
  const [creating, setCreating] = useState(false);
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [busy, setBusy] = useState(false);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await createGroupPoll({ groupId, question, options });
    setBusy(false);
    if (res.error) { toast.error(res.error); return; }
    setQuestion("");
    setOptions(["", ""]);
    setCreating(false);
    toast.success("The poll was created.");
    window.location.reload();
  }

  return (
    <div className="space-y-4">
      {canCreate && (
        <div className="card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-[var(--text-primary)]">A poll for the group</h3>
            <Button size="sm" variant="ghost" onClick={() => setCreating(!creating)}>
              {creating ? "Cancel" : "New poll"}
            </Button>
          </div>

          {creating && (
            <form onSubmit={handleCreate} className="space-y-3">
              <Input
                label="Question"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                maxLength={300}
                required
              />
              {options.map((o, i) => (
                <Input
                  key={i}
                  label={`Choice ${i + 1}`}
                  value={o}
                  onChange={(e) => {
                    const next = [...options];
                    next[i] = e.target.value;
                    setOptions(next);
                  }}
                  maxLength={120}
                  required={i < 2}
                />
              ))}
              {options.length < 8 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  icon={<Plus className="w-4 h-4" />}
                  onClick={() => setOptions([...options, ""])}
                >
                  Another choice
                </Button>
              )}
              <Button type="submit" loading={busy}>Create the poll</Button>
            </form>
          )}
        </div>
      )}

      {polls.length === 0 ? (
        <EmptyState
          icon={<BarChart3 className="w-8 h-8" />}
          title="No polls"
          description="A poll lets the members of the group vote on something."
        />
      ) : (
        <div className="space-y-3">
          {polls.map((p) => (
            <div key={p.id} className="card p-4 space-y-2">
              <p className="font-semibold text-[var(--text-primary)]">{p.question}</p>
              <ul className="space-y-1">
                {(p.options || []).map((o) => (
                  <li key={o.id} className="text-sm text-[var(--text-secondary)]">
                    • {o.label}
                  </li>
                ))}
              </ul>
              {p.closes_at && (
                <p className="text-xs text-[var(--text-secondary)]">
                  Closes {new Date(p.closes_at).toLocaleString()}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Events
   --------------------------------------------------------------------------- */

function EventsTab({
  groupId,
  events,
  canCreate,
}: {
  groupId: string;
  events: GroupEvent[];
  canCreate: boolean;
}) {
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [location, setLocation] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await createGroupEvent({
      groupId,
      title,
      startsAt: new Date(startsAt).toISOString(),
      location: location || null,
    });
    setBusy(false);
    if (res.error) { toast.error(res.error); return; }
    setTitle("");
    setStartsAt("");
    setLocation("");
    setCreating(false);
    toast.success("The event was created.");
    window.location.reload();
  }

  return (
    <div className="space-y-4">
      {canCreate && (
        <div className="card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-[var(--text-primary)]">An event for the group</h3>
            <Button size="sm" variant="ghost" onClick={() => setCreating(!creating)}>
              {creating ? "Cancel" : "New event"}
            </Button>
          </div>

          {creating && (
            <form onSubmit={handleCreate} className="space-y-3">
              <Input
                label="What is it?"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={160}
                required
              />
              <div>
                <label className="label" htmlFor="event-when">When</label>
                <input
                  id="event-when"
                  type="datetime-local"
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  className="input"
                  required
                />
              </div>
              <Input
                label="Where"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                maxLength={200}
              />
              <Button type="submit" loading={busy}>Create the event</Button>
            </form>
          )}
        </div>
      )}

      {events.length === 0 ? (
        <EmptyState
          icon={<CalendarDays className="w-8 h-8" />}
          title="No events"
          description="A group event tells the members when and where something is happening."
        />
      ) : (
        <div className="space-y-3">
          {events.map((ev) => (
            <div key={ev.id} className="card p-4 space-y-1">
              <p className="font-semibold text-[var(--text-primary)]">{ev.title}</p>
              {ev.description && (
                <p className="text-sm text-[var(--text-secondary)]">{ev.description}</p>
              )}
              <p className="text-xs text-[var(--text-secondary)]">
                {new Date(ev.starts_at).toLocaleString()}
                {ev.location ? ` · ${ev.location}` : ""}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Manage
   --------------------------------------------------------------------------- */

function ManageTab({ group, onSaved }: { group: Group; onSaved: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description || "");
  const [category, setCategory] = useState(group.category || "community");
  const [visibility, setVisibility] = useState<string>(group.visibility);
  const [membersCanPost, setMembersCanPost] = useState<string>(
    group.members_can_post || "members"
  );
  const [rules, setRules] = useState(group.rules || "");
  const [busy, setBusy] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await updateGroupSettings({
      groupId: group.id,
      name: name.trim(),
      description: description.trim(),
      category,
      visibility: visibility as any,
      members_can_post: membersCanPost as any,
      rules: rules.trim(),
    });
    setBusy(false);
    if (res.error) { toast.error(res.error); return; }
    toast.success("The group was saved.");
    onSaved();
    router.refresh();
  }

  return (
    <form onSubmit={handleSave} className="card p-5 space-y-4">
      <h3 className="font-bold text-[var(--text-primary)]">Manage the group</h3>

      <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />

      <Textarea
        label="Description"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        rows={3}
        maxLength={2000}
      />

      <div>
        <label className="label" htmlFor="manage-category">Category</label>
        <select
          id="manage-category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="input"
        >
          <option value="community">Community</option>
          <option value="technology">Technology</option>
          <option value="gaming">Gaming</option>
          <option value="music">Music</option>
          <option value="sports">Sports</option>
          <option value="books">Books</option>
          <option value="study">Study</option>
          <option value="art">Art</option>
          <option value="news">News</option>
          <option value="business">Business</option>
          <option value="lifestyle">Lifestyle</option>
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

      <div>
        <p className="label">Who may write in the chat</p>
        <div className="flex gap-2">
          {[
            { value: "members", label: "Every member" },
            { value: "admins", label: "Only the administrators" },
          ].map((o) => (
            <button
              key={o.value}
              type="button"
              onClick={() => setMembersCanPost(o.value)}
              className={`flex-1 px-3 py-2 rounded-xl text-sm font-medium transition-colors ${
                membersCanPost === o.value
                  ? "bg-[rgb(var(--a-800))] text-white"
                  : "bg-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="label" htmlFor="manage-rules">The rules of the group</label>
        <textarea
          id="manage-rules"
          value={rules}
          onChange={(e) => setRules(e.target.value)}
          className="input min-h-[80px]"
          maxLength={2000}
        />
      </div>

      <Button type="submit" loading={busy}>Save the group</Button>
    </form>
  );
}
