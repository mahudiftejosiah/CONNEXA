"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { isValidImageType, MAX_IMAGE_SIZE } from "@/lib/utils";
import { placeLine, resolvePlace } from "@/lib/geo";
import type { ColorTheme } from "@/lib/supabase/types";
import { THEME_KEYS } from "@/lib/themes";

export async function updateProfile(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  const displayName = (formData.get("display_name") as string)?.trim();
  const username = (formData.get("username") as string)?.trim().toLowerCase();
  const bio = (formData.get("bio") as string)?.trim();
  const website = (formData.get("website") as string)?.trim();
  const interestsRaw = (formData.get("interests") as string)?.trim();
  const profileVisibility = formData.get("profile_visibility") as string;
  const sendsGender = formData.has("gender");
  const genderRaw = ((formData.get("gender") as string) || "").trim().toLowerCase();
  const gender = genderRaw === "male" || genderRaw === "female" || genderRaw === "other" ? genderRaw : null;
  const sendsOnboardingDone = formData.get("onboarding_done") === "true";

  if (!displayName || displayName.length < 2) return { error: "Display name must be at least 2 characters." };
  if (!username || !/^[a-z0-9_]{3,30}$/.test(username)) return { error: "Username must be 3–30 chars: letters, numbers, underscore." };

  // Check username uniqueness
  const { data: taken } = await supabase.from("profiles")
    .select("id").eq("username", username).neq("id", user.id).single();
  if (taken) return { error: "Username is already taken." };

  const interests = interestsRaw ? interestsRaw.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20) : [];

  // Only a form that carries the picker writes the location, so a caller that
  // knows nothing about places cannot blank one out by omission.
  const sendsPlace = formData.has("country_code");
  const countryCode = ((formData.get("country_code") as string) || "").trim().toUpperCase();
  let place: ReturnType<typeof resolvePlace> = null;
  if (sendsPlace && countryCode) {
    place = resolvePlace({
      country_code: countryCode,
      state_code: ((formData.get("state_code") as string) || "").trim(),
      city: ((formData.get("city") as string) || "").trim(),
    });
    if (!place) return { error: "That place is not in the world list CONNEXA uses. Choose a country from the dropdown." };
  }

  // Migration 026 adds the place columns. Asking for them before that update
  // has been run would fail the whole statement and cost the person their
  // other profile edits, so the columns are checked for first.
  const placeColumns = !sendsPlace
    || !(await supabase.from("profiles").select("country_code").eq("id", user.id).limit(1)).error;

  // Migration 038 adds the gender column. Writing it before that paste has
  // been run would fail the whole statement and cost the person their other
  // profile edits, so the column is checked for first.
  const genderColumns = !sendsGender
    || !(await supabase.from("profiles").select("gender").eq("id", user.id).limit(1)).error;

  await supabase.from("profiles").update({
    display_name: displayName,
    username,
    bio: bio || null,
    website: website || null,
    interests,
    profile_visibility: (profileVisibility || "public") as "public" | "friends" | "private",
    ...(sendsGender && genderColumns ? { gender } : {}),
    ...(sendsOnboardingDone ? { onboarding_done: true } : {}),
    ...(sendsPlace && placeColumns
      ? place
        ? {
            region: place.region,
            country: place.country,
            country_code: place.country_code,
            state: place.state,
            city: place.city,
            location: placeLine(place) || null,
          }
        : { region: null, country: null, country_code: null, state: null, city: null, location: null }
      : {}),
  }).eq("id", user.id);

  revalidatePath(`/profile/${username}`);
  revalidatePath("/settings");
  if (sendsPlace && !placeColumns) {
    return { error: "Your profile saved. The location still needs a one-time database update (migration 026) before CONNEXA can store it." };
  }
  if (sendsGender && !genderColumns) {
    return { error: "Your profile saved. The gender still needs a one-time database update (migration 038) before CONNEXA can store it." };
  }
  return { success: true, username };
}

export async function uploadAvatar(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  const file = formData.get("avatar") as File;
  if (!file || !file.size) return { error: "No file provided." };
  if (!isValidImageType(file.type)) return { error: "Only JPEG, PNG, or WebP images allowed." };
  if (file.size > MAX_IMAGE_SIZE) return { error: "Image must be under 10 MB." };

  const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
  const path = `${user.id}/avatar_${Date.now()}.${ext}`;

  const { error } = await supabase.storage.from("avatars").upload(path, file, { upsert: true });
  if (error) return { error: "Upload failed." };

  const { data } = supabase.storage.from("avatars").getPublicUrl(path);
  await supabase.from("profiles").update({ avatar_url: data.publicUrl }).eq("id", user.id);

  revalidatePath("/settings");
  revalidatePath("/profile");
  return { url: data.publicUrl };
}

