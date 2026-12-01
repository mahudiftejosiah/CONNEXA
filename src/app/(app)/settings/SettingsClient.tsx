"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import {
  Shield, Bell, User, Trash2, LogOut, Eye, Palette, KeyRound,
  FileText, Users, BookOpen, Info, Heart, Globe, Languages, Database,
  Monitor, Lock, SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Avatar } from "@/components/ui/Avatar";
import { ConfirmDialog } from "@/components/ui/Modal";
import { Toggle, SettingSelect } from "@/components/ui/Toggle";
import { toggleBlock } from "@/lib/actions/friends";
import {
  updatePreferences,
  updatePrivacySettings,
  updateAccountContact,
  changePassword,
  deactivateAccount,
  reactivateAccount,
  requestPermanentDeletion,
} from "@/lib/actions/profile";
import { setVisitActivityHidden } from "@/lib/actions/pro";
import { THEME_CHOICES } from "@/lib/themes";
import type {
  Profile,
  UserPreferences,
  UserBlock,
  SiteContent,
  ColorTheme,
} from "@/lib/supabase/types";
import toast from "react-hot-toast";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";

type BlockWithProfile = UserBlock & { blocked: Profile };

interface SettingsClientProps {
  profile: Profile;
  preferences: UserPreferences | null;
  blockedUsers: BlockWithProfile[];
  email: string;
  siteContent: Record<string, SiteContent>;
  /** The palettes the admin has opened to readers. */
  availableThemes: string[];
}

type Section =
  | "account"
  | "privacy"
  | "audience"
  | "notifications"
  | "appearance"
  | "additional"
  | "terms"
  | "rules"
  | "privacy_policy"
  | "about"
  | "credits";

type Prefs = {
  notify_friend_requests: boolean;
  notify_reactions: boolean;
  notify_comments: boolean;
  notify_messages: boolean;
  notify_group_activity: boolean;
  notify_push: boolean;
  notify_follows: boolean;
  notify_pages: boolean;
  // The finer-grained categories, added by migration 044.
  notify_likes: boolean;
  notify_mentions: boolean;
  notify_tags: boolean;
  notify_marketplace: boolean;
  notify_security: boolean;
  notify_message_requests: boolean;
  who_can_notify: "everyone" | "friends" | "following" | "nobody";
  data_saver: boolean;
  default_post_visibility: "public" | "friends" | "only_me";
  theme: "light" | "dark" | "system";
  color_theme: ColorTheme;
  reduce_motion: boolean;
  high_contrast: boolean;
  density: "comfortable" | "compact";
  language: string;
  region: string;
};

type Audience = {
  who_can_message: "everyone" | "friends" | "only_me";
  who_can_follow: "everyone" | "friends" | "nobody";
  story_audience: "public" | "friends";
  followers_visibility: "public" | "friends" | "only_me";
  search_visibility: "public" | "friends" | "nobody";
  profile_visibility: "public" | "friends" | "private";
  // The interaction controls and the three presence switches, added by 044.
  tagging_permission: "everyone" | "friends" | "nobody";
  mention_permission: "everyone" | "friends" | "nobody";
  friend_request_permission: "everyone" | "friends_of_friends";
  call_permission: "everyone" | "friends" | "following" | "nobody";
  show_online: boolean;
  show_last_seen: boolean;
  show_read_receipts: boolean;
};

const DEFAULT_PREFS: Prefs = {
  notify_friend_requests: true,
  notify_reactions: true,
  notify_comments: true,
  notify_messages: true,
  notify_group_activity: true,
  notify_push: true,
  notify_follows: true,
  notify_pages: true,
  notify_likes: true,
  notify_mentions: true,
  notify_tags: true,
  notify_marketplace: true,
  notify_security: true,
  notify_message_requests: true,
  who_can_notify: "everyone",
  data_saver: false,
  default_post_visibility: "public",
  theme: "system",
  color_theme: "follow_site",
  reduce_motion: false,
  high_contrast: false,
  density: "comfortable",
  language: "en",
  region: "",
};

const DEFAULT_AUDIENCE: Audience = {
  who_can_message: "friends",
  who_can_follow: "everyone",
  story_audience: "friends",
  followers_visibility: "public",
  search_visibility: "public",
  profile_visibility: "public",
  tagging_permission: "everyone",
  mention_permission: "everyone",
  friend_request_permission: "everyone",
  call_permission: "everyone",
  show_online: true,
  show_last_seen: true,
  show_read_receipts: true,
};

