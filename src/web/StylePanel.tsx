import { useEffect, useState } from "preact/hooks";
import type { FrameState } from "../contract.ts";
import { boxOf, isPlaced, wallFor } from "../layout.ts";
import { CLEAREST, PLAIN, type Style, dress, tileVars } from "../themes.ts";
import { api } from "./api.ts";
import { useWork } from "./parts.tsx";
import { Preview } from "./Preview.tsx";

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
  const backdrops = [{ id: null, name: "The theme's own" }, { id: PLAIN, name: "Plain" }, ...frame.themes.filter((t) => t.id !== theme.id).map((t) => ({ id: t.id, name: t.name }))];

  return (
    <section class="make-yours">
      <div class="fields">
        <h2>Make it yours</h2>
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

/** The real wall, small. */
function SmallWall({ frame, look }: { frame: FrameState; look: ReturnType<typeof dress> }) {
  const { cols, rows, bar, grid } = wallFor(frame);
  const cell = Math.floor(Math.min(340 / grid.cols, 480 / grid.rows));
  const { side } = frame.bar;
  const upright = side === "left" || side === "right";
  const [left, top] = [side === "left" ? bar : 0, side === "top" ? bar : 0];
  const at = (x: number, y: number, w: number, h: number) => ({ position: "absolute" as const, left: `${x * cell}px`, top: `${y * cell}px`, width: `${w * cell}px`, height: `${h * cell}px`, padding: `${cell * 0.07}px` });
  return (
    <div class="small-wall" aria-hidden="true" style={{ ...look.vars, "--cell": `${cell}px`, width: `${grid.cols * cell}px`, height: `${grid.rows * cell}px` }}>
      {frame.tiles.filter(isPlaced).map((t, i) => {
        const m = frame.modules.find((x) => x.id === t.module);
        if (!m?.views.some((v) => v.id === t.view)) return null;
        const { x, y, w, h } = boxOf(t);
        return <div key={t.id} style={at(x + left, y + top, w, h)}><Preview module={m} view={t.view} size={t.size} cell={cell} look={look} settings={t.settings} index={i} /></div>;
      })}
      <div style={upright ? at(side === "left" ? 0 : cols, 0, bar, rows) : at(0, side === "top" ? 0 : rows, cols, bar)}><div class="tile" style={{ ...tileVars({ ...look, cards: undefined }), margin: 0, height: "100%" }} /></div>
    </div>
  );
}
