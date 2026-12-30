import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { FrameState, InstalledModule } from "../contract.ts";
import { boxOf, fitGrid, fullView, gridFor, isPlaced, onBar, screensaverOf, setupView, wallFor } from "../layout.ts";
import { ApiError, api, goLive, refreshAll } from "./api.ts";
import { AS_IT_IS, pageVars, tileVars } from "../themes.ts";
import { Builder } from "./Builder.tsx";
import { ModuleView, lettersOf } from "./ModuleView.tsx";
import { Screensaver } from "./Screensaver.tsx";
import { Settings } from "./Settings.tsx";
import { idleFor, isLeft, isWriting, stir } from "./idle.ts";
import { forgetRemoved } from "./saved.ts";
import { sameThemes, useFonts, useTheme } from "./theme.ts";
import { alwaysHere, setFamily } from "./who.ts";
import { WhoButton, WhoDialog } from "./WhoDialog.tsx";

/** Not a module's id, which can't have a #. */
const SAVER = "#screensaver";
/** In front of the id of the module that's being set up. */
const SETUP = "#setup ";

/**
 * The page's own size. Not innerWidth: a touch browser zooms out to fit anything too wide and then reports that wider
 * size, so after a rotation the wall would stay drawn for the old one.
 */
function useScreen() {
  const measure = () => ({ w: document.documentElement.clientWidth, h: document.documentElement.clientHeight });
  const [screen, setScreen] = useState(measure);
  useEffect(() => {
    const watch = new ResizeObserver(() => setScreen(measure()));
    watch.observe(document.documentElement);
    return () => watch.disconnect();
  }, []);
  return screen;
}

