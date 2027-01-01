import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { FrameState } from "../contract.ts";
import { frameOn } from "../screens.ts";
import { ApiError, api, goLive, refreshAll } from "./api.ts";
import { forgetRemoved } from "./saved.ts";
import { sameThemes, useFonts, useTheme } from "./theme.ts";
import { setFamily } from "./who.ts";

/**
 * The page's own size. Not innerWidth: a touch browser zooms out to fit anything too wide and then reports that wider
 * size, so after a rotation the wall would stay drawn for the old one.
 */
export function useScreen() {
  const measure = () => ({ w: document.documentElement.clientWidth, h: document.documentElement.clientHeight });
  const [screen, setScreen] = useState(measure);
  useEffect(() => {
    const watch = new ResizeObserver(() => setScreen(measure()));
    watch.observe(document.documentElement);
    return () => watch.disconnect();
  }, []);
  return screen;
}

/**
 * Everything about the frame, kept up to date, and its theme on the page. With `at`, `frame` is as that screen shows it, and `all` is
 * the whole of it. Something that came in with a link can't change any of it.
 */
export function useFrame(onSignedOut: () => void, linked = false, at: string | null = null) {
  const [all, setFrame] = useState<FrameState | null>(null);
  const on = at ? all?.screens.find((s) => s.id === at) : undefined;
  const frame = useMemo(() => (all && on ? frameOn(all, on) : all), [all, on]);
  const [online, setOnline] = useState(true);
  useFonts(frame?.themes);
  const look = useTheme(frame);

  /** The time zone the views were drawn with. */
  const zone = useRef<string | null | undefined>(undefined);
  const load = useCallback(async () => {
    try {
      const now = await api<FrameState>("GET", "/api/frame");
      const moved = zone.current !== undefined && zone.current !== now.timezone;
      zone.current = now.timezone;
      if (setFamily(now.people) || moved) refreshAll();
      setFrame({ ...now, themes: sameThemes(now.themes) });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onSignedOut();
      else setOnline(false);
    }
  }, [onSignedOut]);

  useEffect(() => {
    void load();
    return goLive(load, setOnline);
  }, [load]);

  const installed = all?.modules.map((m) => m.id).join();
  useEffect(() => {
    if (installed !== undefined) void forgetRemoved(installed.split(",")).catch(() => {});
  }, [installed]);

  // A frame from before the family had a time zone gets this screen's.
  useEffect(() => {
    if (frame?.timezone === null && !linked) void api("PUT", "/api/timezone", { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, first: true }).catch(() => {});
  }, [frame?.timezone]);

  return { frame, all, on, online, look };
}