export async function uploadCover(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  const file = formData.get("cover") as File;
  if (!file || !file.size) return { error: "No file provided." };
  if (!isValidImageType(file.type)) return { error: "Only JPEG, PNG, or WebP images allowed." };
  if (file.size > MAX_IMAGE_SIZE) return { error: "Image must be under 10 MB." };

  const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
  const path = `${user.id}/cover_${Date.now()}.${ext}`;

  const { error } = await supabase.storage.from("covers").upload(path, file, { upsert: true });
  if (error) return { error: "Upload failed." };

  const { data } = supabase.storage.from("covers").getPublicUrl(path);
  await supabase.from("profiles").update({ cover_url: data.publicUrl }).eq("id", user.id);

  revalidatePath("/settings");
  revalidatePath("/profile");
  return { url: data.publicUrl };
}

/**
 * Saves the reader's own preferences.
 *
 * Only the fields the form actually carries are written. A page with several
 * sections, each with its own save button, must not have one section's save
 * wipe the other's settings — and the colour theme must survive every save.
 */
export async function updatePreferences(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  const bool = (key: string) => formData.get(key) === "true";
  const patch: Record<string, unknown> = {};

  if (formData.has("notify_friend_requests")) patch.notify_friend_requests = bool("notify_friend_requests");
  if (formData.has("notify_reactions")) patch.notify_reactions = bool("notify_reactions");
  if (formData.has("notify_comments")) patch.notify_comments = bool("notify_comments");
  if (formData.has("notify_messages")) patch.notify_messages = bool("notify_messages");
  if (formData.has("notify_group_activity")) patch.notify_group_activity = bool("notify_group_activity");
  if (formData.has("notify_push")) patch.notify_push = bool("notify_push");
  if (formData.has("notify_follows")) patch.notify_follows = bool("notify_follows");
  if (formData.has("notify_pages")) patch.notify_pages = bool("notify_pages");

  // Migration 044 adds the finer-grained notification categories.
  if (formData.has("notify_likes")) patch.notify_likes = bool("notify_likes");
  if (formData.has("notify_mentions")) patch.notify_mentions = bool("notify_mentions");
  if (formData.has("notify_tags")) patch.notify_tags = bool("notify_tags");
  if (formData.has("notify_marketplace")) patch.notify_marketplace = bool("notify_marketplace");
  if (formData.has("notify_security")) patch.notify_security = bool("notify_security");
  if (formData.has("notify_message_requests")) patch.notify_message_requests = bool("notify_message_requests");
  if (formData.has("data_saver")) patch.data_saver = bool("data_saver");
  if (formData.has("who_can_notify")) {
    const value = String(formData.get("who_can_notify"));
    if (value === "everyone" || value === "friends" || value === "following" || value === "nobody") {
      patch.who_can_notify = value;
    }
  }

  if (formData.has("theme")) {
    const theme = String(formData.get("theme"));
    if (theme === "light" || theme === "dark" || theme === "system") patch.theme = theme;
  }

  if (formData.has("color_theme")) {
    const theme = String(formData.get("color_theme"));
    if (theme === "follow_site" || THEME_KEYS.includes(theme as ColorTheme)) {
      patch.color_theme = theme;
    }
  }

  if (formData.has("default_post_visibility")) {
    const value = String(formData.get("default_post_visibility"));
    if (value === "public" || value === "friends" || value === "only_me") {
      patch.default_post_visibility = value;
    }
  }

  if (formData.has("reduce_motion")) patch.reduce_motion = bool("reduce_motion");
  if (formData.has("high_contrast")) patch.high_contrast = bool("high_contrast");
  if (formData.has("density")) {
    const value = String(formData.get("density"));
    if (value === "comfortable" || value === "compact") patch.density = value;
  }
  if (formData.has("language")) patch.language = String(formData.get("language")).slice(0, 10);
  if (formData.has("region")) patch.region = String(formData.get("region")).slice(0, 80);

  if (Object.keys(patch).length === 0) return { success: true };

  // The notification and accessibility columns arrive with migration 043.
  // Before that paste the upsert would fail on the missing column and cost
  // the reader the rest of their settings as well, so those columns are
  // checked for first and left out when they are not there yet.
  const NEW_COLUMNS = [
    "notify_push",
    "notify_follows",
    "notify_pages",
    "reduce_motion",
    "high_contrast",
    "density",
    "language",
    "region",
  ];

  // Migration 044 adds the finer-grained categories and Data Saver.
  const NEW_COLUMNS_044 = [
    "notify_likes",
    "notify_mentions",
    "notify_tags",
    "notify_marketplace",
    "notify_security",
    "notify_message_requests",
    "who_can_notify",
    "data_saver",
  ];

  const { error: probe } = await supabase
    .from("user_preferences")
    .select("notify_push, reduce_motion")
    .eq("user_id", user.id)
    .limit(1);

  const { error: probe044 } = await supabase
    .from("user_preferences")
    .select("notify_likes, data_saver")
    .eq("user_id", user.id)
    .limit(1);

  const missing = probe ? NEW_COLUMNS.filter((c) => c in patch) : [];
  const missing044 = probe044 ? NEW_COLUMNS_044.filter((c) => c in patch) : [];
  for (const c of missing) delete patch[c];
  for (const c of missing044) delete patch[c];

  if (Object.keys(patch).length === 0) {
    return {
      error:
        "Those settings need a one-time database update (migration 043" +
        (missing044.length > 0 ? " and 044" : "") +
        ") before CONNEXA can store them.",
    };
  }

  const { error } = await supabase
    .from("user_preferences")
    .upsert({ user_id: user.id, ...patch }, { onConflict: "user_id" });

  if (error) return { error: error.message };

  revalidatePath("/settings");
  if (missing.length > 0 || missing044.length > 0) {
    const need = [
      missing.length > 0 ? "043" : null,
      missing044.length > 0 ? "044" : null,
    ].filter(Boolean).join(" and ");
    return {
      success: true,
      warning:
        "Your other settings were saved. Some of these need a one-time database update (migration " +
        need +
        ") before CONNEXA can store them.",
    };
  }
  return { success: true };
}

