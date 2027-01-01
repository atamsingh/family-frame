import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { InstalledModule } from "../contract.ts";
import { PHONE, boxOf, closeUp, isPlaced, onBar, phoneOf, phoneView, setupView } from "../layout.ts";
import { pageVars, tileVars } from "../themes.ts";
import { Builder } from "./Builder.tsx";
import { ModuleView, lettersOf } from "./ModuleView.tsx";
import { ModuleIcon } from "./parts.tsx";
import { usePages } from "./pages.ts";
import { type Arranged, Settings, isScreen } from "./Settings.tsx";
import { OnlySetup } from "./SetupPage.tsx";
import { useFrame, useScreen } from "./useFrame.ts";
import { setOwner } from "./who.ts";
import { WhoDialog } from "./WhoDialog.tsx";

/** The frame's own pages. Not a module's id, which can't have a colon. */
const SETTINGS = ":settings", WALL = ":wall", HOME = ":home", SETUP = ":setup ";
/** In pixels: the space at the sides, the icon bar, and how wide it gets on a tablet or a phone on its side. */
const EDGE = 8, BAR = 62, WIDEST = 520;

/**
 * The frame on someone's own phone, at /m: a home page they arrange like the wall, and every module's full page behind
 * an icon on the bar. A page has the phone's own cells, so text is as large as in a tile. With `linked`, it's someone who came in with a
 * link: the server gives them only their pages, and there's no Settings.
 */
