import type { FrameState, Screen } from "../contract.ts";
import { PHONE, boxOf, closeUp, fitGrid, isPlaced, onBar, phoneOf, phoneView, wallFor } from "../layout.ts";
import { frameOn } from "../screens.ts";
import { type Style, type Worn, dress, tileVars } from "../themes.ts";
import { ModuleIcon } from "./parts.tsx";
import { Preview } from "./Preview.tsx";
import { useHour } from "./theme.ts";

/** The real wall on its own screen, small. */
export function SmallWall({ frame, look, spacing = frame.style, most = { w: 340, h: 480 } }: { frame: FrameState; look: Worn; spacing?: Pick<Style, "edge" | "gap">; most?: { w: number; h: number } }) {
  const { bar, grid } = wallFor(frame);
  const scale = Math.min(most.w / frame.screen.w, most.h / frame.screen.h);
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
            <Preview module={m} view={t.view} size={t.size} cell={cell} look={look} settings={t.settings} text={t.text} index={i} />
          </div>
        );
      })}
      <div style={upright ? at(side === "left" ? 0 : grid.cols - bar, 0, bar, grid.rows) : at(0, side === "top" ? 0 : grid.rows - bar, grid.cols, bar)}>
        <div class="tile icons-row" style={{ ...tileVars({ ...look, cards: undefined }), margin: 0, height: "100%", flexDirection: upright ? "column" : "row" }}>
          {onBar(frame.modules, frame.bar).map((m) => <ModuleIcon key={m.id} module={m} />)}
        </div>
      </div>
    </div>
  );
}

/** One of the other screens, small, with its own spacing. */
export function ScreenPreview({ frame, on, most }: { frame: FrameState; on: Screen; most: { w: number; h: number } }) {
  const its = frameOn(frame, on);
  return <SmallWall frame={its} look={dress(its.themes, its.theme, its.style, useHour())} most={most} />;
}

/** The top of someone's home page on their phone, small. */
export function SmallPhone({ frame, look, height }: { frame: FrameState; look: Worn; height: number }) {
  const { tiles, bar } = phoneOf(frame);
  const cell = Math.floor(height / 2 / PHONE.cols);
  const at = (x: number, y: number, w: number, h: number) => ({ position: "absolute" as const, left: `${x * cell}px`, top: `${y * cell}px`, width: `${w * cell}px`, height: `${h * cell}px`, padding: "var(--half-gap)" });
  const shown = closeUp(tiles.filter((t) => frame.modules.find((m) => m.id === t.module)?.views.some((v) => v.id === t.view))).filter(isPlaced);
  return (
    <div class="small-wall" aria-hidden="true" style={{ ...look.vars, "--cell": `${cell}px`, color: "var(--ink)", width: `${PHONE.cols * cell}px`, height: `${height}px` }}>
      <div class="cut" style={{ height: `${height - cell}px` }}>
        {shown.map((t, i) => {
          const { x, y, w, h } = boxOf(t);
          return y * cell < height && <div key={t.id} style={at(x, y, w, h)}><Preview module={frame.modules.find((m) => m.id === t.module)!} view={t.view} size={t.size} cell={cell} look={look} settings={t.settings} text={t.text} index={i} /></div>;
        })}
      </div>
      <div style={{ ...at(0, 0, PHONE.cols, 1), top: "auto", bottom: 0 }}>
        <div class="tile icons-row" style={{ ...tileVars({ ...look, cards: undefined }), margin: 0, height: "100%" }}>
          {onBar(frame.modules, bar, phoneView).slice(0, 6).map((m) => <ModuleIcon key={m.id} module={m} />)}
        </div>
      </div>
    </div>
  );
}
