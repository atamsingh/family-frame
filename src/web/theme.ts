import "@fontsource-variable/atkinson-hyperlegible-next/index.css";
import "@fontsource-variable/bricolage-grotesque/index.css";
import "@fontsource-variable/fredoka/index.css";
import "@fontsource/patrick-hand/latin-400.css";
import "@fontsource/cabin-sketch/latin-700.css";
import { useEffect, useState } from "preact/hooks";
import { DEFAULT_THEME, type Look, themeById } from "../themes.ts";

const KEY = "family-frame.theme";
let dark = false;
const watchers = new Set<() => void>();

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
export const wearLast = () => wear(themeById(localStorage.getItem(KEY) ?? DEFAULT_THEME).look(new Date().getHours()));

/** Wears the theme, and changes with the hour for themes that do. */
export function useTheme(id: string | undefined): Look | undefined {
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    const timer = setInterval(() => setHour(new Date().getHours()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const look = id === undefined ? undefined : themeById(id).look(hour);
  useEffect(() => {
    if (!look) return;
    localStorage.setItem(KEY, id!);
    wear(look);
  }, [id, look]);
  return look;
}
