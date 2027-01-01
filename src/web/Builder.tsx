import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { type FrameState, type InstalledModule, type Layout, type SettingValue, type SettingValues, type Size, TEXT, type Tile, type ViewDef } from "../contract.ts";
import { PHONE, addView, arrange as arrangeWall, arrangePhone, boxOf, closeUp, hasSize, homeFor, isPlaced, nearestSize, onBar, parseSize, phoneOf, phoneView, rangeOf, settle, setupView, tileSizes, wallFor, type Placed } from "../layout.ts";
import { frameOn } from "../screens.ts";
import { fillSettings, settingsOf } from "../settings.ts";
import { type Worn, pageVars, tileVars } from "../themes.ts";
import { api } from "./api.ts";
import { BarPanel } from "./BarPanel.tsx";
import { Icon, ModuleIcon } from "./parts.tsx";
import { Preview } from "./Preview.tsx";
import { ScreenPanel, type Space } from "./ScreenPanel.tsx";
import { type Arranged, isScreen } from "./Settings.tsx";
import { SmallWall } from "./Small.tsx";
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

/** How large a phone's cells are drawn on a big screen, about as on the phone, and how much taller than wide it looks. */
const PHONE_CELL = 66, PHONE_SHAPE = 2;
/** How close to the edge of a phone's home page a tile is dragged to scroll it. */
const NEAR = 36;

/** What's being arranged. The space around and between tiles belongs to the style, but it's set here. */
type Draft = Layout & { space: Space };

interface Arranging {
  frame: FrameState;
  look: Worn;
  /** Where it goes when it's done, for its button. */
  back: string;
  what: Arranged;
  onDone(): void;
}

