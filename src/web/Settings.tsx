import { useEffect, useRef, useState } from "preact/hooks";
import type { FrameState, LinkedPhone, Newer, Screen } from "../contract.ts";
import { setupView } from "../layout.ts";
import { type Worn, pageVars } from "../themes.ts";
import { type ApiError, api } from "./api.ts";
import { type Added, AddPage } from "./AddPage.tsx";
import { Assistants } from "./Assistants.tsx";
import { type KeyList, Keys } from "./Keys.tsx";
import { LookPage, type Part } from "./LookPage.tsx";
import { LookRows } from "./LookRows.tsx";
import { ModulePage } from "./ModulePage.tsx";
import { isWaiting } from "./Needs.tsx";
import { Icon, ModuleIcon, Page, useWork } from "./parts.tsx";
import { PeoplePage } from "./PeoplePage.tsx";
import { ScreensPage } from "./ScreensPage.tsx";
import { SetupPage } from "./SetupPage.tsx";

/** The wall, one's own phone, someone else's, or another screen. */
export type Arranged = "wall" | "phone" | LinkedPhone | Screen;
export const isScreen = (what: Arranged | undefined): what is Screen => typeof what === "object" && "space" in what;

interface Props {
  frame: FrameState;
  look: Worn;
  person: { id: string; name: string };
  /** Opened by a module, to set itself up, and the way back to where that was. */
  start?: { module: string; back: string; onBack(): void };
  onArrange(what: Arranged): void;
  /** What was just arranged: it opens there. */
  last?: Arranged;
  /** Where closing goes. */
  home?: string;
  onClose(): void;
  onSignedOut(): void;
}

type Tab = "screens" | "modules" | "look" | "people" | "services";
const MENU: [Tab, Parameters<typeof Icon>[0]["name"], string, string][] = [
  ["screens", "screens", "Screens", "The wall, your phone and others"],
  ["modules", "modules", "Modules", "Add, update and set up"],
  ["look", "themes", "Look", "Themes and seasons"],
  ["people", "people", "People", "Family and their phones"],
  ["services", "plug", "AI and keys", "Keys and assistants"],
];

