/**
 * The things a group needs that are not actions.
 *
 * They live here rather than in `src/lib/actions/groups.ts` because a file
 * marked "use server" may only export functions.
 */

export type GroupVisibility = "public" | "private" | "hidden";

export type GroupRole = "owner" | "admin" | "moderator" | "member";

export const GROUP_CATEGORIES = [
  { value: "community", label: "Community" },
  { value: "technology", label: "Technology" },
  { value: "gaming", label: "Gaming" },
  { value: "music", label: "Music" },
  { value: "sports", label: "Sports" },
  { value: "books", label: "Books" },
  { value: "study", label: "Study" },
  { value: "art", label: "Art" },
  { value: "news", label: "News" },
  { value: "business", label: "Business" },
  { value: "lifestyle", label: "Lifestyle" },
] as const;

/**
 * The permissions a custom role may be given.
 *
 * The database knows this list too — `group_role_permissions()` in migration
 * 046 — so a role that names a permission CONNEXA does not have is refused.
 */
export const GROUP_PERMISSIONS = [
  { key: "post", label: "Write in the group chat" },
  { key: "announce", label: "Post announcements" },
  { key: "pin", label: "Pin messages" },
  { key: "moderate", label: "Remove other people's messages" },
  { key: "remove_members", label: "Remove members" },
  { key: "approve_members", label: "Approve join requests" },
  { key: "manage_group", label: "Change the group" },
  { key: "manage_roles", label: "Give and take roles" },
  { key: "create_poll", label: "Create polls" },
  { key: "create_event", label: "Create events" },
  { key: "invite", label: "Invite people" },
] as const;

export type GroupPermissionKey = (typeof GROUP_PERMISSIONS)[number]["key"];

/** What each built-in role may do. The database has the same list. */
export const GROUP_ROLE_PERMISSIONS: Record<string, GroupPermissionKey[]> = {
  owner: GROUP_PERMISSIONS.map((p) => p.key),
  admin: GROUP_PERMISSIONS.map((p) => p.key),
  moderator: [
    "post",
    "announce",
    "pin",
    "moderate",
    "remove_members",
    "approve_members",
    "create_poll",
    "create_event",
    "invite",
  ],
  member: ["post"],
};

export const GROUP_ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Administrator",
  moderator: "Moderator",
  member: "Member",
};

/** What the three privacy types mean, in the words the reader sees. */
export const GROUP_VISIBILITY_OPTIONS = [
  { value: "public", label: "Public", hint: "Anyone can find the group and join it." },
  { value: "private", label: "Private", hint: "Anyone can find it, but an administrator approves each person who joins." },
  { value: "hidden", label: "Hidden", hint: "Only the people who are invited can find it." },
] as const;
