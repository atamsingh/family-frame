import { useEffect, useRef, useState } from "preact/hooks";
import type { FrameState, LinkedPhone, Newer } from "../contract.ts";
import { setupView } from "../layout.ts";
import { type Worn, pageVars } from "../themes.ts";
import { type ApiError, api } from "./api.ts";
import { AssistantsPage } from "./AssistantsPage.tsx";
import { FamilyPage } from "./FamilyPage.tsx";
import { type KeyList, KeysPage } from "./KeysPage.tsx";
import { ModulePage } from "./ModulePage.tsx";
import { isWaiting } from "./Needs.tsx";
import { AddLink, Icon, ModuleIcon, Page, useWork } from "./parts.tsx";
import { PhonesPage } from "./PhonesPage.tsx";
import { ScreensaverPage } from "./ScreensaverPage.tsx";
import { SeasonsPage } from "./SeasonsPage.tsx";
import { SetupPage } from "./SetupPage.tsx";
import { ThemesPage } from "./ThemesPage.tsx";

/** The wall, one's own phone, or someone else's. */
export type Arranged = "wall" | "phone" | LinkedPhone;

interface Props {
  frame: FrameState;
  look: Worn;
  person: { id: string; name: string };
  /** Opened by a module, to set itself up, and the way back to where that was. */
  start?: { module: string; back: string; onBack(): void };
  onArrange(what: Arranged): void;
  /** The page it opens on. */
  first?: Tab;
  /** Where closing goes. */
  home?: string;
  onClose(): void;
  onSignedOut(): void;
}

type Tab = "modules" | "themes" | "seasons" | "screensaver" | "keys" | "assistants" | "phones" | "family";

