import { useRef, useState } from "preact/hooks";
import type { FrameState, InstalledModule, Screen } from "../contract.ts";
import { addressOf } from "../screens.ts";
import { api } from "./api.ts";
import { ModuleTicks, isPrivate, showable } from "./ModuleTicks.tsx";
import { Copyable, MaySetUp, Page, Picked, RemoveButton, useWork, when } from "./parts.tsx";
import { ScreenPreview } from "./Small.tsx";
import { useScreen } from "./useFrame.ts";

const NOTE = "Whoever is at the screen can use these fully, so also add, change and remove things. Modules you add later aren't included.";
const SIZES = [
  { name: "Nest Hub Max", w: 1280, h: 800 }, { name: "Nest Hub", w: 1024, h: 600 }, { name: "iPad, on its side", w: 1180, h: 820 }, { name: "iPad, upright", w: 820, h: 1180 },
  { name: "TV, or a monitor on its side", w: 1920, h: 1080 }, { name: "Monitor, upright", w: 1080, h: 1920 },
];
const OTHER = "other";

/** Another screen: what it's called, how large it is, and what it shows. Everything can be changed later but its address. */
export function NewScreen({ frame, onMade, onBack }: { frame: FrameState; onMade(id: string): void; onBack(): void }) {
  const { clientWidth, clientHeight } = document.documentElement;
  const sizes = [...SIZES, { name: "This screen", w: clientWidth, h: clientHeight }];
  const [name, setName] = useState("");
  /** Follows the name until it's typed itself. */
  const [address, setAddress] = useState<string | null>(null);
  const [size, setSize] = useState("0");
  const [own, setOwn] = useState({ w: "1280", h: "800" });
  const [pages, setPages] = useState(() => showable(frame.modules).filter((m) => !isPrivate(m)).map((m) => m.id));
  const { busy, error, run } = useWork();
  const id = address ?? addressOf(name);
  const screen = size === OTHER ? { w: Number(own.w), h: Number(own.h) } : { w: sizes[Number(size)].w, h: sizes[Number(size)].h };
  return (
    <Page title="Add a screen" back="Screens" onBack={onBack}>
      <form class="fields card" onSubmit={async (e) => { e.preventDefault(); const made = await run("add", () => api<{ id: string }>("POST", "/api/screens", { id, name, screen, pages })); if (made) onMade(made.id); }}>
        <div>
          <label for="screen-name">Name</label>
          <input id="screen-name" required maxLength={40} autocomplete="off" placeholder="Nest Hub" value={name} onInput={(e) => setName(e.currentTarget.value)} />
        </div>
        <div>
          <label for="screen-address">Address</label>
          <input id="screen-address" required maxLength={30} autocomplete="off" autocapitalize="off" spellcheck={false} value={id} onInput={(e) => setAddress(e.currentTarget.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))} />
          <small>{location.host}/pages/{id || "…"}</small>
        </div>
        <div>
          <label for="screen-size">Size</label>
          <select id="screen-size" value={size} onChange={(e) => setSize(e.currentTarget.value)}>
            {sizes.map((s, i) => <option key={s.name} value={String(i)}>{s.name} ({s.w} × {s.h})</option>)}
            <option value={OTHER}>Another size</option>
          </select>
          {size === OTHER && (
            <div class="sides">
              {(["w", "h"] as const).map((side) => <input key={side} type="number" required min={200} max={10000} aria-label={side === "w" ? "Width in pixels" : "Height in pixels"} value={own[side]} onInput={(e) => setOwn({ ...own, [side]: e.currentTarget.value })} />)}
            </div>
          )}
          <small>Not sure? Open this page on that screen and choose This screen.</small>
        </div>
        <Picked open label="What it shows" names={[]} none=""><ModuleTicks modules={frame.modules} pages={pages} onChange={setPages} note={NOTE} /></Picked>
        {error && <p class="error" role="alert">{error}</p>}
        <div class="last">
          <button class="primary" disabled={!!busy}>{busy ? "Adding…" : "Add"}</button>
          <button type="button" class="quiet" disabled={!!busy} onClick={onBack}>Cancel</button>
        </div>
      </form>
    </Page>
  );
}

