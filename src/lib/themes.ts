import type { ColorTheme } from "@/lib/supabase/types";

export interface ThemeOption {
  key: ColorTheme;
  label: string;
  /** The main colour of the palette. */
  a: string;
  /** The accent colour of the palette. */
  b: string;
  description: string;
}

/**
 * Every palette CONNEXA ships with.
 *
 * This is the one list. The admin panel offers these, the reader picks one
 * of these in their appearance settings, and the server checks a saved choice
 * against this list — so a palette can never be offered in one place and
 * refused in another.
 */
export const THEME_CHOICES: ThemeOption[] = [
  {
    key: "connexa",
    label: "CONNEXA",
    a: "#12372A",
    b: "#D6B875",
    description: "Midnight green with champagne gold. The CONNEXA original.",
  },
  {
    key: "crimson",
    label: "Crimson",
    a: "#B1161C",
    b: "#F97066",
    description: "A deep red with a warm coral accent.",
  },
  {
    key: "ocean",
    label: "Ocean",
    a: "#03557A",
    b: "#67C3EC",
    description: "A deep sea blue with a bright sky accent.",
  },
  {
    key: "violet",
    label: "Violet",
    a: "#290776",
    b: "#B7A5F7",
    description: "A deep violet with a soft lilac accent.",
  },
  {
    key: "amber",
    label: "Amber",
    a: "#7A4103",
    b: "#F5C242",
    description: "A warm brown with a golden accent.",
  },
];

/** The palettes a reader may choose for themselves. */
export const PERSONAL_THEME_CHOICES = THEME_CHOICES;

/** The keys the database and the stylesheet know about. */
export const THEME_KEYS = THEME_CHOICES.map((t) => t.key);

/** True when the value names a palette CONNEXA ships with. */
export function isColorTheme(value: string | null | undefined): value is ColorTheme {
  return !!value && (value === "follow_site" || THEME_KEYS.includes(value as ColorTheme));
}

/** The name of a palette, for a label in the interface. */
export function themeLabel(key: string): string {
  return THEME_CHOICES.find((t) => t.key === key)?.label ?? "CONNEXA";
}

/**
 * Reads the list of palettes the admin has opened to the public.
 *
 * The setting is a comma separated list of palette keys. A list that is
 * missing, empty or unreadable leaves every palette available — a broken
 * setting must never take the colour off the site.
 */
export function parseAvailableThemes(value: string | null | undefined): string[] {
  if (!value) return [...THEME_KEYS];
  const wanted = value
    .split(",")
    .map((t) => t.trim())
    .filter((t) => THEME_KEYS.includes(t as ColorTheme));
  return wanted.length > 0 ? wanted : [...THEME_KEYS];
}