/** Setting the frame up, laid out for a computer: a menu, and one thing next to it. */
export function Settings({ frame, look, person, start, home = "the wall", first = "modules", onArrange, onClose, onSignedOut }: Props) {
  const [tab, setTab] = useState<Tab>(first);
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
  const installed = frame.modules.map((m) => `${m.id} ${m.hash} ${m.link}`).join();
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
  const go = (to: Tab) => {
    setTab(to);
    show(null);
  };
  /** Where adding a key started, to go back to. */
  const asking = tab === "keys" ? frame.modules.find((m) => m.id === about) : undefined;
  const module = tab === "modules" ? frame.modules.find((m) => m.id === about) : undefined;
  // On a phone the menu and what's under it scroll together, and another page starts at its top.
  const page = `${tab} ${module?.id} ${setUp}`;
  const shown = useRef<string | null>(start ? null : page);
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    if (shown.current !== page) main.current!.scrollIntoView({ block: "start" });
    shown.current = page;
  }, [page]);
  const old = frame.modules.filter((m) => updates[m.id]);
  const waiting = old.length;
  /** How far updating all of them is. */
  const [round, setRound] = useState<{ at: number; of: number; name: string } | null>(null);
  const updateAll = () => run("updates", async () => {
    const failed: string[] = [];
    try {
      for (const [i, { id, name }] of old.entries()) {
        setRound({ at: i + 1, of: old.length, name });
        try {
          await api("POST", `/api/modules/${id}/update`);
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
        <button onClick={() => onArrange("wall")}><Icon name="wall" /> Arrange the wall</button>
        <button onClick={() => onArrange("phone")}><Icon name="phone" /> Arrange the phone</button>
        <button aria-current={tab === "modules" ? "page" : undefined} onClick={() => go("modules")}><Icon name="modules" /> Modules {waiting > 0 && <span class="badge" aria-label={`${waiting} to update`}>{waiting}</span>}</button>
        <button aria-current={tab === "themes" ? "page" : undefined} onClick={() => go("themes")}><Icon name="themes" /> Themes</button>
        <button aria-current={tab === "seasons" ? "page" : undefined} onClick={() => go("seasons")}><Icon name="season" /> Seasons</button>
        <button aria-current={tab === "screensaver" ? "page" : undefined} onClick={() => go("screensaver")}><Icon name="moon" /> Screensaver</button>
        <button aria-current={tab === "keys" ? "page" : undefined} onClick={() => go("keys")}><Icon name="key" /> Keys</button>
        <button aria-current={tab === "assistants" ? "page" : undefined} onClick={() => go("assistants")}><Icon name="assistant" /> Assistants</button>
        <button aria-current={tab === "phones" ? "page" : undefined} onClick={() => go("phones")}><Icon name="phones" /> Phones</button>
        <button aria-current={tab === "family" ? "page" : undefined} onClick={() => go("family")}><Icon name="person" /> Family</button>
      </nav>
      <main key={page} ref={main}>
        {module && setUp && setupView(module) ? (
          <SetupPage module={module} {...(setUp === "start" && start ? { back: start.back, onBack: start.onBack } : { back: module.name, onBack: () => show(module.id) })} />
        ) : module ? (
          <ModulePage module={module} frame={frame} newer={updates[module.id]} keys={keys} onAddKey={() => setTab("keys")} onScreensaver={() => go("screensaver")} onSetup={() => show(module.id, true)} onBack={() => show(null)} />
        ) : tab === "modules" ? (
          <Page title="Modules">
            {(round || waiting > 0) && (
              <div class="notice">
                <span role="status">{round
                  ? <><b>Updating {round.name}</b>{round.of > 1 && `, ${round.at} of ${round.of}`}</>
                  : <><b>{waiting === 1 ? `${old[0].name} has a newer version` : `${waiting} modules have a newer version`}.</b> Your tiles and what {waiting === 1 ? "it" : "they"} saved stay.</>}</span>
                <button class="primary" disabled={!!busy} onClick={updateAll}>{round ? "Updating…" : waiting === 1 ? "Update" : "Update all"}</button>
              </div>
            )}
            {error && <p class="error lines" role="alert">{error}</p>}
            <ul class="rows">
              {frame.modules.map((m) => (
                <li key={m.id}>
                  <button onClick={() => show(m.id)}>
                    <ModuleIcon module={m} />
                    <span class="what"><b>{m.name}{m.addresses.some((a) => a.senders.length) && <em class="open">Open to the internet</em>}</b><small>{m.description}</small></span>
                    {m.error ? <span class="error">Not running</span> : isWaiting(m) ? <span class="error">Needs a key</span> : m.helpers.some((h) => h.state === "new" && !h.optional) ? <span class="error">Needs its helper</span> : m.uses && !m.may ? <span class="error">Choose what it may use</span> : updates[m.id] && <span class="badge">Update</span>}
                    <Icon name="next" />
                  </button>
                </li>
              ))}
            </ul>
            <div class="last">
              <AddLink what="module" hint="Only add modules you trust. They can read and change this frame's data."
                onAdd={async (link) => {
                  const { id } = await api("POST", "/api/modules", { link });
                  // A new one starts with its setup, if it has any.
                  show(id, !frame.modules.some((m) => m.id === id));
                }} />
              {frame.available.map((a) => (
                <button key={a.link} class="quiet add" disabled={!!busy} onClick={() => run(a.link, () => api("POST", "/api/modules", { link: a.link }))}><Icon name="plus" /> Add {a.name}</button>
              ))}
            </div>
          </Page>
        ) : tab === "themes" ? (
          <ThemesPage frame={frame} onSeasons={() => go("seasons")} />
        ) : tab === "seasons" ? (
          <SeasonsPage frame={frame} />
        ) : tab === "screensaver" ? (
          <ScreensaverPage frame={frame} />
        ) : tab === "keys" ? (
          <KeysPage list={keys} modules={frame.modules} back={asking?.name} onBack={asking && (() => setTab("modules"))} onChanged={loadKeys} />
        ) : tab === "assistants" ? (
          <AssistantsPage modules={frame.modules} />
        ) : tab === "phones" ? (
          <PhonesPage frame={frame} me={person.id} onArrange={onArrange} />
        ) : (
          <FamilyPage frame={frame} person={person} onSignedOut={onSignedOut} />
        )}
      </main>
    </div>
    </div>
  );
}
