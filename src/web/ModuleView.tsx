import { useEffect, useRef, useState } from "preact/hooks";
import type { SettingValues, Size, ViewFrame } from "../contract.ts";
import type { Source } from "../layout.ts";
import { fillSettings, settingsOf } from "../settings.ts";
import { FACE_CSS } from "../people.ts";
import type { Look } from "../themes.ts";
import { Box } from "./Box.tsx";
import { api, onRefresh } from "./api.ts";
import { isDark, onTheme } from "./theme.ts";
import { face, family, pick, who } from "./who.ts";

interface Props {
  module: Source;
  view: string;
  size: Size;
  cols: number;
  rows: number;
  cell: number;
  /** The tile's own; without them it shows its defaults. */
  settings?: SettingValues;
  /** How large its letters are, in percent. The tile around it has them that large already. */
  text?: number;
  /** Not a tile of theirs, only what one would look like. */
  example?: boolean;
  openFull(opened?: unknown): void;
  openSetup?(): void;
  maySetUp?: boolean;
  close(): void;
  opened?: unknown;
  stayOpen?(stay: boolean): void;
  fillScreen?(fill: boolean): void;
  /** The theme it's shown in, when that isn't the frame's own. */
  look?: Look;
}

/** For the tile around a view: `styles.css` makes its letters this much larger or smaller. */
export const lettersOf = (text = 100) => ({ "--text-scale": String(text / 100) });

/** Nobody reloads a wall, so a view that couldn't be drawn is tried again after this long. */
const AGAIN = 30_000;

/** One view, drawn by its module: a screensaver in a page of its own, everything else as part of the wall. */
export function ModuleView(props: Props) {
  if (props.size !== "screensaver") return <OnTheWall {...props} />;
  const { module, view, cols, rows, cell, settings, example, look } = props;
  return <Box source={module} {...{ view, cols, rows, cell, settings, example, look }} />;
}

/** Inside a shadow root, so its styles can't get out, or the wall's in. */
function OnTheWall({ module, view, size, cols, rows, cell, settings, text = 100, example = false, openFull, openSetup, maySetUp = true, close, opened, stayOpen, fillScreen, look }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  // The newest callbacks, without drawing the view again each time they change.
  const doors = useRef({ openFull, openSetup, close, stayOpen, fillScreen });
  doors.current = { openFull, openSetup, close, stayOpen, fillScreen };

  // Only the wall can ask who's there.
  const alone = example || size === "setup";

  // As text, so the view is only drawn again when a value really changes.
  const values = JSON.stringify(fillSettings(settingsOf(module, view), settings));

  useEffect(() => {
    let gone = false;
    let cleanup: unknown;
    let again: ReturnType<typeof setTimeout> | undefined;
    const offs: (() => void)[] = [];
    const root = host.current!.shadowRoot ?? host.current!.attachShadow({ mode: "open" });
    const base = document.createElement("style");
    base.textContent = `:host{display:block;height:100%}*{box-sizing:border-box}.module{height:100%;font:inherit;color:inherit}${FACE_CSS}`;
    const el = document.createElement("div");
    el.className = "module";
    root.replaceChildren(base, el);
    setError(null);

    const frame: ViewFrame = {
      view, size, cols, rows, cell, text: text / 100,
      settings: JSON.parse(values), example,
      call: async (path, body) => {
        return api(body === undefined ? "GET" : "POST", `/modules/${module.id}/${path.replace(/^\//, "")}`, body);
      },
      openFull: (given) => doors.current.openFull(given),
      openSetup: () => doors.current.openSetup?.(),
      maySetUp,
      opened: opened ?? null,
      stayOpen: (stay) => {
        if (!gone) doors.current.stayOpen?.(stay);
      },
      fillScreen: (fill) => {
        if (!gone) doors.current.fillScreen?.(fill);
      },
      close: () => doors.current.close(),
      onRefresh: (handler) => {
        if (!gone) offs.push(onRefresh(module.id, handler));
      },
      who: async (again) => (alone ? null : who(again)),
      pick: async (question) => (alone ? undefined : pick(question)),
      people: () => family().map(({ id, name, color }) => ({ id, name, color })),
      face,
      isDark: () => look?.dark ?? isDark(),
      onTheme: (handler) => {
        if (!gone) offs.push(onTheme(handler));
      },
    };
    (async () => {
      const code = await import(/* @vite-ignore */ `/module-files/${module.id}/${module.hash}/views.js`);
      if (gone) return;
      if (typeof code.mount !== "function") throw new Error("views.js doesn't export mount");
      cleanup = await code.mount(el, frame);
      if (gone && typeof cleanup === "function") cleanup();
    })().catch((e) => {
      console.error(`module ${module.id}, view ${view}:`, e);
      if (gone) return;
      setError(e instanceof Error ? e.message : String(e));
      again = setTimeout(() => setTries((n) => n + 1), AGAIN);
    });

    return () => {
      gone = true;
      clearTimeout(again);
      for (const off of offs) off();
      doors.current.fillScreen?.(false);
      try {
        if (typeof cleanup === "function") cleanup();
      } catch (e) {
        console.error(`module ${module.id}, view ${view}, closing:`, e);
      }
    };
  }, [module.id, module.hash, view, size, cols, rows, cell, look, values, text, example, maySetUp, tries]);

  const problem = module.error ?? error;
  return (
    <>
      <div class="module-host" ref={host} hidden={!!problem} />
      {problem && (
        <div class="module-problem" role="alert">
          <strong>{module.name} has a problem</strong>
          <span>{problem}</span>
        </div>
      )}
    </>
  );
}
