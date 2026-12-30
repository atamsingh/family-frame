import "@fontsource-variable/atkinson-hyperlegible-next/index.css";
import "@fontsource-variable/bricolage-grotesque/index.css";
import "@fontsource-variable/fredoka/index.css";
import "@fontsource/patrick-hand/latin-400.css";
import "@fontsource/cabin-sketch/latin-700.css";
import { useEffect, useMemo, useState } from "preact/hooks";
import sky from "../../themes/sky/theme.json";
import type { FrameState, InstalledTheme } from "../contract.ts";
import { type Look, type Worn, dress, lookAt, parseTheme } from "../themes.ts";

const KEY = "family-frame.look";
let dark = false;
const watchers = new Set<() => void>();

const known = new Map<string, InstalledTheme>();
/** The same theme stays the same object each time the frame loads, so nothing is drawn again for no reason. */
export const sameThemes = (themes: InstalledTheme[]) =>
  themes.map((t) => {
    const key = `${t.id} ${t.hash}`;
    if (!known.has(key)) known.set(key, t);
    return known.get(key)!;
  });

/** The fonts of every theme on the frame. The browser only fetches the ones it draws with. */
export function useFonts(themes: InstalledTheme[] | undefined) {
  const css = themes?.flatMap((t) => t.fonts).map((f) => `@font-face{font-family:"${f.family}";font-weight:${f.weight};font-style:${f.style};font-display:swap;src:url("${f.url}") format("woff2")}`).join("\n") ?? "";
  useEffect(() => {
    if (!css) return;
    const style = Object.assign(document.createElement("style"), { textContent: css });
    document.head.append(style);
    return () => style.remove();
  }, [css]);
}

/** Puts a look on the whole page. Views get it too: CSS variables reach into their shadow roots. */
function wear(look: Look) {
  const root = document.documentElement;
  for (const [name, value] of Object.entries(look.vars)) root.style.setProperty(name, value);
  root.style.colorScheme = look.dark ? "dark" : "light";
  dark = look.dark;
  for (const handler of [...watchers]) {
    try {
      handler();
    } catch (e) {
      console.error("a module's onTheme handler:", e);
    }
  }
}

export const isDark = () => dark;
export function onTheme(handler: () => void) {
  watchers.add(handler);
  return () => void watchers.delete(handler);
}

/** Before the server has answered: what this screen wore last. */
export function wearLast() {
  try {
    wear(JSON.parse(localStorage.getItem(KEY)!));
  } catch {
    // Its pictures have an address only once someone is signed in.
    wear(lookAt(parseTheme(JSON.stringify(sky).replace(/url\([^)]*\)/g, "none")), new Date().getHours()));
  }
}

export function useHour() {
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    const timer = setInterval(() => setHour(new Date().getHours()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return hour;
}

/** Wears the frame's theme with people's changes, and changes with the hour for themes that do. */
export function useTheme(frame: FrameState | null): Worn | undefined {
  const hour = useHour();
  const themes = frame?.themes.map((t) => `${t.id} ${t.hash}`).join();
  const look = useMemo(() => frame?.themes.length ? dress(frame.themes, frame.theme, frame.style, hour) : undefined, [themes, frame?.theme, JSON.stringify(frame?.style), hour]);
  useEffect(() => {
    if (!look) return;
    localStorage.setItem(KEY, JSON.stringify(look));
    wear(look);
  }, [look]);
  return look;
}