/**
 * Saves who may see the reader's posts and messages.
 *
 * These columns arrive with migration 043. Before that paste the statement
 * would fail and cost the reader the rest of their settings, so the columns
 * are checked for first.
 */
export async function updatePrivacySettings(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  // The columns that arrive with migration 043.
  const allowed: Record<string, string[]> = {
    who_can_message: ["everyone", "friends", "only_me"],
    who_can_follow: ["everyone", "friends", "nobody"],
    story_audience: ["public", "friends"],
    followers_visibility: ["public", "friends", "only_me"],
    search_visibility: ["public", "friends", "nobody"],
    profile_visibility: ["public", "friends", "private"],
  };

  // Migration 044 adds the interaction controls and the three visibility
  // switches. They are kept apart from the 043 columns so that one missing
  // paste cannot silently swallow the other set.
  const allowed044: Record<string, string[]> = {
    tagging_permission: ["everyone", "friends", "nobody"],
    mention_permission: ["everyone", "friends", "nobody"],
    friend_request_permission: ["everyone", "friends_of_friends"],
    call_permission: ["everyone", "friends", "following", "nobody"],
  };
  const switches044 = ["show_online", "show_last_seen", "show_read_receipts"];

  const patch: Record<string, string | boolean> = {};
  for (const [key, values] of Object.entries(allowed)) {
    if (!formData.has(key)) continue;
    const value = String(formData.get(key));
    if (values.includes(value)) patch[key] = value;
  }
  for (const [key, values] of Object.entries(allowed044)) {
    if (!formData.has(key)) continue;
    const value = String(formData.get(key));
    if (values.includes(value)) patch[key] = value;
  }
  for (const key of switches044) {
    if (!formData.has(key)) continue;
    patch[key] = formData.get(key) === "true";
  }

  if (Object.keys(patch).length === 0) return { success: true };

  const { error: probe } = await supabase
    .from("profiles")
    .select("who_can_message")
    .eq("id", user.id)
    .limit(1);

  const { error: probe044 } = await supabase
    .from("profiles")
    .select("show_online, tagging_permission")
    .eq("id", user.id)
    .limit(1);

  const keys043 = Object.keys(allowed);
  const keys044 = [...Object.keys(allowed044), ...switches044];

  const missing = probe ? keys043.filter((k) => k in patch) : [];
  const missing044 = probe044 ? keys044.filter((k) => k in patch) : [];
  for (const k of missing) delete patch[k];
  for (const k of missing044) delete patch[k];

  if (Object.keys(patch).length === 0) {
    const need = [
      missing.length > 0 ? "043" : null,
      missing044.length > 0 ? "044" : null,
    ].filter(Boolean).join(" and ");
    return {
      error: `Your privacy settings need a one-time database update (migration ${need}) before CONNEXA can store them.`,
    };
  }

  const { error } = await supabase.from("profiles").update(patch).eq("id", user.id);
  if (error) return { error: error.message };

  revalidatePath("/settings");
  if (missing.length > 0 || missing044.length > 0) {
    const need = [
      missing.length > 0 ? "043" : null,
      missing044.length > 0 ? "044" : null,
    ].filter(Boolean).join(" and ");
    return {
      success: true,
      warning:
        "Your other privacy settings were saved. Some need a one-time database update (migration " +
        need +
        ") before CONNEXA can store them.",
    };
  }
  return { success: true };
}