/** One of the screens besides the wall and one's own phone. */
export function ScreenPage({ screen: s, frame, onArrange, onBack }: { screen: Screen; frame: FrameState; onArrange(): void; onBack(): void }) {
  const { w: width } = useScreen();
  const [name, setName] = useState(s.name);
  const [pages, setPages] = useState(s.pages);
  /** Only here, and only until the page is closed: the frame doesn't keep it. */
  const [link, setLink] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const { busy, error, run } = useWork();
  /** One at a time, so quick ticks end up as the last one. */
  const line = useRef(Promise.resolve<unknown>(null));
  const tick = (next: string[]) => {
    setPages(next);
    line.current = line.current.then(() => run("save", async () => (await api("PUT", `/api/screens/${s.id}`, { name: s.name, pages: next }), true))).then((ok) => ok || setPages(s.pages));
  };
  const makeLink = () => run("link", async () => {
    setLink((await api("POST", `/api/screens/${s.id}/link`)).link);
    setSure(false);
  });
  return (
    <Page title={s.name} back="Screens" onBack={onBack}>
      <div class="screens">
        <button onClick={onArrange}><ScreenPreview frame={frame} on={s} most={{ w: Math.min(480, width - 80), h: 300 }} /><b>Arrange</b></button>
      </div>
      <div class="fields card">
        <div>
          <b>Where you're signed in, open</b>
          <Copyable text={`${location.origin}/pages/${s.id}`} />
        </div>
        <div>
          <b>Without signing in</b>
          {link ? (
            <>
              <Copyable text={link} />
              <small>Open it on that screen and leave it there. Whoever has it can use what's ticked below, and nothing else. You only see it now, but you can always make a new one.</small>
            </>
          ) : s.linked ? <small>It has a link, {when(s.used)}.</small> : <small>A link opens only this screen and what's ticked below.</small>}
          {sure ? (
            <div class="sure">
              <p>The link it has now stops working right away.</p>
              <button class="primary" disabled={!!busy} onClick={() => void makeLink()}>Make a new link</button>
              <button class="quiet" disabled={!!busy} onClick={() => setSure(false)}>Keep it</button>
            </div>
          ) : (
            <div class="last">
              <button class="quiet" disabled={!!busy} onClick={() => (s.linked ? setSure(true) : void makeLink())}>{s.linked ? "New link" : "Make a link"}</button>
              {s.linked && <RemoveButton name="link" note="A screen that was opened with it stops showing anything." busy={!!busy} onRemove={() => void run("unlink", async () => { await api("DELETE", `/api/screens/${s.id}/link`); setLink(null); })} />}
            </div>
          )}
        </div>
        {(s.linked || link) && <MaySetUp id="may-set-up" on={s.setup} busy={!!busy} onChange={(setup) => void run("setup", () => api("PUT", `/api/screens/${s.id}`, { name: s.name, pages, setup }))} />}
        <Picked label="What it shows" names={frame.modules.filter((m: InstalledModule) => pages.includes(m.id)).map((m) => m.name)} none="Nothing yet."><ModuleTicks modules={frame.modules} pages={pages} onChange={tick} note={NOTE} /></Picked>
        <form onSubmit={(e) => { e.preventDefault(); void run("name", () => api("PUT", `/api/screens/${s.id}`, { name, pages })); }}>
          <label for="screen-name">Name</label>
          <input id="screen-name" required maxLength={40} autocomplete="off" value={name} onInput={(e) => setName(e.currentTarget.value)} />
          {name.trim() !== s.name && <div class="last"><button class="primary" disabled={!!busy}>Save</button></div>}
        </form>
      </div>
      {error && <p class="error" role="alert">{error}</p>}
      <div class="last"><RemoveButton name={s.name} note="Its address and link stop working. What people added in its modules stays." busy={!!busy} onRemove={() => void run("remove", async () => { await api("DELETE", `/api/screens/${s.id}`); onBack(); })} /></div>
    </Page>
  );
}
