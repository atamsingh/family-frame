import { useEffect, useState } from "preact/hooks";
import type { FrameState } from "../contract.ts";
import { boxOf, fitGrid, isPlaced, wallFor } from "../layout.ts";
import { CLEAREST, PLAIN, type Style, WIDEST, dress, tileVars } from "../themes.ts";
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
  const backdrops = [{ id: null, name: "The theme's own" }, { id: PLAIN, name: "Plain" }, ...frame.themes.filter((t) => t.id !== theme.id && !t.id.startsWith("season:")).map((t) => ({ id: t.id, name: t.name }))];

  const slider = (id: "clear" | "edge" | "gap", label: string, max: number, step: number, least: string, most: string) => (
    <div>
      <label for={id}>{label}</label>
      <input id={id} type="range" min={0} max={max} step={step} value={draft[id]} aria-valuetext={draft[id] ? `${draft[id]} percent` : least}
        onInput={(e) => setDraft({ ...draft, [id]: Number(e.currentTarget.value) })} onChange={(e) => void save({ [id]: Number(e.currentTarget.value) })} />
      <small class="ends"><span>{least}</span><span>{most}</span></small>
    </div>
  );

  return (
    <section class="make-yours">
      <div class="fields">
        <h2>Make it yours</h2>
        {slider("clear", "See-through tiles and pages", CLEAREST, 10, "Solid", "Clear")}
        {slider("edge", "Space around the edge", WIDEST.edge, 0.5, "None", "Wide")}
        {slider("gap", "Space between tiles", WIDEST.gap, 2, "None", "Wide")}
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
      <SmallWall frame={frame} look={look} spacing={draft} />
    </section>
  );
}

/** The real wall on its own screen, small. */
function SmallWall({ frame, look, spacing }: { frame: FrameState; look: ReturnType<typeof dress>; spacing: Style }) {
  const { bar, grid } = wallFor(frame);
  const scale = Math.min(340 / frame.screen.w, 480 / frame.screen.h);
  const [width, height] = [Math.round(frame.screen.w * scale), Math.round(frame.screen.h * scale)];
  const { cell, cols, rows } = fitGrid({ w: width, h: height }, grid, spacing);
  const sum = (lengths: number[]) => lengths.reduce((a, b) => a + b, 0);
  const [left, top] = [(width - sum(cols)) / 2, (height - sum(rows)) / 2];
  /** Where a box of cells is, counted over the whole screen. */
  const at = (x: number, y: number, w: number, h: number) => ({
    position: "absolute" as const, left: `${left + sum(cols.slice(0, x))}px`, top: `${top + sum(rows.slice(0, y))}px`,
    width: `${sum(cols.slice(x, x + w))}px`, height: `${sum(rows.slice(y, y + h))}px`, padding: "var(--half-gap)",
  });
  const { side } = frame.bar;
  const upright = side === "left" || side === "right";
  return (
    <div class="small-wall" aria-hidden="true" style={{ ...look.vars, "--cell": `${cell}px`, width: `${width}px`, height: `${height}px` }}>
      {frame.tiles.filter(isPlaced).map((t, i) => {
        const m = frame.modules.find((x) => x.id === t.module);
        if (!m?.views.some((v) => v.id === t.view)) return null;
        const { x, y, w, h } = boxOf(t);
        return (
          <div key={t.id} style={at(x + (side === "left" ? bar : 0), y + (side === "top" ? bar : 0), w, h)}>
            <Preview module={m} view={t.view} size={t.size} cell={cell} look={look} settings={t.settings} index={i} />
          </div>
        );
      })}
      <div style={upright ? at(side === "left" ? 0 : grid.cols - bar, 0, bar, grid.rows) : at(0, side === "top" ? 0 : grid.rows - bar, grid.cols, bar)}>
        <div class="tile" style={{ ...tileVars({ ...look, cards: undefined }), margin: 0, height: "100%" }} />
      </div>
    </div>
  );
}
