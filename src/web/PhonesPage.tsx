import { useEffect, useState } from "preact/hooks";
import type { FrameState, InstalledModule, LinkedPhone, Member } from "../contract.ts";
import { phoneView } from "../layout.ts";
import { when } from "./AssistantsPage.tsx";
import { api } from "./api.ts";
import { Copyable, Icon, ModuleIcon, Page, RemoveButton, useWork } from "./parts.tsx";

/** What a phone can show: modules with a page or a tile, not ones that are only a screensaver. */
const showable = (modules: InstalledModule[]) => modules.filter((m) => phoneView(m) || m.views.some((v) => v.sizes.some((s) => /^\d/.test(s)) || v.min));
/** One with something private, like a camera, isn't ticked until someone does it. */
const usual = (modules: InstalledModule[]) => showable(modules).filter((m) => !m.actions.some((a) => a.private)).map((m) => m.id);

interface Want { name: string; person: string; pages: string[] }

function PhoneFields({ id, frame, value, onChange }: { id: string; frame: FrameState; value: Want; onChange(next: Want): void }) {
  const toggle = (m: string, on: boolean) => onChange({ ...value, pages: on ? [...value.pages, m] : value.pages.filter((p) => p !== m) });
  return (
    <>
      <div>
        <label for={`whose-${id}`}>Whose phone</label>
        <select id={`whose-${id}`} required value={value.person} onChange={(e) => onChange({ ...value, person: e.currentTarget.value })}>
          <option value="" disabled>Choose someone</option>
          {frame.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <small>What they add or tick off counts as theirs. Someone who isn't here yet goes under Family first.</small>
      </div>
      <div>
        <b id={`pages-${id}`}>What it can open</b>
        <div class="ticks" role="group" aria-labelledby={`pages-${id}`}>
          {showable(frame.modules).map((m) => (
            <label key={m.id} class="tick">
              <input type="checkbox" checked={value.pages.includes(m.id)} onChange={(e) => toggle(m.id, e.currentTarget.checked)} />
              <span><b>{m.name}</b>{m.actions.some((a) => a.private) && <small>Has something private in it, so it's off until you tick it.</small>}</span>
            </label>
          ))}
        </div>
        <small>They can use these fully, so also add, change and remove things. Settings, keys and everything else stay closed. Modules you add later aren't included.</small>
      </div>
    </>
  );
}

/** The link, the one time it's there. */
function TheLink({ link, name, onDone }: { link: string; name: string; onDone(): void }) {
  const [failed, setFailed] = useState(false);
  const canSend = "share" in navigator;
  return (
    <div class="fields card" role="status">
      <div>
        <b>The link for {name}</b>
        <Copyable text={link} />
        <small>Send it only to them: whoever has it can open these pages. You only see it now, but you can always make a new one.</small>
      </div>
      <small>They open it on their phone. To keep it like an app on an iPhone: press Share, then Add to Home Screen. On Android, it's in the browser's menu.</small>
      {["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) && <small>This link only works on this computer. A phone needs a frame that's on the internet, or its address at home.</small>}
      {failed && <p class="error" role="alert">That didn't work here. Copy the link instead.</p>}
      <div class="last">
        {canSend && <button class="primary" onClick={() => void navigator.share({ url: link }).catch((e) => e.name !== "AbortError" && setFailed(true))}>Send it</button>}
        <button class={canSend ? "quiet" : "primary"} onClick={onDone}>Done</button>
      </div>
    </div>
  );
}

function PhoneRow({ phone: p, owner, frame, open, onOpen, onArrange, onLink, onChanged }: { phone: LinkedPhone; owner?: Member; frame: FrameState; open: boolean; onOpen(): void; onArrange(): void; onLink(link: string): void; onChanged(): Promise<void> }) {
  const saved: Want = { name: p.name, person: p.person, pages: p.pages };
  const [want, setWant] = useState(saved);
  const [sure, setSure] = useState(false);
  const { busy, error, run } = useWork();
  const sorted = (w: Want) => JSON.stringify({ ...w, name: w.name.trim(), pages: [...w.pages].sort() });
  const changed = sorted(want) !== sorted(saved);
  const shown = frame.modules.filter((m) => p.pages.includes(m.id));
  return (
    <li>
      <button aria-expanded={open} onClick={onOpen}>
        {owner && <span class="face" style={{ background: owner.color }} aria-hidden="true">{[...owner.name][0]}</span>}
        <span class="what"><b>{p.name}</b><small>{[shown.map((m) => m.name).join(", ") || "Nothing to open yet", when(p.used)].join(" · ")}</small></span>
        <Icon name={open ? "down" : "next"} />
      </button>
      {open && (
        <div class="fields inside">
          <form class="fields" onSubmit={(e) => { e.preventDefault(); void run("save", async () => { await api("PUT", `/api/phones/${p.id}`, want); await onChanged(); }); }}>
            <div>
              <label for={`phone-${p.id}`}>Name</label>
              <input id={`phone-${p.id}`} required maxLength={60} autocomplete="off" value={want.name} onInput={(e) => setWant({ ...want, name: e.currentTarget.value })} />
            </div>
            <PhoneFields id={p.id} frame={frame} value={want} onChange={setWant} />
            {changed && <div class="last"><button class="primary" disabled={!!busy}>Save</button></div>}
          </form>
          <div>
            <b>Its home page</b>
            <small>{p.home ? "It has its own." : "It follows yours, with only what it can open. Arrange it to give it its own."}</small>
          </div>
          {/* What isn't saved yet would be lost, and the builder shows what's saved. */}
          <div class="last"><button class="quiet onward" disabled={changed || !shown.length} onClick={onArrange}>Arrange its home page <Icon name="next" /></button></div>
          {error && <p class="error" role="alert">{error}</p>}
          {sure ? (
            <div class="sure">
              <p>The link it has now stops working right away, so the phone needs the new one.</p>
              <button class="primary" disabled={!!busy} onClick={() => void run("link", async () => onLink((await api("POST", `/api/phones/${p.id}/link`)).link))}>Make a new link</button>
              <button class="quiet" disabled={!!busy} onClick={() => setSure(false)}>Keep it</button>
            </div>
          ) : <button class="quiet" onClick={() => setSure(true)}>New link</button>}
          <RemoveButton name={p.name} note="Its link stops working right away. What they added stays." busy={!!busy} onRemove={() => void run("remove", async () => { await api("DELETE", `/api/phones/${p.id}`); await onChanged(); })} />
        </div>
      )}
    </li>
  );
}

function AddPhone({ frame, me, onMade }: { frame: FrameState; me: string; onMade(link: string, name: string): Promise<void> }) {
  const others = frame.people.filter((p) => p.id !== me);
  const empty = (): Want => ({ name: "", person: others.length === 1 ? others[0].id : "", pages: usual(frame.modules) });
  const [want, setWant] = useState<Want | null>(null);
  const { busy, error, run } = useWork();
  if (!want) return <button class="quiet add" onClick={() => setWant(empty())}><Icon name="plus" /> Add someone's phone</button>;
  return (
    <form class="fields card" autocomplete="off" onSubmit={(e) => {
      e.preventDefault();
      const name = `${frame.people.find((p) => p.id === want.person)?.name}'s phone`;
      void run("make", async () => {
        const { link } = await api("POST", "/api/phones", { ...want, name });
        setWant(null);
        await onMade(link, name);
      });
    }}>
      <PhoneFields id="new" frame={frame} value={want} onChange={setWant} />
      {error && <p class="error" role="alert">{error}</p>}
      <div class="last">
        <button class="primary" disabled={!!busy || !want.person}>{busy ? "Making…" : "Make the link"}</button>
        <button type="button" class="quiet" disabled={!!busy} onClick={() => setWant(null)}>Cancel</button>
      </div>
    </form>
  );
}

/** The frame on people's own phones: by signing in, or with a link that opens only some of it. */
export function PhonesPage({ frame, me, onArrange }: { frame: FrameState; me: string; onArrange(what: "phone" | LinkedPhone): void }) {
  const [phones, setPhones] = useState<LinkedPhone[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  /** Only here, and only until it's closed: the frame doesn't keep it. */
  const [made, setMade] = useState<{ link: string; name: string } | null>(null);
  const { error, run } = useWork();
  const load = async () => setPhones(await api("GET", "/api/phones"));
  // Also after someone left the family, on this screen or another.
  useEffect(() => void run("load", load), [frame]);
  return (
    <Page title="Phones">
      <section class="group first">
        <h2>Yours</h2>
        <p class="hint">On your phone, open <b>{location.host}/m</b> and sign in. You get every page, and Settings.</p>
        <div class="last"><button class="quiet onward" onClick={() => onArrange("phone")}>Arrange its home page <Icon name="next" /></button></div>
      </section>
      <section class="group">
        <h2>Other people's</h2>
        <p class="hint">Send someone a link, and their phone gets the pages you choose. They don't need an account.</p>
        {error && <p class="error" role="alert">{error}</p>}
        {made && <TheLink {...made} onDone={() => setMade(null)} />}
        {!!phones?.length && (
          <ul class="rows">
            {phones.map((p) => (
              <PhoneRow key={`${p.id} ${p.name} ${p.person} ${p.pages}`} phone={p} owner={frame.people.find((x) => x.id === p.person)} frame={frame} open={open === p.id} onOpen={() => setOpen(open === p.id ? null : p.id)}
                onArrange={() => onArrange(p)} onLink={(link) => { setMade({ link, name: p.name }); setOpen(null); }} onChanged={load} />
            ))}
          </ul>
        )}
        {!made && <div class="last"><AddPhone frame={frame} me={me} onMade={async (link, name) => { setMade({ link, name }); await load(); }} /></div>}
      </section>
    </Page>
  );
}
