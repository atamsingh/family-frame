import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { InstalledModule } from "../contract.ts";
import { boxOf, fitGrid, fullView, gridFor, isPlaced, onBar, screensaverOf, setupView, wallFor } from "../layout.ts";
import { AS_IT_IS, pageVars, tileVars } from "../themes.ts";
import { Builder } from "./Builder.tsx";
import { ModuleView, lettersOf } from "./ModuleView.tsx";
import { Screensaver } from "./Screensaver.tsx";
import { type Arranged, Settings, isScreen } from "./Settings.tsx";
import { OnlySetup } from "./SetupPage.tsx";
import { idleFor, isLeft, isWriting, stir } from "./idle.ts";
import { useFrame, useScreen } from "./useFrame.ts";
import { alwaysHere } from "./who.ts";
import { WhoButton, WhoDialog } from "./WhoDialog.tsx";

/** Not a module's id, which can't have a #. */
const SAVER = "#screensaver";
/** In front of the id of the module that's being set up. */
const SETUP = "#setup ";
const PHONE = "#phone";

interface Props {
  /** Who's signed in. Nobody is on a screen that came in with a link: the server gives it only its modules, and there's no Settings. */
  person?: { id: string; name: string };
  linked?: boolean;
  /** One of the other screens, by its id. Without one, it's the wall. */
  at?: string | null;
  name?: string;
  onSignedOut(): void;
}