export function SettingsClient({
  profile,
  preferences: initPrefs,
  blockedUsers: initBlocked,
  email,
  siteContent,
  availableThemes,
}: SettingsClientProps) {
  const router = useRouter();
  const { setTheme } = useTheme();

  const [section, setSection] = useState<Section>("account");
  const [blocked, setBlocked] = useState(initBlocked);

  const [prefs, setPrefs] = useState<Prefs>(() => ({
    ...DEFAULT_PREFS,
    ...(initPrefs
      ? {
          notify_friend_requests: initPrefs.notify_friend_requests,
          notify_reactions: initPrefs.notify_reactions,
          notify_comments: initPrefs.notify_comments,
          notify_messages: initPrefs.notify_messages,
          notify_group_activity: initPrefs.notify_group_activity,
          notify_push: initPrefs.notify_push ?? true,
          notify_follows: initPrefs.notify_follows ?? true,
          notify_pages: initPrefs.notify_pages ?? true,
          notify_likes: initPrefs.notify_likes ?? true,
          notify_mentions: initPrefs.notify_mentions ?? true,
          notify_tags: initPrefs.notify_tags ?? true,
          notify_marketplace: initPrefs.notify_marketplace ?? true,
          notify_security: initPrefs.notify_security ?? true,
          notify_message_requests: initPrefs.notify_message_requests ?? true,
          who_can_notify: initPrefs.who_can_notify ?? "everyone",
          data_saver: initPrefs.data_saver ?? false,
          default_post_visibility: initPrefs.default_post_visibility,
          theme: initPrefs.theme,
          color_theme: initPrefs.color_theme,
          reduce_motion: initPrefs.reduce_motion ?? false,
          high_contrast: initPrefs.high_contrast ?? false,
          density: initPrefs.density ?? "comfortable",
          language: initPrefs.language ?? "en",
          region: initPrefs.region ?? "",
        }
      : {}),
  }));

  const [audience, setAudience] = useState<Audience>(() => ({
    ...DEFAULT_AUDIENCE,
    who_can_message: (profile.who_can_message ?? DEFAULT_AUDIENCE.who_can_message) as Audience["who_can_message"],
    who_can_follow: (profile.who_can_follow ?? DEFAULT_AUDIENCE.who_can_follow) as Audience["who_can_follow"],
    story_audience: (profile.story_audience ?? DEFAULT_AUDIENCE.story_audience) as Audience["story_audience"],
    followers_visibility: (profile.followers_visibility ?? DEFAULT_AUDIENCE.followers_visibility) as Audience["followers_visibility"],
    search_visibility: (profile.search_visibility ?? DEFAULT_AUDIENCE.search_visibility) as Audience["search_visibility"],
    profile_visibility: profile.profile_visibility,
    tagging_permission: (profile.tagging_permission ?? DEFAULT_AUDIENCE.tagging_permission) as Audience["tagging_permission"],
    mention_permission: (profile.mention_permission ?? DEFAULT_AUDIENCE.mention_permission) as Audience["mention_permission"],
    friend_request_permission: (profile.friend_request_permission ?? DEFAULT_AUDIENCE.friend_request_permission) as Audience["friend_request_permission"],
    call_permission: (profile.call_permission ?? DEFAULT_AUDIENCE.call_permission) as Audience["call_permission"],
    show_online: profile.show_online ?? true,
    show_last_seen: profile.show_last_seen ?? true,
    show_read_receipts: profile.show_read_receipts ?? true,
  }));

  const [phone, setPhone] = useState(profile.phone ?? "");
  const [emailDraft, setEmailDraft] = useState(email);
  const [deactivationNote, setDeactivationNote] = useState("");
  const [hideVisits, setHideVisits] = useState(!!profile.hide_visit_activity);
  const [savingVisits, setSavingVisits] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [savingAudience, setSavingAudience] = useState(false);
  const [savingAccount, setSavingAccount] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [busySessions, setBusySessions] = useState(false);

  // The colour the reader picked is put on the page straight away; the server
  // puts the same colour on the next full load.
  useEffect(() => {
    if (prefs.color_theme === "follow_site") return;
    document.documentElement.setAttribute("data-theme", prefs.color_theme);
  }, [prefs.color_theme]);

  const palettes = useMemo(
    () => THEME_CHOICES.filter((t) => availableThemes.includes(t.key)),
    [availableThemes]
  );

  const nav: { group: string; items: { key: Section; label: string; icon: React.ReactNode }[] }[] = [
    {
      group: "Account",
      items: [
        { key: "account", label: "Account", icon: <User className="w-4 h-4" /> },
        { key: "privacy", label: "Privacy & security", icon: <Lock className="w-4 h-4" /> },
        { key: "audience", label: "Audience & visibility", icon: <Eye className="w-4 h-4" /> },
      ],
    },
    {
      group: "Preferences",
      items: [
        { key: "notifications", label: "Notifications", icon: <Bell className="w-4 h-4" /> },
        { key: "appearance", label: "Appearance & accessibility", icon: <Palette className="w-4 h-4" /> },
        { key: "additional", label: "Additional", icon: <SlidersHorizontal className="w-4 h-4" /> },
      ],
    },
    {
      group: "Help & information",
      items: [
        { key: "terms", label: "Terms of Service", icon: <FileText className="w-4 h-4" /> },
        { key: "rules", label: "Community Rules", icon: <Users className="w-4 h-4" /> },
        { key: "privacy_policy", label: "Privacy Policy", icon: <BookOpen className="w-4 h-4" /> },
        { key: "about", label: "About CONNEXA", icon: <Info className="w-4 h-4" /> },
        { key: "credits", label: "Credits", icon: <Heart className="w-4 h-4" /> },
      ],
    },
  ];

  async function savePrefs(fields: (keyof Prefs)[], message = "Settings saved.") {
    setSavingPrefs(true);
    const fd = new FormData();
    for (const key of fields) fd.set(key, String(prefs[key]));
    const res = await updatePreferences(fd);
    setSavingPrefs(false);
    if (res.error) { toast.error(res.error); return; }
    // Some of these choices need the one-time database update; say so rather
    // than pretending they were stored.
    if (res.warning) toast(res.warning, { icon: "⚠️", duration: 6000 });
    else toast.success(message);
    router.refresh();
  }

  async function saveAudience() {
    setSavingAudience(true);
    const fd = new FormData();
    Object.entries(audience).forEach(([k, v]) => fd.set(k, String(v)));
    const res = await updatePrivacySettings(fd);
    setSavingAudience(false);
    if (res.error) { toast.error(res.error); return; }
    toast.success("Audience settings saved.");
    router.refresh();
  }

  async function saveAccount() {
    setSavingAccount(true);
    const fd = new FormData();
    fd.set("email", emailDraft);
    fd.set("phone", phone);
    const res = await updateAccountContact(fd);
    setSavingAccount(false);
    if (res.error) { toast.error(res.error); return; }
    toast.success(
      res.emailChanged
        ? "Check your inbox to confirm the new email address."
        : "Account details saved."
    );
    router.refresh();
  }

  async function savePassword(fd: FormData) {
    setSavingPassword(true);
    const res = await changePassword(fd);
    setSavingPassword(false);
    if (res.error) { toast.error(res.error); return; }
    toast.success("Password changed.");
  }

  async function handleUnblock(userId: string) {
    const res = await toggleBlock(userId);
    if (res.error) { toast.error(res.error); return; }
    setBlocked((p) => p.filter((b) => b.blocked_id !== userId));
    toast.success("User unblocked.");
  }

  async function handleLogout() {
    setConfirmLogout(false);
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/");
  }

  async function handleDeleteAccount() {
    setDeletingAccount(true);
    const res = await requestPermanentDeletion();
    setDeletingAccount(false);
    if (res.error) { toast.error(res.error); return; }
    const when = res.scheduledFor
      ? new Date(res.scheduledFor).toLocaleDateString()
      : "in 30 days";
    toast.success(
      `Your account is due to be removed on ${when}. Until then everything still works as usual.`
    );
    router.refresh();
  }

  async function handleDeactivate() {
    setSavingAccount(true);
    const res = await deactivateAccount(deactivationNote);
    setSavingAccount(false);
    if (res.error) { toast.error(res.error); return; }
    setDeactivationNote("");
    toast.success("Your account is closed. Nothing was deleted.");
    router.refresh();
  }

  async function handleReactivate() {
    setSavingAccount(true);
    const res = await reactivateAccount();
    setSavingAccount(false);
    if (res.error) { toast.error(res.error); return; }
    toast.success("Your account is open again.");
    router.refresh();
  }

  async function signOutOtherDevices() {
    setBusySessions(true);
    const supabase = createClient();
    const { error } = await supabase.auth.signOut({ scope: "others" });
    setBusySessions(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Every other device has been signed out.");
  }

  async function togglePush(on: boolean) {
    if (on && typeof window !== "undefined" && "Notification" in window) {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast.error("Your browser would not allow notifications. You can change that in the site settings.");
        return;
      }
    }
    setPrefs((p) => ({ ...p, notify_push: on }));
    await savePrefs(["notify_push"], on ? "Push notifications are on." : "Push notifications are off.");
  }

  function renderContent(contentKey: string, fallbackTitle: string) {
    const c = siteContent[contentKey];
    return (
      <div className="card p-6 space-y-4">
        <h2 className="font-bold text-lg text-[var(--text-primary)]">{c?.title || fallbackTitle}</h2>
        {c ? (
          <div className="text-sm text-[var(--text-secondary)] leading-relaxed whitespace-pre-wrap">{c.body}</div>
        ) : (
          <p className="text-sm text-[var(--text-secondary)]">Content coming soon.</p>
        )}
        {c && (
          <p className="text-xs text-[var(--text-secondary)]">Last updated {new Date(c.updated_at).toLocaleDateString()}</p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold text-[var(--text-primary)]">Settings</h1>

      <div className="grid gap-6 md:grid-cols-[15rem_1fr] items-start">
        {/* The categories, down the side on a wide screen and as a strip on a
            narrow one. */}
        <nav className="card p-2 md:sticky md:top-20">
          <div className="flex md:flex-col gap-3 md:gap-4 overflow-x-auto md:overflow-visible">
            {nav.map((group) => (
              <div key={group.group} className="min-w-max md:min-w-0">
                <p className="hidden md:block px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                  {group.group}
                </p>
                <div className="flex md:flex-col gap-1">
                  {group.items.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setSection(item.key)}
                      aria-current={section === item.key ? "page" : undefined}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium text-left transition-colors whitespace-nowrap ${
                        section === item.key
                          ? "bg-[rgb(var(--a-800))] text-white"
                          : "text-[var(--text-primary)] hover:bg-[var(--border)]"
                      }`}
                    >
                      {item.icon}
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </nav>

        <div className="min-w-0 space-y-4">
          {section === "account" && (
            <div className="card p-6 space-y-5">
              <h2 className="font-bold text-lg text-[var(--text-primary)]">Account</h2>

              <div className="flex flex-wrap items-center gap-4 p-4 bg-[var(--bg)] rounded-xl">
                <Avatar src={profile.avatar_url} name={profile.display_name} gender={profile.gender} size={56} userId={profile.id} />
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--text-primary)] truncate">{profile.display_name}</p>
                  <p className="text-sm text-[var(--text-secondary)]">@{profile.username}</p>
                  <p className="text-sm text-[var(--text-secondary)] truncate">{email}</p>
                </div>
                <Link href="/settings/profile" className="btn-ghost ml-auto text-sm flex items-center gap-2">
                  <User className="w-4 h-4" /> Edit profile
                </Link>
              </div>

              <div className="border-t pt-4" style={{ borderColor: "var(--border)" }}>
                <h3 className="font-semibold text-[var(--text-primary)]">Personal information</h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5 mb-3">
                  Your display name, handle and picture live on your profile. This is the contact
                  details CONNEXA uses to reach you.
                </p>

                <div className="space-y-3">
                  <div>
                    <label className="label" htmlFor="set-email">Email address</label>
                    <input
                      id="set-email"
                      className="input"
                      type="email"
                      value={emailDraft}
                      onChange={(e) => setEmailDraft(e.target.value)}
                    />
                    <p className="text-xs text-[var(--text-secondary)] mt-1">
                      Changing it sends a confirmation link to the new address.
                    </p>
                  </div>

                  <div>
                    <label className="label" htmlFor="set-phone">Phone number</label>
                    <input
                      id="set-phone"
                      className="input"
                      type="tel"
                      placeholder="+234 800 000 0000"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                    />
                    <p className="text-xs text-[var(--text-secondary)] mt-1">
                      Kept on your account so you can be reached. Confirming it by text message
                      needs the phone provider turned on for this site.
                    </p>
                  </div>
                </div>

                <Button className="mt-4" onClick={() => void saveAccount()} loading={savingAccount}>
                  Save contact details
                </Button>
              </div>

              <div className="border-t pt-4" style={{ borderColor: "var(--border)" }}>
                <h3 className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <KeyRound className="w-4 h-4" /> Password
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5 mb-3">
                  Choose something at least eight characters long.
                </p>
                <form action={savePassword} className="space-y-3 max-w-sm">
                  <input type="password" name="password" placeholder="New password" className="input" autoComplete="new-password" />
                  <input type="password" name="confirm_password" placeholder="Repeat the new password" className="input" autoComplete="new-password" />
                  <Button type="submit" variant="secondary" loading={savingPassword}>Change password</Button>
                </form>
              </div>

              <div className="border-t pt-4" style={{ borderColor: "var(--border)" }}>
                <h3 className="font-semibold text-[var(--text-primary)]">Account management</h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5 mb-3">
                  Sign out of this device, close the account for a while, or ask for it to be
                  removed for good.
                </p>

                {profile.deactivated_at ? (
                  <div className="rounded-xl p-4 mb-4" style={{ backgroundColor: "var(--bg)" }}>
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      This account is closed.
                    </p>
                    <p className="text-xs text-[var(--text-secondary)] mt-1">
                      Closed on {new Date(profile.deactivated_at).toLocaleDateString()}. Nothing was
                      deleted, and you can open it again whenever you like.
                    </p>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="mt-3"
                      loading={savingAccount}
                      onClick={() => void handleReactivate()}
                    >
                      Open my account again
                    </Button>
                  </div>
                ) : (
                  <div className="rounded-xl p-4 mb-4" style={{ backgroundColor: "var(--bg)" }}>
                    <label className="label" htmlFor="set-deactivation-note">
                      Close the account for a while
                    </label>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5 mb-2">
                      Your profile and posts stay, but the account stops showing as an active
                      member. You can reopen it at any time.
                    </p>
                    <textarea
                      id="set-deactivation-note"
                      className="input min-h-[70px]"
                      placeholder="Why you are closing it (optional)"
                      maxLength={500}
                      value={deactivationNote}
                      onChange={(e) => setDeactivationNote(e.target.value)}
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      className="mt-3"
                      loading={savingAccount}
                      onClick={() => void handleDeactivate()}
                    >
                      Close my account
                    </Button>
                  </div>
                )}

                <div className="flex flex-wrap gap-3">
                  <Button variant="ghost" icon={<LogOut className="w-4 h-4" />} onClick={() => setConfirmLogout(true)}>
                    Log out
                  </Button>
                  <Button variant="danger" icon={<Trash2 className="w-4 h-4" />} onClick={() => setConfirmDelete(true)}>
                    Delete my account permanently
                  </Button>
                </div>

                {profile.deletion_requested_at && (
                  <p className="text-xs text-[var(--text-secondary)] mt-3">
                    Deletion was requested on{" "}
                    {new Date(profile.deletion_requested_at).toLocaleDateString()}
                    {profile.deletion_scheduled_for &&
                      ` and the account is due to be removed on ${new Date(profile.deletion_scheduled_for).toLocaleDateString()}`}
                    . Until then it works as usual.
                  </p>
                )}
              </div>
            </div>
          )}

          {section === "privacy" && (
            <div className="card p-6 space-y-5">
              <h2 className="font-bold text-lg text-[var(--text-primary)]">Privacy & security</h2>

              <div>
                <h3 className="font-semibold text-[var(--text-primary)]">Who can reach you</h3>
                <SettingSelect
                  label="Who can send you messages"
                  description="Nobody can write to you unless you allow it."
                  value={audience.who_can_message}
                  onChange={(v) => setAudience((p) => ({ ...p, who_can_message: v as Audience["who_can_message"] }))}
                  options={[
                    { value: "everyone", label: "Everyone on CONNEXA" },
                    { value: "friends", label: "My friends" },
                    { value: "only_me", label: "Nobody but me" },
                  ]}
                />
                <SettingSelect
                  label="Who can follow you"
                  description="Requests from strangers still have to be accepted."
                  value={audience.who_can_follow}
                  onChange={(v) => setAudience((p) => ({ ...p, who_can_follow: v as Audience["who_can_follow"] }))}
                  options={[
                    { value: "everyone", label: "Everyone" },
                    { value: "friends", label: "My friends" },
                    { value: "nobody", label: "Nobody" },
                  ]}
                />
              </div>

              <div className="border-t pt-4" style={{ borderColor: "var(--border)" }}>
                <h3 className="font-semibold text-[var(--text-primary)]">How people may interact with you</h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5 mb-3">
                  Each of these is checked by the database itself, so a setting here is not just a
                  label on the page.
                </p>
                <SettingSelect
                  label="Who can tag you in a post"
                  description="When somebody puts your name on a picture or a post."
                  value={audience.tagging_permission}
                  onChange={(v) => setAudience((p) => ({ ...p, tagging_permission: v as Audience["tagging_permission"] }))}
                  options={[
                    { value: "everyone", label: "Everyone" },
                    { value: "friends", label: "My friends" },
                    { value: "nobody", label: "Nobody" },
                  ]}
                />
                <SettingSelect
                  label="Who can mention you"
                  description="When somebody writes your name in a post or a comment."
                  value={audience.mention_permission}
                  onChange={(v) => setAudience((p) => ({ ...p, mention_permission: v as Audience["mention_permission"] }))}
                  options={[
                    { value: "everyone", label: "Everyone" },
                    { value: "friends", label: "My friends" },
                    { value: "nobody", label: "Nobody" },
                  ]}
                />
                <SettingSelect
                  label="Who can send you a friend request"
                  description="A request from somebody you have no mutual friend with is held for you to approve."
                  value={audience.friend_request_permission}
                  onChange={(v) => setAudience((p) => ({ ...p, friend_request_permission: v as Audience["friend_request_permission"] }))}
                  options={[
                    { value: "everyone", label: "Everyone" },
                    { value: "friends_of_friends", label: "Friends of my friends" },
                  ]}
                />
                <SettingSelect
                  label="Who can call you"
                  description="Voice and video calls. Calls are the one thing CONNEXA cannot deliver on its own — an SFU account is still needed."
                  value={audience.call_permission}
                  onChange={(v) => setAudience((p) => ({ ...p, call_permission: v as Audience["call_permission"] }))}
                  options={[
                    { value: "everyone", label: "Everyone" },
                    { value: "friends", label: "My friends" },
                    { value: "following", label: "People I follow" },
                    { value: "nobody", label: "Nobody" },
                  ]}
                />
              </div>

              <div className="border-t pt-4" style={{ borderColor: "var(--border)" }}>
                <h3 className="font-semibold text-[var(--text-primary)]">Online status and read receipts</h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5 mb-3">
                  What other people are told about your activity in the chat.
                </p>
                <div className="divide-y" style={{ borderColor: "var(--border)" }}>
                  <Toggle
                    label="Show when I am online"
                    description="Your chats show a green dot while you are signed in."
                    on={audience.show_online}
                    onChange={(v) => setAudience((p) => ({ ...p, show_online: v }))}
                  />
                  <Toggle
                    label="Show when I was last seen"
                    description="Your last-seen time appears under your name in a chat."
                    on={audience.show_last_seen}
                    onChange={(v) => setAudience((p) => ({ ...p, show_last_seen: v }))}
                  />
                  <Toggle
                    label="Show that I have read a message"
                    description="Your side of the chat shows the two blue ticks when you open a message."
                    on={audience.show_read_receipts}
                    onChange={(v) => setAudience((p) => ({ ...p, show_read_receipts: v }))}
                  />
                </div>
              </div>

              <div className="border-t pt-4" style={{ borderColor: "var(--border)" }}>
                <h3 className="font-semibold text-[var(--text-primary)]">Security</h3>
                <div className="flex flex-wrap items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--text-primary)]">Login sessions</p>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      Sign out everywhere except this device.
                    </p>
                  </div>
                  <Button variant="secondary" size="sm" loading={busySessions} onClick={() => void signOutOtherDevices()}>
                    Sign out other devices
                  </Button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--text-primary)]">Password</p>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      Change it from the Account section.
                    </p>
                  </div>
                  <button type="button" onClick={() => setSection("account")} className="btn-ghost text-sm">
                    Go to Account
                  </button>
                </div>
              </div>

              <div className="border-t pt-4" style={{ borderColor: "var(--border)" }}>
                <h3 className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <Shield className="w-4 h-4" /> Blocking and restrictions
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5 mb-3">
                  People you block cannot find you, message you or comment on your posts.
                </p>
                {blocked.length === 0 ? (
                  <p className="text-sm text-[var(--text-secondary)]">You haven&apos;t blocked anyone.</p>
                ) : (
                  <div className="space-y-3">
                    {blocked.map((b) => (
                      <div key={b.id} className="flex items-center gap-3 p-3 bg-[var(--bg)] rounded-xl">
                        <Avatar src={b.blocked.avatar_url} name={b.blocked.display_name} gender={b.blocked.gender} size={40} userId={b.blocked.id} username={b.blocked.username} />
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-sm truncate">{b.blocked.display_name}</p>
                          <p className="text-xs text-[var(--text-secondary)]">@{b.blocked.username}</p>
                        </div>
                        <Button size="sm" variant="ghost" onClick={() => handleUnblock(b.blocked_id)}>Unblock</Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="border-t pt-4" style={{ borderColor: "var(--border)" }}>
                <Toggle
                  label="Keep my profile visits private"
                  description="PRO analytics counts how many people open a profile, never who they are. Switch this off and your own visits stop being counted for anybody else."
                  on={hideVisits}
                  disabled={savingVisits}
                  onChange={async (next) => {
                    setSavingVisits(true);
                    const result = await setVisitActivityHidden(next);
                    setSavingVisits(false);
                    if ("error" in result) { toast.error(result.error); return; }
                    setHideVisits(next);
                    toast.success(next ? "Your visits are no longer counted." : "Your visits count again.");
                  }}
                />
              </div>
            </div>
          )}

          {section === "audience" && (
            <div className="card p-6 space-y-5">
              <h2 className="font-bold text-lg text-[var(--text-primary)]">Audience & visibility</h2>
              <p className="text-sm text-[var(--text-secondary)]">
                Who sees what you publish. Every one of these is saved to your account.
              </p>

              <SettingSelect
                label="Default post visibility"
                description="New posts start with this audience. You can still change it per post."
                value={prefs.default_post_visibility}
                onChange={(v) => setPrefs((p) => ({ ...p, default_post_visibility: v as Prefs["default_post_visibility"] }))}
                options={[
                  { value: "public", label: "Public — anyone can see my posts" },
                  { value: "friends", label: "Friends only" },
                  { value: "only_me", label: "Only me" },
                ]}
              />

              <SettingSelect
                label="Story audience"
                description="Who may watch your stories."
                value={audience.story_audience}
                onChange={(v) => setAudience((p) => ({ ...p, story_audience: v as Audience["story_audience"] }))}
                options={[
                  { value: "public", label: "Anyone on CONNEXA" },
                  { value: "friends", label: "My friends only" },
                ]}
              />

              <SettingSelect
                label="Profile visibility"
                description="Who can open your profile and see your details."
                value={audience.profile_visibility}
                onChange={(v) => setAudience((p) => ({ ...p, profile_visibility: v as Audience["profile_visibility"] }))}
                options={[
                  { value: "public", label: "Public" },
                  { value: "friends", label: "Friends only" },
                  { value: "private", label: "Private" },
                ]}
              />

              <SettingSelect
                label="Followers and friends visibility"
                description="Who sees the people and the numbers on your profile."
                value={audience.followers_visibility}
                onChange={(v) => setAudience((p) => ({ ...p, followers_visibility: v as Audience["followers_visibility"] }))}
                options={[
                  { value: "public", label: "Anyone" },
                  { value: "friends", label: "My friends" },
                  { value: "only_me", label: "Nobody but me" },
                ]}
              />

              <SettingSelect
                label="Search visibility"
                description="Whether you turn up when somebody searches for your name."
                value={audience.search_visibility}
                onChange={(v) => setAudience((p) => ({ ...p, search_visibility: v as Audience["search_visibility"] }))}
                options={[
                  { value: "public", label: "Anyone can find me" },
                  { value: "friends", label: "Only my friends can find me" },
                  { value: "nobody", label: "Nobody can find me" },
                ]}
              />

              <div className="flex flex-wrap gap-3">
                <Button onClick={() => void saveAudience()} loading={savingAudience}>Save audience</Button>
                <Button
                  variant="ghost"
                  onClick={() => void savePrefs(["default_post_visibility"], "Default post visibility saved.")}
                  loading={savingPrefs}
                >
                  Save default post visibility
                </Button>
              </div>
            </div>
          )}

          {section === "notifications" && (
            <div className="card p-6 space-y-5">
              <h2 className="font-bold text-lg text-[var(--text-primary)]">Notifications</h2>
              <p className="text-sm text-[var(--text-secondary)]">
                Choose what CONNEXA tells you about. Everything here is saved to your account.
              </p>

              <div className="divide-y" style={{ borderColor: "var(--border)" }}>
                <Toggle
                  label="Push notifications on this device"
                  description="Your browser will ask permission before anything is shown."
                  on={prefs.notify_push}
                  onChange={(v) => void togglePush(v)}
                />
                <Toggle
                  label="Messages"
                  description="A new message in any chat."
                  on={prefs.notify_messages}
                  onChange={(v) => setPrefs((p) => ({ ...p, notify_messages: v }))}
                />
                <Toggle
                  label="Friend requests"
                  description="Somebody wants to connect."
                  on={prefs.notify_friend_requests}
                  onChange={(v) => setPrefs((p) => ({ ...p, notify_friend_requests: v }))}
                />
                <Toggle
                  label="Comments"
                  description="Somebody comments on a post of yours."
                  on={prefs.notify_comments}
                  onChange={(v) => setPrefs((p) => ({ ...p, notify_comments: v }))}
                />
                <Toggle
                  label="Reactions to my posts"
                  description="A reaction on your own post."
                  on={prefs.notify_reactions}
                  onChange={(v) => setPrefs((p) => ({ ...p, notify_reactions: v }))}
                />
                <Toggle
                  label="Follow notifications"
                  description="Somebody starts following you."
                  on={prefs.notify_follows}
                  onChange={(v) => setPrefs((p) => ({ ...p, notify_follows: v }))}
                />
                <Toggle
                  label="Page notifications"
                  description="A page you follow publishes something."
                  on={prefs.notify_pages}
                  onChange={(v) => setPrefs((p) => ({ ...p, notify_pages: v }))}
                />
                <Toggle
                  label="Group activity"
                  description="Something happens in a group you belong to."
                  on={prefs.notify_group_activity}
                  onChange={(v) => setPrefs((p) => ({ ...p, notify_group_activity: v }))}
                />
                <Toggle
                  label="Likes on my posts"
                  description="Somebody reacts to something you wrote."
                  on={prefs.notify_likes}
                  onChange={(v) => setPrefs((p) => ({ ...p, notify_likes: v }))}
                />
                <Toggle
                  label="Mentions"
                  description="Somebody writes your name in a post or a comment."
                  on={prefs.notify_mentions}
                  onChange={(v) => setPrefs((p) => ({ ...p, notify_mentions: v }))}
                />
                <Toggle
                  label="Tags"
                  description="Somebody puts your name on a picture or a post."
                  on={prefs.notify_tags}
                  onChange={(v) => setPrefs((p) => ({ ...p, notify_tags: v }))}
                />
                <Toggle
                  label="Marketplace"
                  description="Something happens to a listing you posted."
                  on={prefs.notify_marketplace}
                  onChange={(v) => setPrefs((p) => ({ ...p, notify_marketplace: v }))}
                />
                <Toggle
                  label="Message requests"
                  description="Somebody you do not know writes to you. These always arrive, even when messages are off."
                  on={prefs.notify_message_requests}
                  onChange={(v) => setPrefs((p) => ({ ...p, notify_message_requests: v }))}
                />
                <Toggle
                  label="Security and account alerts"
                  description="A sign-in on a new device, a password change or a request about your account. These cannot be switched off."
                  on={prefs.notify_security}
                  onChange={(v) => setPrefs((p) => ({ ...p, notify_security: v }))}
                />
              </div>

              <SettingSelect
                label="Who is allowed to notify me"
                description="Security alerts always come through, whatever you choose here."
                value={prefs.who_can_notify}
                onChange={(v) => setPrefs((p) => ({ ...p, who_can_notify: v as Prefs["who_can_notify"] }))}
                options={[
                  { value: "everyone", label: "Everyone on CONNEXA" },
                  { value: "friends", label: "My friends" },
                  { value: "following", label: "People I follow" },
                  { value: "nobody", label: "Nobody but me" },
                ]}
              />

              <Button
                onClick={() =>
                  void savePrefs([
                    "notify_push", "notify_messages", "notify_friend_requests",
                    "notify_comments", "notify_reactions", "notify_follows",
                    "notify_pages", "notify_group_activity", "notify_likes",
                    "notify_mentions", "notify_tags", "notify_marketplace",
                    "notify_security", "notify_message_requests", "who_can_notify",
                  ])
                }
                loading={savingPrefs}
              >
                Save notifications
              </Button>
            </div>
          )}

          {section === "appearance" && (
            <div className="card p-6 space-y-5">
              <h2 className="font-bold text-lg text-[var(--text-primary)]">Appearance & accessibility</h2>

              <div>
                <h3 className="font-semibold text-[var(--text-primary)]">Colour theme</h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5 mb-3">
                  Your choice is yours alone — nobody else on CONNEXA sees it.
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => setPrefs((p) => ({ ...p, color_theme: "follow_site" }))}
                    className={`card p-3 text-left transition-all ${
                      prefs.color_theme === "follow_site"
                        ? "ring-2 ring-brand-green-600"
                        : "hover:ring-1 hover:ring-[var(--border)]"
                    }`}
                  >
                    <span className="flex items-center gap-1.5 mb-2">
                      <span className="w-6 h-6 rounded-lg bg-[var(--border)]" />
                      <span className="w-6 h-6 rounded-lg bg-[var(--brand-gold)]" />
                    </span>
                    <span className="text-sm font-semibold text-[var(--text-primary)]">Site default</span>
                    <span className="block text-xs text-[var(--text-secondary)] mt-0.5">
                      Follow whatever the site is set to.
                    </span>
                  </button>

                  {palettes.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setPrefs((p) => ({ ...p, color_theme: t.key }))}
                      className={`card p-3 text-left transition-all ${
                        prefs.color_theme === t.key
                          ? "ring-2 ring-brand-green-600"
                          : "hover:ring-1 hover:ring-[var(--border)]"
                      }`}
                    >
                      <span className="flex items-center gap-1.5 mb-2">
                        <span className="w-6 h-6 rounded-lg" style={{ backgroundColor: t.a }} />
                        <span className="w-6 h-6 rounded-lg" style={{ backgroundColor: t.b }} />
                      </span>
                      <span className="text-sm font-semibold text-[var(--text-primary)]">{t.label}</span>
                      <span className="block text-xs text-[var(--text-secondary)] mt-0.5">{t.description}</span>
                    </button>
                  ))}
                </div>

                {palettes.length === 0 && (
                  <p className="text-xs text-[var(--text-secondary)] mt-2">
                    The admin has not opened any colour theme to readers yet.
                  </p>
                )}
              </div>

              <div className="border-t pt-4" style={{ borderColor: "var(--border)" }}>
                <h3 className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <Monitor className="w-4 h-4" /> Light and dark
                </h3>
                <div className="flex gap-2 mt-3">
                  {(["light", "dark", "system"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => { setPrefs((p) => ({ ...p, theme: m })); setTheme(m); }}
                      className={`px-4 py-2 rounded-xl text-sm font-medium capitalize transition-colors ${
                        prefs.theme === m
                          ? "bg-[rgb(var(--a-800))] text-white"
                          : "bg-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-[var(--text-secondary)] mt-2">
                  The sun and moon in the header switches this straight away.
                </p>
              </div>

              <div className="border-t pt-4" style={{ borderColor: "var(--border)" }}>
                <h3 className="font-semibold text-[var(--text-primary)]">Accessibility</h3>
                <Toggle
                  label="Reduce motion"
                  description="Calms the sliding and fading effects across the site."
                  on={prefs.reduce_motion}
                  onChange={(v) => setPrefs((p) => ({ ...p, reduce_motion: v }))}
                />
                <Toggle
                  label="Higher contrast"
                  description="Stronger borders and text against the background."
                  on={prefs.high_contrast}
                  onChange={(v) => setPrefs((p) => ({ ...p, high_contrast: v }))}
                />
                <SettingSelect
                  label="Text size"
                  description="How much room the text takes on the page."
                  value={prefs.density}
                  onChange={(v) => setPrefs((p) => ({ ...p, density: v as Prefs["density"] }))}
                  options={[
                    { value: "comfortable", label: "Comfortable" },
                    { value: "compact", label: "Compact" },
                  ]}
                />
              </div>

              <div className="border-t pt-4" style={{ borderColor: "var(--border)" }}>
                <h3 className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <Database className="w-4 h-4" /> Data Saver
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5 mb-3">
                  For a metered connection or an old phone. Pictures arrive smaller, videos wait
                  for you to press play, and the feed looks for new posts less often. Turn it off
                  whenever you like.
                </p>
                <Toggle
                  label="Data Saver"
                  description="On: smaller pictures, no automatic video playback, fewer background requests. Off: everything loads at full size straight away."
                  on={prefs.data_saver}
                  onChange={(v) => setPrefs((p) => ({ ...p, data_saver: v }))}
                />
              </div>

              <Button
                onClick={() =>
                  void savePrefs(
                    ["color_theme", "theme", "reduce_motion", "high_contrast", "density", "data_saver"],
                    "Appearance saved."
                  )
                }
                loading={savingPrefs}
              >
                Save appearance
              </Button>
            </div>
          )}

          {section === "additional" && (
            <div className="card p-6 space-y-5">
              <h2 className="font-bold text-lg text-[var(--text-primary)]">Additional settings</h2>

              <div>
                <h3 className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <Languages className="w-4 h-4" /> Language and region
                </h3>
                <SettingSelect
                  label="Language"
                  description="The language CONNEXA shows you first."
                  value={prefs.language}
                  onChange={(v) => setPrefs((p) => ({ ...p, language: v }))}
                  options={[
                    { value: "en", label: "English" },
                    { value: "fr", label: "Français" },
                    { value: "es", label: "Español" },
                    { value: "pt", label: "Português" },
                  ]}
                />
                <div className="py-2">
                  <label className="label" htmlFor="set-region">Regional preferences</label>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5 mb-2">
                    Used for the places and times shown next to your posts.
                  </p>
                  <input
                    id="set-region"
                    className="input"
                    placeholder="Nigeria"
                    value={prefs.region}
                    onChange={(e) => setPrefs((p) => ({ ...p, region: e.target.value }))}
                  />
                </div>
              </div>

              <div className="border-t pt-4" style={{ borderColor: "var(--border)" }}>
                <h3 className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <Globe className="w-4 h-4" /> Connected accounts
                </h3>
                <div className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--text-primary)]">Email and password</p>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      This is how you sign in. It is the only way to sign in to your account today.
                    </p>
                  </div>
                  <span className="badge-muted flex-shrink-0">Connected</span>
                </div>
              </div>

              <div className="border-t pt-4" style={{ borderColor: "var(--border)" }}>
                <h3 className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <Database className="w-4 h-4" /> Data and account
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5 mb-3">
                  Your posts, messages and stories stay on CONNEXA until you ask for the account to
                  be closed. Closing it removes your data after the review period.
                </p>
                <div className="flex flex-wrap gap-3">
                  <Button variant="secondary" onClick={() => setConfirmDelete(true)}>
                    Request account deletion
                  </Button>
                  <Button variant="ghost" icon={<LogOut className="w-4 h-4" />} onClick={() => setConfirmLogout(true)}>
                    Log out
                  </Button>
                </div>
              </div>

              <Button
                onClick={() => void savePrefs(["language", "region"], "Language and region saved.")}
                loading={savingPrefs}
              >
                Save language and region
              </Button>
            </div>
          )}

          {section === "terms" && renderContent("terms", "Terms of Service")}
          {section === "rules" && renderContent("rules", "Community Rules")}
          {section === "privacy_policy" && renderContent("privacy", "Privacy Policy")}
          {section === "about" && renderContent("about", "About CONNEXA")}
          {section === "credits" && renderContent("credits", "Credits")}
        </div>
      </div>

      <ConfirmDialog
        open={confirmLogout}
        onClose={() => setConfirmLogout(false)}
        onConfirm={handleLogout}
        title="Log out"
        message="Are you sure you want to log out?"
        confirmLabel="Yes, Log Out"
        danger
      />

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={handleDeleteAccount}
        title="Delete your account"
        message="This records a request to remove your account and everything on it. You keep using CONNEXA for 30 days, and an administrator removes the account at the end of that time."
        confirmLabel="Yes, request deletion"
        danger
        loading={deletingAccount}
      />
    </div>
  );
}
