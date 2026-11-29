import { createClient } from "@/lib/supabase/server";
import type { SiteContent, ColorTheme } from "@/lib/supabase/types";
import { THEME_KEYS, isColorTheme, parseAvailableThemes } from "@/lib/themes";

/**
 * The palette the whole site wears.
 *
 * A reader who picked a palette of their own keeps it: the choice is theirs,
 * and it never changes what anybody else sees.
 */
export async function getGlobalTheme(): Promise<string> {
  const supabase = await createClient();
  const { data } = await supabase.from("site_settings").select("value").eq("key", "global_theme").maybeSingle();
  return data?.value && isColorTheme(data.value) && data.value !== "follow_site" ? data.value : "connexa";
}

/**
 * The palettes the admin has opened to readers, and the site default.
 *
 * Both live in the same key/value table, so they are read together.
 */
export async function getThemeSettings(): Promise<{ global: string; available: string[] }> {
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("site_settings")
      .select("key, value")
      .in("key", ["global_theme", "available_themes"]);

    const map = new Map((data || []).map((row) => [row.key as string, row.value as string]));

    const raw = map.get("global_theme");
    const global = raw && isColorTheme(raw) && raw !== "follow_site" ? raw : "connexa";

    return { global, available: parseAvailableThemes(map.get("available_themes")) };
  } catch {
    return { global: "connexa", available: [...THEME_KEYS] };
  }
}

/**
 * The palette this request should wear.
 *
 * The reader's own choice comes first, and only when the admin still offers
 * that palette. Otherwise the site default is used — the default that every
 * reader without a personal choice sees.
 */
export async function getEffectiveTheme(): Promise<string> {
  try {
    const supabase = await createClient();

    const { data: settings } = await supabase
      .from("site_settings")
      .select("key, value")
      .in("key", ["global_theme", "available_themes"]);

    const map = new Map((settings || []).map((row) => [row.key as string, row.value as string]));

    const rawGlobal = map.get("global_theme");
    const global = rawGlobal && isColorTheme(rawGlobal) && rawGlobal !== "follow_site" ? rawGlobal : "connexa";

    const available = parseAvailableThemes(map.get("available_themes"));

    // Nobody signed in: the site default is the answer, and no session is
    // asked for.
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session?.user?.id) return global;

    const { data: userData } = await supabase.auth.getUser();
    const userId = userData.user?.id;
    if (!userId) return global;

    const { data: prefs } = await supabase
      .from("user_preferences")
      .select("color_theme")
      .eq("user_id", userId)
      .maybeSingle();

    const mine = prefs?.color_theme as ColorTheme | null | undefined;
    if (mine && mine !== "follow_site" && available.includes(mine)) return mine;

    return global;
  } catch {
    return "connexa";
  }
}

export async function getSiteContentMap(): Promise<Record<string, SiteContent>> {
  try {
    const supabase = await createClient();
    const { data } = await supabase.from("site_content").select("*");
    const map: Record<string, SiteContent> = {};
    (data || []).forEach((c) => { map[c.key] = c; });
    return map;
  } catch {
    return {};
  }
}
