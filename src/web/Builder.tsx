import { useEffect, useRef, useState } from "preact/hooks";
import { type FrameState, type InstalledModule, type Layout, type SettingValue, type SettingValues, type Size, TEXT, type Tile, type ViewDef } from "../contract.ts";
import { addView, arrange, boxOf, hasSize, isPlaced, nearestSize, onBar, parseSize, rangeOf, settle, setupView, tileSizes, wallFor, type Placed } from "../layout.ts";
import { fillSettings, settingsOf } from "../settings.ts";
import { type Worn, pageVars, tileVars } from "../themes.ts";
import { api } from "./api.ts";
import { BarPanel } from "./BarPanel.tsx";
import { Icon, ModuleIcon } from "./parts.tsx";
import { Preview } from "./Preview.tsx";
import { ScreenPanel } from "./ScreenPanel.tsx";
import { SetupPage } from "./SetupPage.tsx";
import { SizePicker } from "./SizePicker.tsx";
import { TileSettings } from "./TileSettings.tsx";

interface Drag {
  id: string;
  kind: "move" | "size";
  /** How far the pointer has gone, in pixels. */
  dx: number;
  dy: number;
  /** The wall if it were dropped here; null when it can't be. */
  result: Tile[] | null;
}

function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    watch.observe(ref.current!);
    return () => watch.disconnect();
  }, []);
  return [ref, size] as const;
}