export function Phone({ person, linked = false, onSignedOut }: { person: { id: string; name: string }; linked?: boolean; onSignedOut(): void }) {
  // Before anything on it can ask who's there.
  useMemo(() => setOwner(person.id), [person.id]);
  const { frame, online, look } = useFrame(onSignedOut, linked);
  const [at, setOpenOnly] = usePages((page) => !linked && (page === WALL || page === HOME));
  // The address could say anything.
  const open = linked && at?.startsWith(":") && !(at.startsWith(SETUP) && frame?.maySetUp) ? null : at;
  /** What's being arranged, and then where Settings goes back to. */
  const [arranging, setArranging] = useState<Arranged>();
  /** Shown for a moment, over the page. */
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    const timer = note && setTimeout(() => setNote(null), 4000);
    return () => clearTimeout(timer || undefined);
  }, [note]);
  /** The tile that opened it, if one did, and what that gave to the page. */
  const [opener, setOpener] = useState<string | null>(null);
  const handed = useRef<unknown>(null);
  const [filling, setFilling] = useState(false);
  const setOpen = (page: string | null, tile: string | null = null, given: unknown = null) => {
    handed.current = given;
    setFilling(false);
    setOpener(tile);
    setOpenOnly(page);
  };
  /** Back to what opened the setup screen: the home page, or a full page. */
  const comeBack = useRef<{ back: string; onBack(): void } | null>(null);

  const screen = useScreen();
  const width = Math.min(screen.w, WIDEST);
  const cell = Math.max(1, Math.floor((width - 2 * EDGE) / PHONE.cols));
  // A keyboard or the browser's own bars can make the page shorter or taller. A page that's open isn't drawn again for that: it
  // would jump, and lose what's being typed.
  const tallest = useRef({ w: 0, h: 0 });
  if (tallest.current.w !== screen.w || (tallest.current.h < screen.h && !open)) tallest.current = screen;
  const rows = Math.max(4, Math.floor((tallest.current.h - BAR - EDGE) / cell));
  useLayoutEffect(() => document.documentElement.style.setProperty("--cell", `${cell}px`), [cell]);

  useEffect(() => {
    if (look) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", look.vars["--bg"]);
  }, [look]);
  // When its keyboard closes, an iPhone can leave the page scrolled up.
  useEffect(() => {
    const down = () => setTimeout(() => scrollTo(0, 0), 50);
    addEventListener("focusout", down);
    return () => removeEventListener("focusout", down);
  }, []);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => bar.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" }), [open, !frame]);
  /** Icons fade out on a side where there are more. */
  const fade = () => {
    const el = bar.current;
    if (!el) return;
    el.dataset.before = String(el.scrollLeft > 4);
    el.dataset.after = String(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };
  useEffect(fade);

  if (!frame || !look) return <p class="waiting">{online ? "Loading…" : "Can't reach the server."}</p>;
  const close = () => setOpen(null);
  const settingUp = open?.startsWith(SETUP) ? { module: open.slice(SETUP.length), ...(comeBack.current ?? { back: "Home", onBack: close }) } : undefined;
  const only = linked && settingUp && frame.modules.find((m) => m.id === settingUp.module);
  if (only && setupView(only)) return <OnlySetup module={only} look={look} back={settingUp.back} onBack={settingUp.onBack} />;
  if (!linked && (open === SETTINGS || settingUp)) return <Settings frame={frame} look={look} person={person} start={settingUp} home="home" last={arranging} onArrange={(what) => { setArranging(what); setOpen(what === "wall" || isScreen(what) ? WALL : HOME, SETTINGS); }} onClose={() => { setArranging(undefined); close(); }} onSignedOut={onSignedOut} />;
  if (!linked && (open === WALL || open === HOME)) return <Builder key={open} what={arranging ?? (open === WALL ? "wall" : "phone")} frame={frame} look={look} back={opener === SETTINGS ? "settings" : "home"} onDone={() => setOpen(opener === SETTINGS ? SETTINGS : null)} />;

  const mine = phoneOf(frame);
  const byId = new Map(frame.modules.map((m) => [m.id, m]));
  const shown = (t: { module: string; view: string }) => byId.get(t.module)?.views.some((v) => v.id === t.view);
  const tiles = closeUp(mine.tiles.filter(shown)).filter(isPlaced).sort((a, b) => a.y - b.y || a.x - b.x);
  const opened = open ? byId.get(open) : undefined;
  const page = opened && phoneView(opened);
  // Opened from the bar, a page shows what the module's first tile does: one here, or else one on the wall.
  const from = opened && (tiles.find((t) => t.id === opener) ?? [...tiles, ...frame.tiles.filter(isPlaced).filter(shown).sort((a, b) => a.y - b.y || a.x - b.x)].find((t) => t.module === opened.id));
  /** A page is there again afterwards, as it was. */
  const openSetup = (m: InstalledModule, page = false) => {
    if (!setupView(m)) return;
    if (!frame.maySetUp) return setNote(`Ask ${frame.people.find((p) => p.signsIn)?.name ?? "whoever looks after the frame"} to set that up.`);
    const [tile, given] = [opener, handed.current];
    comeBack.current = page ? { back: m.name, onBack: () => setOpen(m.id, tile, given) } : { back: "Home", onBack: close };
    setOpen(SETUP + m.id);
  };

  return (
    <div class="phone" style={{ "--cell": `${cell}px`, "--ff-column": `${cell * PHONE.cols}px`, "--ff-edge": `${EDGE}px`, "--ff-bar-height": `${BAR}px` }}>
      <main class="home" data-covered={!!page} inert={!!page}>
        <div style={{ gridTemplateRows: `repeat(${Math.max(1, ...tiles.map((t) => boxOf(t).y + boxOf(t).h))}, ${cell}px)` }}>
          {tiles.map((t, i) => {
            const m = byId.get(t.module)!;
            const { x, y, w, h } = boxOf(t);
            return (
              <div key={t.id} class="tile" role="region" aria-label={m.name} data-size={t.size} style={{ gridArea: `${y + 1} / ${x + 1} / span ${h} / span ${w}`, ...lettersOf(t.text), ...tileVars(look, i) }}>
                <ModuleView
                  module={m} view={t.view} size={t.size} cols={w} rows={h} cell={cell} settings={t.settings} text={t.text}
                  openFull={(given) => phoneView(m) && setOpen(m.id, t.id, given)} openSetup={() => openSetup(m)} maySetUp={frame.maySetUp} close={close}
                />
              </div>
            );
          })}
        </div>
        {tiles.length === 0 && (
          <div class="empty">
            <h1>{linked && !frame.modules.length ? "Nothing to open here yet" : "Your home page is empty"}</h1>
            {!linked && <button class="primary" onClick={() => setOpen(HOME)}>Arrange it</button>}
          </div>
        )}
      </main>

      {page && (
        <div class="page" data-filling={filling} style={pageVars(look)}>
          <ModuleView
            key={`${opened.id} ${from?.id}`} module={opened} view={page.id} size={page.sizes.includes("away") ? "away" : "full"} cols={PHONE.cols} rows={rows} cell={cell} settings={from?.settings}
            openFull={() => {}} openSetup={() => openSetup(opened, true)} maySetUp={frame.maySetUp} close={close} opened={handed.current} fillScreen={setFilling}
          />
        </div>
      )}

      {(!online || note) && <p class="offline" role="status">{online ? note : "Reconnecting…"}</p>}
      <nav class="bar" aria-label="Pages" inert={filling} style={tileVars({ ...look, cards: undefined })}>
        <button aria-current={!page ? "page" : undefined} aria-label="Home" onClick={close}>
          <svg viewBox="0 0 24 24"><path d="M12 3.200L3 11v9.500h6.500V14h5v6.500H21V11z" /></svg>
        </button>
        <div class="pages" ref={bar} onScroll={fade}>
          {onBar(frame.modules, mine.bar, phoneView).map((m) => (
            <button key={m.id} aria-current={open === m.id ? "page" : undefined} aria-label={m.name} onClick={() => setOpen(m.id)}><ModuleIcon module={m} /></button>
          ))}
        </div>
        {!linked && (
          <button aria-label="Settings" onClick={() => setOpen(SETTINGS)}>
            <svg viewBox="0 0 24 24"><path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>
          </button>
        )}
      </nav>
      <WhoDialog people={frame.people} />
    </div>
  );
}