/** The wall, or another screen that's always on. */
export function Frame({ person, linked = false, at = null, name, onSignedOut }: Props) {
  const { frame, all, on, online, look } = useFrame(onSignedOut, linked, at);
  /** What people call it, and with a capital. */
  const [called, Called] = on ? [on.name, on.name] : linked ? [name!, name!] : ["the wall", "The wall"];
  /** "settings", "builder", PHONE for a phone's builder, SAVER, SETUP and a module's id, or the id of the module whose full page is open. */
  const [open, setOpenOnly] = useState<string | null>(null);
  /** The tile that opened it, if one did, or "settings" for a builder opened from there. */
  const [opener, setOpener] = useState<string | null>(null);
  /** What that tile gave to the page, and whether the page asked to stay. */
  const handed = useRef<unknown>(null);
  const staying = useRef(false);
  /** What's being arranged, and then where Settings goes back to. */
  const [arranging, setArranging] = useState<Arranged>();
  /** Shown for a moment, on the bar. */
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    const timer = note && setTimeout(() => setNote(null), 5000);
    return () => clearTimeout(timer || undefined);
  }, [note]);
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

  // A shared screen goes back to the wall by itself. On someone's own, a page stays until they close it.
  // The builder stays too: what's in it isn't saved yet.
  const home = frame?.home ?? 0;
  useEffect(() => {
    if (!home || open === null || open === "builder" || open === PHONE || open === SAVER) return;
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
  if (at && !on) return <div class="door"><h1>There's no screen here</h1><p>It may have been removed, or its address is different.</p><a class="primary" href="/pages">See all screens</a></div>;
  /** From another screen, it opens on that one's page. */
  const toSettings = () => {
    setArranging(on);
    setOpen("settings");
  };
  /** Without one from Settings, it's this screen. */
  const arrange = (what: Arranged = on ?? "wall", from: string | null = null) => {
    setArranging(from ? what : undefined);
    setOpen(what === "wall" || isScreen(what) ? "builder" : PHONE, from);
  };
  if (person && (open === "settings" || settingUp)) return <Settings frame={all!} look={look} person={person} start={settingUp} last={arranging} home={called} onArrange={(what) => arrange(what, "settings")} onClose={() => { setArranging(undefined); setOpen(null); }} onSignedOut={onSignedOut} />;
  if (person && (open === "builder" || open === PHONE)) return <Builder key={open} what={arranging ?? on ?? "wall"} frame={all!} look={look} back={opener === "settings" ? "settings" : called} onDone={() => setOpen(opener === "settings" ? "settings" : null)} />;

  const only = linked && settingUp && frame.modules.find((m) => m.id === settingUp.module);
  if (only) return <OnlySetup module={only} look={look} back={settingUp.back} onBack={settingUp.onBack} />;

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
    if (!frame.maySetUp) return setNote(`Ask ${frame.people.find((p) => p.signsIn)?.name ?? "whoever looks after the frame"} to set that up.`);
    const [tile, given] = [opener, handed.current];
    comeBack.current = page ? { back: m.name, onBack: () => setOpen(m.id, tile, given) } : { back: Called, onBack: () => setOpen(null) };
    setOpen(SETUP + m.id);
  };
  const saving = open === SAVER && saver;
  const tiles = frame.tiles.filter(isPlaced).filter((t) => byId.get(t.module)?.views.some((v) => v.id === t.view));
  // Opened from the bar, a page shows what the module's first tile on the wall does.
  const from = opened && (tiles.find((t) => t.id === opener) ?? tiles.filter((t) => t.module === opened.id).sort((a, b) => a.y - b.y || a.x - b.x)[0]);

  return (
    <div class="frame" data-bar={side} style={{ "--cell": `${cell}px`, "--ff-bar": bar, "--ff-w": px(across), "--ff-h": px(down), "--ff-b": px(skip ? deep.slice(0, bar) : deep.slice(-bar)) }}>
      <main class="wall" data-covered={!!openedView || !!saving} data-grid={grid.size} style={{ gridTemplate: `${down.map((l) => `${l}px`).join(" ")} / ${across.map((l) => `${l}px`).join(" ")}` }}>
        {tiles.map((t, i) => {
          const m = byId.get(t.module)!;
          const { x, y, w, h } = boxOf(t);
          return (
            <div
              key={t.id} class="tile" role="region" aria-label={m.name} data-size={t.size}
              style={{ gridArea: `${y + 1} / ${x + 1} / span ${h} / span ${w}`, ...lettersOf(t.text), ...tileVars(look, i) }}
            >
              <ModuleView
                module={m} view={t.view} size={t.size} cols={w} rows={h} cell={cell} settings={t.settings} text={t.text}
                openFull={(given) => fullView(m) && setOpen(m.id, t.id, given)} openSetup={() => openSetup(m)} maySetUp={frame.maySetUp} close={close}
              />
            </div>
          );
        })}
        {tiles.length === 0 && (
          <div class="empty">
            <h1>{at || linked ? `Nothing on ${called} yet` : "Your wall is empty"}</h1>
            {linked ? null : frame.modules.length ? (
              <button class="primary" onClick={() => arrange()}>Arrange {called}</button>
            ) : at ? <button class="primary" onClick={toSettings}>Choose what it shows</button> : (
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
            openFull={() => {}} openSetup={() => openSetup(opened, true)} maySetUp={frame.maySetUp} close={close} opened={handed.current} stayOpen={(stay) => (staying.current = stay)} fillScreen={setFilling}
          />
        </div>
      )}

      <nav class="bar" aria-label="Pages" inert={!!saving || filling} style={tileVars({ ...look, cards: undefined })}>
        <button aria-current={open === null ? "page" : undefined} aria-label={on || linked ? "Home" : "Wall"} onClick={close}>
          <svg viewBox="0 0 24 24"><path d="M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z" /></svg>
        </button>
        {onBar(frame.modules, frame.bar).map((m) => (
          <button key={m.id} aria-current={open === m.id ? "page" : undefined} aria-label={m.name} onClick={() => setOpen(m.id)}>
            {m.hasIcon ? <i class="icon" style={{ "--icon": `url(/module-files/${m.id}/${m.hash}/icon.svg)` }} /> : <span>{m.name[0]}</span>}
          </button>
        ))}
        <span class="gap">{(!online || note) && <span class="offline" role="status">{online ? note : "Reconnecting…"}</span>}</span>
        <WhoButton people={frame.people} />
        {saver && (
          <button aria-label="Screensaver" onClick={() => setOpen(SAVER)}>
            <svg viewBox="0 0 24 24"><path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" /></svg>
          </button>
        )}
        {!linked && (
          <button aria-label="Settings" onClick={toSettings}>
            <svg viewBox="0 0 24 24"><path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>
          </button>
        )}
      </nav>
      {saving && <Screensaver key={saving.id} saver={saving} settings={frame.screensaver.settings[saving.id]} screen={screen} cell={cell} onClose={close} />}
      <WhoDialog people={frame.people} />
    </div>
  );
}