/**
 * Saves the contact details on the account.
 *
 * The email address lives in the authentication system, so it is changed
 * there and Supabase sends the confirmation. The phone number is kept on the
 * profile; verifying it by text message needs the phone provider enabled on
 * the Supabase project, which is an account setting rather than a code
 * change.
 */
export async function updateAccountContact(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  const phone = (formData.get("phone") as string)?.trim() ?? "";
  const email = (formData.get("email") as string)?.trim() ?? "";

  if (phone && !/^[+0-9 ()-]{6,20}$/.test(phone)) {
    return { error: "That phone number does not look right." };
  }

  if (email && email !== user.email) {
    const { error } = await supabase.auth.updateUser({ email });
    if (error) return { error: error.message };
  }

  const { error: probe } = await supabase
    .from("profiles")
    .select("phone")
    .eq("id", user.id)
    .limit(1);

  if (!probe) {
    const { error } = await supabase
      .from("profiles")
      .update({ phone: phone || null })
      .eq("id", user.id);
    if (error) return { error: error.message };
  }

  revalidatePath("/settings");
  return { success: true, emailChanged: !!email && email !== user.email };
}

/**
 * Changes the account password.
 */
export async function changePassword(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  const password = (formData.get("password") as string) ?? "";
  const confirm = (formData.get("confirm_password") as string) ?? "";

  if (password.length < 8) return { error: "The password needs at least 8 characters." };
  if (password !== confirm) return { error: "The two passwords are not the same." };

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: error.message };

  revalidatePath("/settings");
  return { success: true };
}

export async function requestAccountDeletion() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  await supabase.from("moderation_actions").insert({
    admin_id: user.id,
    target_user_id: user.id,
    action: "deletion_requested",
    reason: "User requested account deletion",
  });

  // Client should call signOut() after receiving success
  return { success: true };
}

/**
 * Closes the account for a while, without losing anything.
 *
 * The profile keeps its posts, but the account is marked as closed so the
 * site stops showing it as an active member. Migration 044 owns the two
 * columns; before that paste there is nowhere to put the flag, so the
 * reader is told plainly instead of being shown a silent failure.
 */
export async function deactivateAccount(note?: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  const { error: probe } = await supabase
    .from("profiles")
    .select("deactivated_at")
    .eq("id", user.id)
    .limit(1);

  if (probe) {
    return { error: "Closing your account needs a one-time database update (migration 044) before CONNEXA can store it." };
  }

  const clean = (note ?? "").trim().slice(0, 500);
  const { error } = await supabase
    .from("profiles")
    .update({ deactivated_at: new Date().toISOString(), deactivation_note: clean || null })
    .eq("id", user.id);

  if (error) return { error: error.message };

  revalidatePath("/settings");
  revalidatePath("/feed");
  return { success: true };
}

/**
 * Opens the account again. Nothing was deleted, so this only clears the flag.
 */
export async function reactivateAccount() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  const { error: probe } = await supabase
    .from("profiles")
    .select("deactivated_at")
    .eq("id", user.id)
    .limit(1);

  if (probe) {
    return { error: "Reopening your account needs a one-time database update (migration 044) before CONNEXA can store it." };
  }

  const { error } = await supabase
    .from("profiles")
    .update({ deactivated_at: null, deactivation_note: null })
    .eq("id", user.id);

  if (error) return { error: error.message };

  revalidatePath("/settings");
  return { success: true };
}

/**
 * Asks for the account to be removed for good.
 *
 * The request is recorded on the profile with the day the account is due to
 * be removed, and the moderation log gets a row so an administrator can act
 * on it. Nothing is deleted here: the request is a request, and the owner
 * still has to run the removal.
 */
export async function requestPermanentDeletion() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized" };

  const { error: probe } = await supabase
    .from("profiles")
    .select("deletion_requested_at")
    .eq("id", user.id)
    .limit(1);

  if (probe) {
    return { error: "Permanent deletion needs a one-time database update (migration 044) before CONNEXA can record the request." };
  }

  const now = new Date();
  const scheduled = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  const { error } = await supabase
    .from("profiles")
    .update({
      deletion_requested_at: now.toISOString(),
      deletion_scheduled_for: scheduled.toISOString(),
    })
    .eq("id", user.id);

  if (error) return { error: error.message };

  await supabase.from("moderation_actions").insert({
    admin_id: user.id,
    target_user_id: user.id,
    action: "deletion_requested",
    reason: "User asked for the account to be removed permanently",
  });

  revalidatePath("/settings");
  return { success: true, scheduledFor: scheduled.toISOString() };
}
