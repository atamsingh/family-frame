import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { DENSITIES, type Layout } from "../contract.ts";
import { type Style, WIDEST } from "../themes.ts";

const SHAPES = [{ name: "Portrait", w: 1080, h: 1920 }, { name: "Landscape", w: 1920, h: 1080 }];
const GRID_NOTE = { 6: "Bigger tiles", 12: "Most screens", 24: "Smaller tiles" } as const;
const [LEAST, MOST, LONGEST] = [200, 10_000, 4];

/** Around the wall and between its tiles. */
export type Space = Pick<Style, "edge" | "gap">;

/** The builder's settings for the screen the wall hangs on, and how many cells it's divided into. */
export function ScreenPanel({ name, screen, grid, space, small, onChange, onSpace, onDone }: { /** What it's called, when it isn't the wall. */ name?: string; screen: Layout["screen"]; grid: Layout["grid"]; space: Space; /** The wall as it would be. */ small: ComponentChildren; onChange(next: Partial<Layout>): void; onSpace(next: Partial<Space>): void; onDone(): void }) {
  const slider = (id: keyof Space, label: string, step: number) => (
    <div>
      <label for={id}>{label}</label>
      <input id={id} type="range" min={0} max={WIDEST[id]} step={step} value={space[id]} aria-valuetext={space[id] ? `${space[id]} percent` : "None"} onInput={(e) => onSpace({ [id]: Number(e.currentTarget.value) })} />
      <small class="ends"><span>None</span><span>Wide</span></small>
    </div>
  );
  const [typed, setTyped] = useState({ w: String(screen.w), h: String(screen.h) });
  const [problem, setProblem] = useState<string | null>(null);
  // Also when it changes some other way, like Undo.
  useEffect(() => {
    setTyped({ w: String(screen.w), h: String(screen.h) });
    setProblem(null);
  }, [screen.w, screen.h]);
  const pick = (w: number, h: number) => (w !== screen.w || h !== screen.h) && onChange({ screen: { w, h } });
  const use = (e: Event) => {
    e.preventDefault();
    const [w, h] = [Number(typed.w), Number(typed.h)];
    if (![w, h].every((n) => Number.isInteger(n) && n >= LEAST && n <= MOST)) return setProblem(`Each side can be ${LEAST} to ${MOST} pixels.`);
    if (Math.max(w, h) > LONGEST * Math.min(w, h)) return setProblem(`The long side can be at most ${LONGEST} times the short one.`);
    setProblem(null);
    pick(w, h);
  };
  const screens = [...SHAPES, { name: "This screen", w: document.documentElement.clientWidth, h: document.documentElement.clientHeight }];
  const current = screens.find((s) => s.w === screen.w && s.h === screen.h);
  return (
    <>
      <div class="picked">
        <h2>Screen and spacing</h2>
        <button class="quiet" onClick={onDone}>Done</button>
      </div>
      <section>
        <h3 id="screen">{name ? "Its size" : "The wall's screen"}</h3>
        <p class="hint">{name ? "Tiles are arranged for this shape. On any other, they're scaled to fit." : "The wall takes this shape. On a screen of another shape, it's scaled to fit."}</p>
        <div class="tabs" role="group" aria-labelledby="screen">
          {screens.map((s) => <button key={s.name} aria-pressed={s === current} onClick={() => pick(s.w, s.h)}>{s.name}</button>)}
        </div>
        <form class="fields size" onSubmit={use} noValidate>
          {(["w", "h"] as const).map((side) => (
            <div key={side}>
              <label for={`screen-${side}`}>{side === "w" ? "Width" : "Height"}</label>
              <input id={`screen-${side}`} type="number" inputMode="numeric" min={LEAST} max={MOST} value={typed[side]} onInput={(e) => setTyped({ ...typed, [side]: e.currentTarget.value })} />
            </div>
          ))}
          <button class="quiet" disabled={typed.w === String(screen.w) && typed.h === String(screen.h)}>Use</button>
        </form>
        {problem && <p class="error" role="alert">{problem}</p>}
        <p class="hint">Not sure? Open this page on {name ?? "the wall"} itself and press This screen.</p>
      </section>
      <section>
        <h3 id="grid">Grid</h3>
        <div class="choices" role="group" aria-labelledby="grid">
          {DENSITIES.map((d) => <button key={d} aria-pressed={grid === d} onClick={() => grid !== d && onChange({ grid: d })}><b>{d}</b><span>{GRID_NOTE[d]}</span></button>)}
        </div>
      </section>
      <section class="letters fields">
        <h3>Space</h3>
        {small}
        {slider("edge", "Around the edge", 0.5)}
        {slider("gap", name ? "Between tiles" : "Between tiles, also on phones", 2)}
      </section>
    </>
  );
}