export function Frame({ person, onSignedOut }: { person: { id: string; name: string }; onSignedOut(): void }) {
  const [frame, setFrame] = useState<FrameState | null>(null);
  const [online, setOnline] = useState(true);
  /** "settings", "builder", SAVER, SETUP and a module's id, or the id of the module whose full page is open. */
  const [open, setOpenOnly] = useState<string | null>(null);
  /** The tile that opened it, if one did, or "settings" for a builder opened from there. */
  const [opener, setOpener] = useState<string | null>(null);
  /** What that tile gave to the page, and whether the page asked to stay. */
  const handed = useRef<unknown>(null);
  const staying = useRef(false);
  /** A full page that has the whole screen, bar and all. */
  const [filling, setFilling] = useState(false);
  const setOpen = (page: string | null, tile: string | null = null, given: unknown = null) => {
    handed.current = given;
    staying.current = false;
    setFilling(false);
    setOpenOnly(page);
    setOpener(tile);
  };
  /** Back to what opened the setup screen: the wall, or a full page. */
  const comeBack = useRef({ back: "The wall", onBack: () => {} });
  const screen = useScreen();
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

  const installed = frame?.modules.map((m) => m.id).join();
  useEffect(() => {
    if (installed !== undefined) void forgetRemoved(installed.split(",")).catch(() => {});
  }, [installed]);

  // A frame from before the family had a time zone gets this screen's.
  useEffect(() => {
    if (frame?.timezone === null) void api("PUT", "/api/timezone", { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, first: true }).catch(() => {});
  }, [frame?.timezone]);

  // A shared screen goes back to the wall by itself. On someone's own, a page stays until they close it.
  // The builder stays too: what's in it isn't saved yet.
  const home = frame?.home ?? 0;
  useEffect(() => {
    if (!home || open === null || open === "builder" || open === SAVER) return;
    stir();
    const timer = setInterval(() => {
      const page = document.querySelector(":is(.page, .setup) > .module-host")?.shadowRoot;
      if (staying.current) return stir();
      // From a setup screen, someone may have gone on to the rest of Settings.
      const inSettings = open === "settings" || (!page && open.startsWith(SETUP));
      if (!alwaysHere() && isLeft(home, inSettings || isWriting(page))) setOpen(null);
    }, 5000);
    return () => clearInterval(timer);
  }, [open, home]);

  // On a shared screen, the screensaver starts from the wall, where a page that's left open ends up too.
  const saver = useMemo(() => frame && screensaverOf(frame), [frame]);
  const after = saver ? frame!.screensaver.after * 60_000 : 0;
  useEffect(() => {
    if (!after || open !== null) return;
    const timer = setInterval(() => !alwaysHere() && idleFor() > after && setOpen(SAVER), 5000);
    return () => clearInterval(timer);
  }, [after, open]);

  // The wall has the shape of its own screen. Any other screen shows that same wall, as big as fits.
  const grid = useMemo(() => {
    const g = gridFor(frame?.screen.w ?? screen.w, frame?.screen.h ?? screen.h, frame?.grid ?? 12);
    return { ...g, ...fitGrid(screen, g, frame?.style ?? AS_IT_IS), size: `${g.cols}x${g.rows}` };
  }, [screen, frame?.screen.w, frame?.screen.h, frame?.grid, frame?.style.edge, frame?.style.gap]);
  // On the root as well, where the theme's own values that depend on the cell are worked out.
  useLayoutEffect(() => document.documentElement.style.setProperty("--cell", `${grid.cell}px`), [grid.cell]);
  if (!frame || !look) return <p class="waiting">{online ? "Loading…" : "Can't reach the server."}</p>;
  const settingUp = open?.startsWith(SETUP) ? { module: open.slice(SETUP.length), ...comeBack.current } : undefined;
  if (open === "settings" || settingUp) return <Settings frame={frame} look={look} person={person} start={settingUp} onArrange={() => setOpen("builder", "settings")} onClose={() => setOpen(null)} onSignedOut={onSignedOut} />;
  if (open === "builder") return <Builder frame={frame} look={look} back={opener === "settings" ? "settings" : "the wall"} onDone={() => setOpen(opener === "settings" ? "settings" : null)} />;

  const { cell } = grid;
  const { cols, rows, bar } = wallFor(frame);
  const { side } = frame.bar;
  const upright = side === "left" || side === "right";
  const skip = side === "left" || side === "top" ? bar : 0;
  const [across, down] = upright ? [grid.cols.slice(skip, skip + cols), grid.rows] : [grid.cols, grid.rows.slice(skip, skip + rows)];
  const px = (lengths: number[]) => `${lengths.reduce((a, b) => a + b, 0)}px`;
  const deep = upright ? grid.cols : grid.rows;
  const byId = new Map(frame.modules.map((m) => [m.id, m]));
  const opened = open ? byId.get(open) : undefined;
  const openedView = opened && fullView(opened);
  const close = () => setOpen(null);
  /** A page is there again afterwards, as it was. */
  const openSetup = (m: InstalledModule, page = false) => {
    if (!setupView(m)) return;
    const [tile, given] = [opener, handed.current];
    comeBack.current = page ? { back: m.name, onBack: () => setOpen(m.id, tile, given) } : { back: "The wall", onBack: () => setOpen(null) };
    setOpen(SETUP + m.id);
  };
  const saving = open === SAVER && saver;
  const tiles = frame.tiles.filter(isPlaced).filter((t) => byId.get(t.module)?.views.some((v) => v.id === t.view));
  // Opened from the bar, a page shows what the module's first tile on the wall does.
  const from = opened && (tiles.find((t) => t.id === opener) ?? tiles.filter((t) => t.module === opened.id).sort((a, b) => a.y - b.y || a.x - b.x)[0]);

  return (
    <div class="frame" data-bar={side} style={{ "--cell": `${cell}px`, "--bar": bar, "--w": px(across), "--h": px(down), "--b": px(skip ? deep.slice(0, bar) : deep.slice(-bar)) }}>
      <main class="wall" data-covered={!!openedView || !!saving} data-grid={grid.size} style={{ gridTemplate: `${down.map((l) => `${l}px`).join(" ")} / ${across.map((l) => `${l}px`).join(" ")}` }}>
        {tiles.map((t, i) => {
          const m = byId.get(t.module)!;
          const { x, y, w, h } = boxOf(t);
          return (
            <section
              key={t.id} class="tile" aria-label={m.name} data-size={t.size}
              style={{ gridArea: `${y + 1} / ${x + 1} / span ${h} / span ${w}`, ...lettersOf(t.text), ...tileVars(look, i) }}
            >
              <ModuleView
                module={m} view={t.view} size={t.size} cols={w} rows={h} cell={cell} settings={t.settings} text={t.text}
                openFull={(given) => fullView(m) && setOpen(m.id, t.id, given)} openSetup={() => openSetup(m)} close={close}
              />
            </section>
          );
        })}
        {tiles.length === 0 && (
          <div class="empty">
            <h1>Your wall is empty</h1>
            {frame.modules.length ? (
              <button class="primary" onClick={() => setOpen("builder")}>Arrange the wall</button>
            ) : (
              <>
                <p>Install a module to put something on it.</p>
                <button class="primary" onClick={() => setOpen("settings")}>Open settings</button>
              </>
            )}
          </div>
        )}
      </main>

      {openedView && (
        <div class="page" data-filling={filling} style={pageVars(look)}>
          <ModuleView
            key={`${opened.id} ${from?.id}`} module={opened} view={openedView.id} size="full" cols={cols} rows={rows} cell={cell} settings={from?.settings}
            openFull={() => {}} openSetup={() => openSetup(opened, true)} close={close} opened={handed.current} stayOpen={(stay) => (staying.current = stay)} fillScreen={setFilling}
          />
        </div>
      )}

      <nav class="bar" aria-label="Pages" inert={!!saving || filling} style={tileVars({ ...look, cards: undefined })}>
        <button aria-current={open === null ? "page" : undefined} aria-label="Wall" onClick={close}>
          <svg viewBox="0 0 24 24"><path d="M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z" /></svg>
        </button>
        {onBar(frame.modules, frame.bar).map((m) => (
          <button key={m.id} aria-current={open === m.id ? "page" : undefined} aria-label={m.name} onClick={() => setOpen(m.id)}>
            {m.hasIcon ? <i class="icon" style={{ "--icon": `url(/module-files/${m.id}/${m.hash}/icon.svg)` }} /> : <span>{m.name[0]}</span>}
          </button>
        ))}
        <span class="gap">{!online && <span class="offline" role="status">Reconnecting…</span>}</span>
        <WhoButton people={frame.people} />
        {saver && (
          <button aria-label="Screensaver" onClick={() => setOpen(SAVER)}>
            <svg viewBox="0 0 24 24"><path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" /></svg>
          </button>
        )}
        <button aria-label="Settings" onClick={() => setOpen("settings")}>
          <svg viewBox="0 0 24 24"><path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>
        </button>
      </nav>
      {saving && <Screensaver key={saving.id} saver={saving} settings={frame.screensaver.settings[saving.id]} screen={screen} cell={cell} onClose={close} />}
      <WhoDialog people={frame.people} />
    </div>
  );
}