/** Every view of the given modules, as pictures to pick from. */
function Library({ modules, look, shape, verb, settings, onPick }: {
  modules: InstalledModule[]; look: Worn; shape: { cols: number; rows: number }; verb: string; settings?: SettingValues; onPick(module: InstalledModule, view: ViewDef): void;
}) {
  return (
    <>
      {modules.map((m) => {
        const views = m.views.map((v) => ({ v, size: tileSizes(v).find((s) => parseSize(s)!.w <= shape.cols && parseSize(s)!.h <= shape.rows) })).filter((x) => x.size);
        if (!views.length) return null;
        return (
          <div class="shelf" key={m.id}>
            <h3>{m.name}</h3>
            <div>
              {views.map(({ v, size }, i) => {
                const { w, h } = parseSize(size!)!;
                return (
                  <button key={v.id} aria-label={`${verb} ${m.name}, view ${i + 1} of ${views.length}`} onClick={() => onPick(m, v)}>
                    <Preview module={m} view={v.id} size={size!} cell={Math.floor(Math.min(190 / w, 96 / h))} look={look} settings={settings} index={i} example />
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** `back` is where it goes when it's done, for its button. */
export function Builder({ frame, look, back, onDone }: { frame: FrameState; look: Worn; back: string; onDone(): void }) {
  const view = (t: Tile) => frame.modules.find((m) => m.id === t.module)?.views.find((v) => v.id === t.view);
  const [draft, setDraft] = useState<Layout>(() => ({ grid: frame.grid, screen: frame.screen, bar: frame.bar, tiles: frame.tiles.filter(view) }));
  const [past, setPast] = useState<Layout[]>([]);
  /** The tile being changed, "bar" or "screen". */
  const [picked, setPicked] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [saving, setSaving] = useState(false);
  /** The module whose setup is open on top, so the wall being arranged stays as it is. */
  const [settingUp, setSettingUp] = useState<string | null>(null);
  const lastChange = useRef<string | null>(null);
  const start = useRef<{ x: number; y: number; tile: Placed } | null>(null);
  const [room, roomSize] = useSize();

  const shape = wallFor(draft);
  const { grid: whole, bar: deep } = shape;
  const { side } = draft.bar;
  const cell = Math.max(4, Math.floor(Math.min(roomSize.w / whole.cols, roomSize.h / whole.rows)));

  /** Changes with the same `same` in a row, like typing a name, are undone together. */
  const change = (next: Partial<Layout>, same: string | null = null) => {
    if (!same || lastChange.current !== same) setPast([...past, draft]);
    lastChange.current = same;
    setDraft({ ...draft, ...next });
    setMessage(null);
    setLeaving(false);
  };
  const undo = () => {
    lastChange.current = null;
    setDraft(past.at(-1)!);
    setPast(past.slice(0, -1));
    setMessage(null);
  };
  const reshape = (next: Partial<Layout>) => {
    const tiles = settle(draft.tiles, wallFor({ ...draft, ...next }));
    change({ ...next, tiles });
    const lost = tiles.filter((t, i) => !isPlaced(t) && isPlaced(draft.tiles[i])).length;
    if (lost) setMessage(`${lost === 1 ? "One tile doesn't" : `${lost} tiles don't`} fit any more. Undo, or find ${lost === 1 ? "it" : "them"} under Doesn't fit.`);
  };
  /** Puts a tile somewhere, or says there's no room. */
  const place = (want: Placed) => {
    const tiles = arrange(draft.tiles, want, shape);
    if (tiles) change({ tiles });
    else setMessage("There isn't room for that. Remove something or make it smaller first.");
    return !!tiles;
  };
  const add = (m: InstalledModule, v: ViewDef) => {
    const id = crypto.randomUUID();
    const tiles = addView(draft.tiles, m.id, v, id, shape);
    if (!tiles) return setMessage("There isn't room for that. Remove something or make it smaller first.");
    change({ tiles });
    setPicked(id);
  };
  const setSetting = (t: Tile, id: string, value: SettingValue) =>
    change({ tiles: draft.tiles.map((x) => (x.id === t.id ? { ...x, settings: { ...x.settings, [id]: value } } : x)) }, `${t.id} ${id}`);
  const setText = (t: Tile, text: number) => change({ tiles: draft.tiles.map((x) => (x.id === t.id ? { ...x, text } : x)) }, `${t.id} text`);
  const remove = (id: string) => {
    change({ tiles: draft.tiles.filter((t) => t.id !== id) });
    setPicked(null);
  };
  /** Another view of the same module in the same place, at the nearest size it has. */
  const swap = (t: Placed, v: ViewDef) => {
    const now = boxOf(t);
    const off = (s: Size) => Math.abs(parseSize(s)!.w - now.w) + Math.abs(parseSize(s)!.h - now.h);
    const sizes = [nearestSize(v, now, shape) ?? [], tileSizes(v).sort((a, b) => off(a) - off(b))].flat();
    const size = sizes.find((s) => arrange(draft.tiles, { ...t, view: v.id, size: s }, shape));
    if (size) place({ ...t, view: v.id, size });
    else setMessage("None of that view's sizes fit there.");
  };

  const down = (e: PointerEvent, tile: Placed) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, y: e.clientY, tile };
    setPicked(tile.id);
    setMessage(null);
  };
  const move = (e: PointerEvent, kind: Drag["kind"]) => {
    if (!start.current) return;
    const { tile } = start.current;
    const [dx, dy] = [e.clientX - start.current.x, e.clientY - start.current.y];
    if (!drag && Math.hypot(dx, dy) < 6) return;
    let want: Placed;
    if (kind === "move") want = { ...tile, x: Math.round(tile.x + dx / cell), y: Math.round(tile.y + dy / cell) };
    else {
      const box = boxOf(tile);
      want = { ...tile, size: nearestSize(view(tile)!, { w: box.w + dx / cell, h: box.h + dy / cell }, shape) ?? tile.size };
    }
    setDrag({ id: tile.id, kind, dx, dy, result: arrange(draft.tiles, want, shape) });
  };
  const up = () => {
    if (drag?.result && JSON.stringify(drag.result) !== JSON.stringify(draft.tiles)) change({ tiles: drag.result });
    else if (drag && !drag.result) setMessage("There isn't room to drop it there.");
    start.current = null;
    setDrag(null);
  };
  const cancelDrag = () => {
    start.current = null;
    setDrag(null);
  };
  const key = (e: KeyboardEvent, t: Placed) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (step && e.shiftKey) {
      const size = `${boxOf(t).w + step[0]}x${boxOf(t).h + step[1]}`;
      if (hasSize(view(t)!, size)) place({ ...t, size });
    } else if (step) place({ ...t, x: t.x + step[0], y: t.y + step[1] });
    else if (e.key === "Delete" || e.key === "Backspace") remove(t.id);
    else if (e.key === "Escape") setPicked(null);
    else return;
    e.preventDefault();
  };

  const save = async () => {
    setSaving(true);
    try {
      await api("PUT", "/api/layout", draft);
      onDone();
    } catch (e) {
      setMessage((e as Error).message);
      setSaving(false);
    }
  };

  const shown = (drag?.result ?? draft.tiles).filter(view);
  const tray = shown.filter((t) => !isPlaced(t));
  const pickedTile = draft.tiles.find((t): t is Placed => t.id === picked && isPlaced(t));
  const pickedModule = pickedTile && frame.modules.find((m) => m.id === pickedTile.module);
  const pickedSettings = pickedTile && pickedModule ? settingsOf(pickedModule, pickedTile.view) : [];

  const beingSetUp = frame.modules.find((m) => m.id === settingUp && setupView(m));

  return (
    <>
    {beingSetUp && (
      <div class="behind over">
        <div class="settings" style={pageVars(look)}><main><SetupPage module={beingSetUp} back="Arrange the wall" onBack={() => setSettingUp(null)} /></main></div>
      </div>
    )}
    <div class="builder" inert={!!beingSetUp}>
      <header>
        {leaving ? (
          <>
            <button class="danger" onClick={onDone}>Discard changes</button>
            <button class="quiet" onClick={() => setLeaving(false)}>Keep arranging</button>
          </>
        ) : (
          <>
            <button class="up" onClick={() => (past.length ? setLeaving(true) : onDone())}><Icon name="back" /> Back to {back}</button>
            <button class="quiet" disabled={!past.length} onClick={undo}>Undo</button>
            <button class="quiet" aria-pressed={picked === "screen"} onClick={() => setPicked(picked === "screen" ? null : "screen")}>Screen: {draft.screen.w} × {draft.screen.h}</button>
          </>
        )}
        <span class="gap" role="status">{message}</span>
        <button class="primary" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save"}</button>
      </header>

      <div class="room" ref={room} onPointerDown={(e) => e.target === e.currentTarget && setPicked(null)}>
        <div class="canvas" style={{ ...look.vars, "--cell": `${cell}px`, width: `${whole.cols * cell}px`, height: `${whole.rows * cell}px`, colorScheme: look.dark ? "dark" : "light" }}>
          <div class="ground" style={{ left: `${side === "left" ? deep * cell : 0}px`, top: `${side === "top" ? deep * cell : 0}px`, width: `${shape.cols * cell}px`, height: `${shape.rows * cell}px` }}>
          <div class="cells" onPointerDown={() => setPicked(null)} />
          {shown.map((t, i) => {
            if (!isPlaced(t)) return null;
            const m = frame.modules.find((x) => x.id === t.module)!;
            const held = drag?.id === t.id;
            const box = boxOf(t);
            const from = held && drag.kind === "move" ? boxOf(start.current!.tile) : box;
            const [dx, dy] = held && drag.kind === "move" ? [drag.dx, drag.dy] : [0, 0];
            return (
              <div key={t.id}>
                {held && <div class="landing" style={{ left: `${box.x * cell}px`, top: `${box.y * cell}px`, width: `${box.w * cell}px`, height: `${box.h * cell}px` }} hidden={!drag.result} />}
                <div
                  class={`spot ${held ? "held" : ""} ${held && !drag.result ? "stuck" : ""}`} role="button" tabIndex={0} aria-pressed={picked === t.id}
                  aria-label={`${m.name}, ${box.w} by ${box.h}, column ${box.x + 1}, row ${box.y + 1}`}
                  style={{ left: `${from.x * cell + dx}px`, top: `${from.y * cell + dy}px`, width: `${box.w * cell}px`, height: `${box.h * cell}px` }}
                  onPointerDown={(e) => down(e, t)} onPointerMove={(e) => move(e, "move")} onPointerUp={up} onPointerCancel={cancelDrag}
                  onFocus={() => setPicked(t.id)} onKeyDown={(e) => key(e, t)}
                >
                  <Preview module={m} view={t.view} size={t.size} cell={cell} look={look} settings={t.settings} text={t.text} index={i} />
                  {picked === t.id && (rangeOf(view(t)!) || tileSizes(view(t)!).length > 1) && (
                    <i
                      class="corner" aria-hidden="true" onPointerDown={(e) => (e.stopPropagation(), down(e, t))}
                      onPointerMove={(e) => (e.stopPropagation(), move(e, "size"))} onPointerUp={(e) => (e.stopPropagation(), up())} onPointerCancel={cancelDrag}
                    />
                  )}
                </div>
              </div>
            );
          })}
          </div>
          <button
            class={`bar-zone ${side === "left" || side === "right" ? "upright" : ""}`} aria-label="Icon bar" aria-pressed={picked === "bar"} onClick={() => setPicked("bar")}
            style={side === "left" || side === "right" ? { [side]: 0, top: 0, height: "100%", width: `${deep * cell}px` } : { [side]: 0, left: 0, width: "100%", height: `${deep * cell}px` }}
          >
            <span style={tileVars({ ...look, cards: undefined })}>{onBar(frame.modules, draft.bar).map((m) => <ModuleIcon key={m.id} module={m} />)}</span>
          </button>
        </div>
      </div>

      <aside>
        {picked === "bar" ? (
          <BarPanel bar={draft.bar} modules={frame.modules} onChange={(bar) => change({ bar })} onMove={(to) => reshape({ bar: { ...draft.bar, side: to } })} onDone={() => setPicked(null)} />
        ) : picked === "screen" ? (
          <ScreenPanel screen={draft.screen} grid={draft.grid} onChange={reshape} onDone={() => setPicked(null)} />
        ) : pickedTile && pickedModule ? (
          <>
            <div class="picked">
              <h2>{pickedModule.name}</h2>
              <button class="quiet" onClick={() => setPicked(null)}>Done</button>
            </div>
            {pickedSettings.length > 0 && (
              <section>
                <h3>Settings</h3>
                <TileSettings key={pickedTile.id} module={pickedModule.id} tile={pickedTile.id} defs={pickedSettings} values={fillSettings(pickedSettings, pickedTile.settings)} onChange={(id, v) => setSetting(pickedTile, id, v)} />
              </section>
            )}
            {setupView(pickedModule) && (
              <section>
                <h3>For all of {pickedModule.name}</h3>
                <button class="quiet onward" onClick={() => setSettingUp(pickedModule.id)}>Set up {pickedModule.name} <Icon name="next" /></button>
              </section>
            )}
            <section>
              <h3>Size</h3>
              <SizePicker view={view(pickedTile)!} size={pickedTile.size} shape={shape} onPick={(size) => place({ ...pickedTile, size })} />
              <p class="hint">Or drag the tile's corner.</p>
            </section>
            <section class="letters">
              <h3><label for="letters">Text size</label></h3>
              <input
                id="letters" type="range" min={TEXT.least} max={TEXT.most} step={TEXT.step} value={pickedTile.text ?? 100} aria-valuetext={`${pickedTile.text ?? 100} percent`}
                onInput={(e) => setText(pickedTile, Number(e.currentTarget.value))}
              />
              <small class="ends"><span>Smaller</span><button class="quiet" disabled={(pickedTile.text ?? 100) === 100} onClick={() => setText(pickedTile, 100)}>{(pickedTile.text ?? 100) === 100 ? "Normal" : "Back to normal"}</button><span>Larger</span></small>
            </section>
            {pickedModule.views.filter((v) => tileSizes(v).length).length > 1 && (
              <section>
                <Library
                  modules={[{ ...pickedModule, name: "Show another view", views: pickedModule.views.filter((v) => v.id !== pickedTile.view) }]}
                  look={look} shape={shape} verb="Change to" settings={pickedTile.settings} onPick={(_, v) => swap(pickedTile, v)}
                />
              </section>
            )}
            <button class="danger" onClick={() => remove(pickedTile.id)}>Take off the wall</button>
          </>
        ) : (
          <>
            <section>
              <h2>Add to the wall</h2>
              <p class="hint">Press a view to add it. Drag tiles to move them, and press one to change it.</p>
              <Library modules={frame.modules} look={look} shape={shape} verb="Add" onPick={add} />
            </section>
            {tray.length > 0 && (
              <section>
                <h2>Doesn't fit</h2>
                <p class="hint">Kept here until there's room. Not shown on the wall.</p>
                <ul class="tray">
                  {tray.map((t) => {
                    const m = frame.modules.find((x) => x.id === t.module)!;
                    // At its own size if that fits by now, otherwise at the first that does.
                    const tiles = addView(draft.tiles.filter((x) => x.id !== t.id), t.module, { ...view(t)!, sizes: [t.size, ...view(t)!.sizes] }, t.id, shape, t.settings);
                    return (
                      <li key={t.id}>
                        <div><b>{m.name}</b> <span class="hint">{t.size.replace("x", " × ")}</span></div>
                        <span class="confirm">
                          <button class="quiet" disabled={!tiles} onClick={() => change({ tiles: tiles! })}>{tiles ? "Put it up" : "No room"}</button>
                          <button class="quiet" onClick={() => remove(t.id)}>Remove</button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            <section>
              <h2>Icon bar</h2>
              <p class="hint">Move it, hide icons you don't need, or change their order.</p>
              <button class="quiet" onClick={() => setPicked("bar")}>Change the icon bar</button>
            </section>
          </>
        )}
      </aside>
    </div>
    </>
  );
}