/** Arranges the wall, another screen, or a phone's home page. */
export function Builder({ frame: all, look, back, what, onDone }: Arranging) {
  /** Another screen, or someone's phone with a link. Both have only their own modules to choose from. */
  const on = isScreen(what) ? what : undefined, theirs = typeof what === "object" && !isScreen(what) ? what : undefined;
  const phone = !!theirs || what === "phone";
  const frame = useMemo(() => (on ? frameOn(all, on) : theirs ? { ...all, modules: all.modules.filter((m) => theirs.pages.includes(m.id)), phone: homeFor(theirs, all) } : all), [all, what]);
  const called = on?.name ?? (phone ? "the phone" : "the wall");
  const view = (t: Tile) => frame.modules.find((m) => m.id === t.module)?.views.find((v) => v.id === t.view);
  const [draft, setDraft] = useState<Draft>(() => {
    const { bar, tiles } = phone ? phoneOf(frame) : frame;
    return { grid: frame.grid, screen: frame.screen, bar, tiles: tiles.filter(view), space: { edge: frame.style.edge, gap: frame.style.gap } };
  });
  const [past, setPast] = useState<Draft[]>([]);
  /** The tile being changed, "bar" or "screen". */
  const [picked, setPicked] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [saving, setSaving] = useState(false);
  /** The module whose setup is open on top, so the wall being arranged stays as it is. */
  const [settingUp, setSettingUp] = useState<string | null>(null);
  const lastChange = useRef<string | null>(null);
  const start = useRef<{ x: number; y: number; scrolled: number; tile: Placed } | null>(null);
  const [room, roomSize] = useSize();

  const ground = useRef<HTMLDivElement>(null);
  const { grid: whole, bar: deep, ...left } = wallFor(draft);
  /** Where tiles can be. A phone's page is as long as what's on it. */
  const shape = phone ? PHONE : left;
  const arrange: typeof arrangeWall = (tiles, want, room) => (phone ? arrangePhone(tiles, want) : arrangeWall(tiles, want, room));
  const { side } = draft.bar;
  const cell = Math.max(4, Math.floor(phone ? Math.min(roomSize.w / PHONE.cols, PHONE_CELL) : Math.min(roomSize.w / whole.cols, roomSize.h / whole.rows)));
  /** In pixels: all that's drawn, and the part of it that tiles are on. */
  const size = phone ? { w: PHONE.cols * cell, h: Math.min(roomSize.h, PHONE.cols * cell * PHONE_SHAPE) } : { w: whole.cols * cell, h: whole.rows * cell };
  const area = phone ? { w: size.w, h: size.h - deep * cell } : { w: shape.cols * cell, h: shape.rows * cell };

  // One that was just added, or moved with the keys, may be further down a phone's page. One that's pressed stays under the finger.
  const chosen = picked && draft.tiles.find((t) => t.id === picked);
  const follow = useRef(false);
  useEffect(() => {
    if (phone && chosen && follow.current) ground.current?.querySelector('.spot[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
    follow.current = false;
  }, [chosen && `${chosen.id} ${chosen.y}`]);

  /** Changes with the same `same` in a row, like typing a name, are undone together. */
  const change = (next: Partial<Draft>, same: string | null = null) => {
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
    follow.current = true;
    setPicked(id);
  };
  const setSetting = (t: Tile, id: string, value: SettingValue) =>
    change({ tiles: draft.tiles.map((x) => (x.id === t.id ? { ...x, settings: { ...x.settings, [id]: value } } : x)) }, `${t.id} ${id}`);
  const setText = (t: Tile, text: number) => change({ tiles: draft.tiles.map((x) => (x.id === t.id ? { ...x, text } : x)) }, `${t.id} text`);
  const remove = (id: string) => {
    const tiles = draft.tiles.filter((t) => t.id !== id);
    change({ tiles: phone ? closeUp(tiles) : tiles });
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
    // A finger on a phone's page scrolls it, except on the tile that's being changed. A tap picks one.
    if (phone && e.pointerType === "touch" && picked !== tile.id) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, y: e.clientY, scrolled: ground.current!.scrollTop, tile };
    setPicked(tile.id);
    setMessage(null);
  };
  const move = (e: PointerEvent, kind: Drag["kind"]) => {
    if (!start.current) return;
    const { tile } = start.current;
    const on = ground.current!;
    if (phone && drag) {
      const { top, bottom } = on.getBoundingClientRect();
      on.scrollTop += e.clientY < top + NEAR ? -NEAR / 3 : e.clientY > bottom - NEAR ? NEAR / 3 : 0;
    }
    const [dx, dy] = [e.clientX - start.current.x, e.clientY - start.current.y + on.scrollTop - start.current.scrolled];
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
    follow.current = !!step;
    if (step && e.shiftKey) {
      const size = `${boxOf(t).w + step[0]}x${boxOf(t).h + step[1]}`;
      if (hasSize(view(t)!, size)) place({ ...t, size });
    } else if (step && phone) {
      // One row further may not be past the next tile yet.
      const to = Array.from({ length: step[1] ? PHONE.rows : 1 }, (_, i) => ({ ...t, x: t.x + step[0] * (i + 1), y: t.y + step[1] * (i + 1) }));
      const want = to.find((w) => JSON.stringify(arrange(draft.tiles, w, shape)) !== JSON.stringify(draft.tiles));
      if (want) place(want);
    } else if (step) place({ ...t, x: t.x + step[0], y: t.y + step[1] });
    else if (e.key === "Delete" || e.key === "Backspace") remove(t.id);
    else if (e.key === "Escape") setPicked(null);
    else return;
    e.preventDefault();
  };

  const save = async () => {
    setSaving(true);
    const { space, ...layout } = draft;
    try {
      if (on) await api("PUT", `/api/screens/${on.id}/layout`, { ...layout, space });
      else await (phone ? api("PUT", theirs ? `/api/phones/${theirs.id}/home` : "/api/phone", { tiles: draft.tiles, bar: draft.bar }) : api("PUT", "/api/layout", layout));
      if (!phone && !on && (space.edge !== frame.style.edge || space.gap !== frame.style.gap)) await api("PUT", "/api/style", space);
      onDone();
    } catch (e) {
      setMessage((e as Error).message);
      setSaving(false);
    }
  };

  const spaced: Worn = { ...look, gap: draft.space.gap, vars: { ...look.vars, ...{ "--gap": String(draft.space.gap / 100) } } };
  const shown = (drag?.result ?? draft.tiles).filter(view);
  const tray = shown.filter((t) => !isPlaced(t));
  /** How many rows a phone's page has now, with some free ones to drag to. */
  const long = Math.max(0, ...shown.filter(isPlaced).map((t) => boxOf(t).y + boxOf(t).h)) + 4;
  const pickedTile = draft.tiles.find((t): t is Placed => t.id === picked && isPlaced(t));
  const pickedModule = pickedTile && frame.modules.find((m) => m.id === pickedTile.module);
  const pickedSettings = pickedTile && pickedModule ? settingsOf(pickedModule, pickedTile.view) : [];

  const beingSetUp = frame.modules.find((m) => m.id === settingUp && setupView(m));

  return (
    <>
    {beingSetUp && (
      <div class="behind over">
        <div class="settings" style={pageVars(look)}><main><SetupPage module={beingSetUp} back={`Arrange ${called}`} onBack={() => setSettingUp(null)} /></main></div>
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
            {!phone && <button class="quiet" aria-pressed={picked === "screen"} onClick={() => setPicked(picked === "screen" ? null : "screen")}>Screen and spacing</button>}
          </>
        )}
        <span class="gap" role="status">{message}</span>
        <button class="primary" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save"}</button>
      </header>

      <div class="room" ref={room} onPointerDown={(e) => e.target === e.currentTarget && setPicked(null)}>
        <div class={phone ? "canvas on-phone" : "canvas"} style={{ ...spaced.vars, "--cell": `${cell}px`, width: `${size.w}px`, height: `${size.h}px`, colorScheme: look.dark ? "dark" : "light" }}>
          <div class="ground" ref={ground} style={{ left: `${side === "left" ? deep * cell : 0}px`, top: `${side === "top" ? deep * cell : 0}px`, width: `${area.w}px`, height: `${area.h}px` }}>
          <div class="cells" style={phone ? { height: `${Math.max(area.h, long * cell)}px` } : {}} onPointerDown={() => setPicked(null)} />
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
                  onClick={() => setPicked(t.id)} onFocus={() => setPicked(t.id)} onKeyDown={(e) => key(e, t)}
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
            <span style={tileVars({ ...look, cards: undefined })}>{onBar(frame.modules, draft.bar, phone ? phoneView : undefined).map((m) => <ModuleIcon key={m.id} module={m} />)}</span>
          </button>
        </div>
      </div>

      <aside>
        {picked === "bar" ? (
          <BarPanel phone={phone} bar={draft.bar} modules={frame.modules} onChange={(bar) => change({ bar })} onMove={(to) => reshape({ bar: { ...draft.bar, side: to } })} onDone={() => setPicked(null)} />
        ) : picked === "screen" ? (
          <ScreenPanel name={on?.name} screen={draft.screen} grid={draft.grid} space={draft.space} onChange={reshape} onDone={() => setPicked(null)}
            onSpace={(next) => change({ space: { ...draft.space, ...next } }, `space ${Object.keys(next)}`)}
            small={<SmallWall frame={{ ...frame, ...draft }} look={spaced} spacing={draft.space} most={{ w: 240, h: 240 }} />} />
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
            {!theirs && setupView(pickedModule) && (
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
            <button class="danger" onClick={() => remove(pickedTile.id)}>{phone ? "Take off this page" : `Take off ${called}`}</button>
          </>
        ) : (
          <>
            <section>
              <h2>{theirs ? `Add to ${theirs.name}` : phone ? "Add to the home page" : `Add to ${called}`}</h2>
              <p class="hint">Press a view to add it. {phone ? "Press a tile to change it, then drag it to move it. The page scrolls, so there's always room below." : "Drag tiles to move them, and press one to change it."}</p>
              <Library modules={frame.modules} look={look} shape={shape} verb="Add" onPick={add} />
            </section>
            {tray.length > 0 && (
              <section>
                <h2>Doesn't fit</h2>
                <p class="hint">Kept here until there's room. Not shown on {called}.</p>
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
              <p class="hint">{phone ? "Hide" : "Move it, hide"} icons you don't need, or change their order.</p>
              <button class="quiet" onClick={() => setPicked("bar")}>Change the icon bar</button>
            </section>
            {phone && !theirs && (
              <section>
                <h2>On your phone</h2>
                <p class="hint">Open <b>{location.host}/m</b> in its browser and sign in. To keep it like an app on an iPhone, press Share, then Add to Home Screen. On Android, it's in the browser's menu.</p>
              </section>
            )}
          </>
        )}
      </aside>
    </div>
    </>
  );
}
