import { useEffect, useState } from "preact/hooks";
import type { FrameState } from "../contract.ts";
import { CLEAREST, PLAIN, type Style, dress } from "../themes.ts";
import { api } from "./api.ts";
import { useWork } from "./parts.tsx";
import { SmallWall } from "./Small.tsx";

const MODE_NAMES = { auto: "By the time", light: "Always light", dark: "Always dark" } as const;

/** People's own changes on top of the theme, with their wall next to them to see what each one does. */
export function StylePanel({ frame, hour }: { frame: FrameState; hour: number }) {
  // Shown while the slider moves; saved when it's let go.
  const [draft, setDraft] = useState<Style>(frame.style);
  useEffect(() => setDraft(frame.style), [JSON.stringify(frame.style)]);
  const { error, run } = useWork();
  const save = async (change: Partial<Style>) => {
    const next = { ...draft, ...change };
    setDraft(next);
    if (!(await run("style", async () => (await api("PUT", "/api/style", next), true)))) setDraft(frame.style);
  };
  const theme = frame.themes.find((t) => t.id === frame.theme) ?? frame.themes[0];
  const has = (dark: boolean) => theme.looks.some((l) => l.dark === dark);
  const only = has(true) && has(false) ? null : has(true) ? "dark" : "light";
  const look = dress(frame.themes, frame.theme, draft, hour);
  const chosen = draft.backdrop && draft.backdrop !== theme.id && (draft.backdrop === PLAIN || frame.themes.some((t) => t.id === draft.backdrop)) ? draft.backdrop : null;
  const backdrops = [{ id: null, name: "The theme's own" }, { id: PLAIN, name: "Plain" }, ...frame.themes.filter((t) => t.id !== theme.id && !t.id.startsWith("season:")).map((t) => ({ id: t.id, name: t.name }))];

  return (
    <section class="make-yours">
      <div class="fields">
        <div>
          <label for="clear">See-through tiles and pages</label>
          <input id="clear" type="range" min={0} max={CLEAREST} step={10} value={draft.clear} aria-valuetext={draft.clear ? `${draft.clear} percent` : "Solid"}
            onInput={(e) => setDraft({ ...draft, clear: Number(e.currentTarget.value) })} onChange={(e) => void save({ clear: Number(e.currentTarget.value) })} />
          <small class="ends"><span>Solid</span><span>Clear</span></small>
        </div>
        <div>
          <b id="backdrop">Background</b>
          <div class="backdrops" role="group" aria-labelledby="backdrop">
            {backdrops.map((b) => (
              <button key={b.id ?? ""} aria-pressed={chosen === b.id} onClick={() => void save({ backdrop: b.id })}>
                <span style={{ ...dress(frame.themes, frame.theme, { ...draft, backdrop: b.id }, hour).vars, background: "var(--backdrop)", "--cell": "0.6em" }} />
                {b.name}
              </button>
            ))}
          </div>
        </div>
        <div>
          <b id="mode">Light or dark</b>
          <div class="tabs" role="group" aria-labelledby="mode">
            {(Object.keys(MODE_NAMES) as Style["mode"][]).map((m) => <button key={m} aria-pressed={draft.mode === m} onClick={() => void save({ mode: m })}>{MODE_NAMES[m]}</button>)}
          </div>
          {only && <small>{theme.name} only has a {only} look, so this makes no difference to it.</small>}
        </div>
        {error && <p class="error" role="alert">{error}</p>}
      </div>
      <SmallWall frame={frame} look={look} />
    </section>
  );
}