/** Setting the frame up, laid out for a computer: a menu, and one thing next to it. */
export function Settings({ frame, look, person, start, home = "the wall", last, onArrange, onClose, onSignedOut }: Props) {
  const whose = typeof last === "object" && !isScreen(last) ? last.person : undefined;
  const [tab, setTab] = useState<Tab>(start ? "modules" : whose ? "people" : "screens");
  /** The screen whose page is open, or "" for a new one. */
  const [screen, setScreen] = useState<string | null>(isScreen(last) ? last.id : null);
  /** The module whose page is open. */
  const [about, setAbout] = useState<string | null>(start?.module ?? null);
  /** Whether that's its setup screen, and if so, whether going back leaves Settings. */
  const [setUp, setSetUp] = useState<"start" | "here" | null>(start ? "start" : null);
  const [updates, setUpdates] = useState<Record<string, Newer>>({});
  const [keys, setKeys] = useState<KeyList | null>(null);
  const loadKeys = () => api("GET", "/api/keys").then(setKeys);
  // Also after another screen changed one.
  useEffect(() => void loadKeys().catch(() => {}), [frame]);
  const { busy, error, run } = useWork();
  const installed = [...frame.modules, ...frame.themes].map((m) => `${m.id} ${m.hash} ${m.link}`).join();
  useEffect(() => {
    let current = true;
    // Not being able to check only means there's nothing to show.
    api("GET", "/api/updates").then((found) => current && setUpdates(found), () => {});
    return () => void (current = false);
  }, [installed]);
  const show = (id: string | null, setting = false) => {
    setAbout(id);
    setSetUp(setting ? "here" : null);
  };
  const [adding, setAdding] = useState(false);
  /** What's open inside Look. */
  const [part, setPart] = useState<Part | null>(null);
  const go = (to: Tab, inside: Part | null = null) => {
    setTab(to);
    setPart(inside);
    setAdding(false);
    setScreen(null);
    show(null);
  };
  const toAdd = () => {
    go("modules");
    setAdding(true);
  };
  /** To where something that was added is set up or chosen. A new module starts with its setup, if it has any. */
  const toAdded = ({ kind, id }: Added, fresh: boolean) => {
    go(kind === "module" ? "modules" : "look", kind === "seasons" ? "seasons" : null);
    if (kind === "module") show(id, fresh);
  };
  const module = tab === "modules" ? frame.modules.find((m) => m.id === about) : undefined;
  // On a phone the menu and what's under it scroll together, and another page starts at its top.
  const page = `${tab} ${part} ${adding} ${screen} ${module?.id} ${setUp}`;
  const shown = useRef<string | null>(start ? null : page);
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    if (shown.current !== page) main.current!.scrollIntoView({ block: "start" });
    shown.current = page;
  }, [page]);
  /** Everything that has something newer, by what the frame calls it in `updates`. */
  const old = [
    ...frame.modules.map((m) => ({ id: m.id, name: m.name, get: () => api("POST", `/api/modules/${m.id}/update`) })),
    ...frame.themes.map((t) => ({ id: `theme:${t.id}`, name: t.name, get: () => api("POST", "/api/themes", { link: t.link }) })),
  ].filter((x) => updates[x.id]);
  const waiting = old.length;
  /** How far updating all of them is. */
  const [round, setRound] = useState<{ at: number; of: number; name: string } | null>(null);
  const updateAll = () => run("updates", async () => {
    const failed: string[] = [];
    try {
      for (const [i, { id, name, get }] of old.entries()) {
        setRound({ at: i + 1, of: old.length, name });
        try {
          await get();
          setUpdates(({ [id]: _, ...rest }) => rest);
        } catch (e) {
          // One that can't be updated doesn't hold up the others. Without a server, none of them can.
          if (!(e as ApiError).status) throw e;
          failed.push(`${name} wasn't updated: ${(e as Error).message}`);
        }
      }
    } finally {
      setRound(null);
    }
    if (failed.length) throw new Error(failed.join("\n"));
  });

  return (
    <div class="behind">
    <div class="settings" style={pageVars(look)}>
      <nav aria-label="Settings">
        <button class="up" onClick={onClose}><Icon name="back" /> Back to {home}</button>
        {MENU.map(([id, icon, name, about]) => (
          <button key={id} aria-current={tab === id ? "page" : undefined} onClick={() => go(id)}>
            <Icon name={icon} /> <span>{name}<small>{about}</small></span>
            {id === "modules" && waiting > 0 && <span class="badge" aria-label={`${waiting} to update`}>{waiting}</span>}
          </button>
        ))}
      </nav>
      <main key={page} ref={main}>
        {module && setUp && setupView(module) ? (
          <SetupPage module={module} {...(setUp === "start" && start ? { back: start.back, onBack: start.onBack } : { back: module.name, onBack: () => show(module.id) })} />
        ) : module ? (
          <ModulePage module={module} frame={frame} newer={updates[module.id]} keys={keys} onKeys={loadKeys} onScreensaver={() => go("look", "screensaver")} onSetup={() => show(module.id, true)} onBack={() => show(null)} />
        ) : tab === "modules" && adding ? (
          <AddPage frame={frame} onOpen={toAdded} onBack={() => setAdding(false)} />
        ) : tab === "modules" ? (
          <Page title="Modules">
            {(round || waiting > 0) && (
              <div class="notice">
                <span role="status">{round
                  ? <><b>Updating {round.name}</b>{round.of > 1 && `, ${round.at} of ${round.of}`}</>
                  : <><b>{waiting === 1 ? `${old[0].name} has a newer version` : `${waiting} have a newer version`}.</b> Your tiles and what's saved stay.</>}</span>
                <button class="primary" disabled={!!busy} onClick={updateAll}>{round ? "Updating…" : waiting === 1 ? "Update" : "Update all"}</button>
              </div>
            )}
            {error && <p class="error lines" role="alert">{error}</p>}
            <ul class="rows">
              {frame.modules.map((m) => (
                <li key={m.id}>
                  <button onClick={() => show(m.id)}>
                    <ModuleIcon module={m} />
                    <span class="what"><b>{m.name}{m.addresses.some((a) => a.senders.length) && <em class="open">Open to the internet</em>}</b></span>
                    {m.error ? <span class="error">Not running</span> : isWaiting(m) ? <span class="error">Needs a key</span> : m.helpers.some((h) => h.state === "new" && !h.optional) ? <span class="error">Needs its helper</span> : m.uses && !m.may ? <span class="error">Choose what it may use</span> : updates[m.id] && <span class="badge">Update</span>}
                    <Icon name="next" />
                  </button>
                </li>
              ))}
            </ul>
            <div class="last"><button class="quiet add" onClick={() => setAdding(true)}><Icon name="plus" /> Add</button></div>
            <LookRows frame={frame} updates={updates} onLook={(part) => go("look", part)} />
          </Page>
        ) : tab === "screens" ? (
          <ScreensPage frame={frame} open={screen} onOpen={setScreen} onArrange={onArrange} onScreensaver={() => go("look", "screensaver")} />
        ) : tab === "look" ? (
          <LookPage frame={frame} part={part} onOpen={setPart} onAdd={toAdd} />
        ) : tab === "people" ? (
          <PeoplePage frame={frame} me={person.id} start={whose} onArrange={onArrange} onSignedOut={onSignedOut} />
        ) : (
          <Page title="AI and keys">
            <Keys list={keys} modules={frame.modules} onChanged={loadKeys} />
            <Assistants modules={frame.modules} />
          </Page>
        )}
      </main>
    </div>
    </div>
  );
}
