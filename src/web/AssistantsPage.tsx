import { useEffect, useState } from "preact/hooks";
import type { AccessKey, Allowed, InstalledModule } from "../contract.ts";
import { api } from "./api.ts";
import { Copyable, Icon, Page, RemoveButton, useWork } from "./parts.tsx";

/** Whether what's chosen is still the same, whatever order it's in. */
export const sameAllowed = (a: Allowed, b: Allowed) => {
  const list = (ids: string[]) => [...ids].sort().join();
  return a.can === b.can && list(a.without) === list(b.without) && list(a.also) === list(b.also);
};

/** Choosing how much an assistant may do, and with what. Or a module that uses the others, by its name. */
export function AllowFields({ modules, value, onChange, by }: { modules: InstalledModule[]; value: Allowed; onChange(next: Allowed): void; by?: string }) {
  const able = modules.filter((m) => m.actions.length && !(by && (m.looks || m.uses)));
  const toggle = (id: string, on: boolean) => onChange({ ...value, without: on ? value.without.filter((m) => m !== id) : [...value.without, id] });
  const tick = (name: string, on: boolean) => onChange({ ...value, also: on ? [...value.also, name] : value.also.filter((a) => a !== name) });
  return (
    <>
      <div>
        <b id="can">What it may do</b>
        <div class="tabs" role="group" aria-labelledby="can">
          <button type="button" aria-pressed={value.can === "look"} onClick={() => onChange({ ...value, can: "look" })}>Only look</button>
          <button type="button" aria-pressed={value.can === "change"} onClick={() => onChange({ ...value, can: "change" })}>Look and change</button>
        </div>
      </div>
      <div>
        <b id="with">With which modules</b>
        {able.length ? (
          <div class="ticks" role="group" aria-labelledby="with">
            {able.map((m) => {
              const can = m.actions.filter((a) => a.kind === "look" || value.can === "change");
              const usual = can.filter((a) => !a.private), on = !value.without.includes(m.id);
              return (
                <div key={m.id}>
                  <label class="tick">
                    <input type="checkbox" checked={on} onChange={(e) => toggle(m.id, e.currentTarget.checked)} />
                    <span><b>{m.name}</b><small>{usual.map((a) => a.title.toLowerCase()).join(", ") || (can.length ? "Only what you tick below" : "Nothing, as long as it only looks")}</small></span>
                  </label>
                  {on && can.filter((a) => a.private).map((a) => {
                    const name = `${m.id}_${a.id}`;
                    return (
                      <label key={a.id} class="tick own">
                        <input type="checkbox" checked={value.also.includes(name)} onChange={(e) => tick(name, e.currentTarget.checked)} />
                        <span>{a.title}<small>Private, so it's off until you tick it. {by ? `${by} may send what it sees to the AI service you chose.` : "What it sees goes to the company that runs the assistant."}</small></span>
                      </label>
                    );
                  })}
                </div>
              );
            })}
          </div>
        ) : <p class="hint">None of your {by ? "other modules can be used yet" : "modules can be used by assistants yet"}. An update may bring it.</p>}
        <small>Modules you add later are included, without anything private.{!by && " It never gets into Settings, and always sees who's in the family."}</small>
      </div>
    </>
  );
}

export const when = (used: string | null) => {
  if (!used) return "not used yet";
  const days = Math.floor((Date.now() - Date.parse(used)) / 86_400_000);
  return days < 1 ? "used in the last day" : `last used ${days === 1 ? "yesterday" : `${days} days ago`}`;
};

function KeyRow({ saved: k, modules, open, onOpen, onChanged }: { saved: AccessKey; modules: InstalledModule[]; open: boolean; onOpen(): void; onChanged(): Promise<void> }) {
  const [name, setName] = useState(k.name);
  const [allow, setAllow] = useState<Allowed>({ can: k.can, without: k.without, also: k.also });
  const { busy, error, run } = useWork();
  const changed = name.trim() !== k.name || !sameAllowed(allow, k);
  return (
    <li>
      <button aria-expanded={open} onClick={onOpen}>
        <span class="what"><b>{k.name}</b><small>{[k.can === "look" ? "Only looks" : "Looks and changes", when(k.used), `key ends in ${k.ending}`].join(" · ")}</small></span>
        <Icon name={open ? "down" : "next"} />
      </button>
      {open && (
        <div class="fields inside">
          <form class="fields" onSubmit={(e) => { e.preventDefault(); void run("save", async () => { await api("PUT", `/api/access/${k.id}`, { name, ...allow }); await onChanged(); }); }}>
            <div>
              <label for={`access-${k.id}`}>Name</label>
              <input id={`access-${k.id}`} required maxLength={60} autocomplete="off" value={name} onInput={(e) => setName(e.currentTarget.value)} />
            </div>
            <AllowFields modules={modules} value={allow} onChange={setAllow} />
            {changed && <div class="last"><button class="primary" disabled={!!busy}>Save</button></div>}
          </form>
          {error && <p class="error" role="alert">{error}</p>}
          <RemoveButton name={k.name} note="Its key stops working right away. What it added stays." busy={!!busy} onRemove={() => void run("remove", async () => { await api("DELETE", `/api/access/${k.id}`); await onChanged(); })} />
        </div>
      )}
    </li>
  );
}

function MakeKey({ modules, address, onMade }: { modules: InstalledModule[]; address: string; onMade(): Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [allow, setAllow] = useState<Allowed>({ can: "change", without: [], also: [] });
  /** Only here, and only until it's closed: the frame doesn't keep it. */
  const [made, setMade] = useState<string | null>(null);
  const { busy, error, run } = useWork();
  if (made) return (
    <div class="fields card" role="status">
      <div><b>Your key</b><Copyable text={made} /><small>It's like a password, and you only see it now.</small></div>
      <div><b>For Claude Code, run this on your computer</b><Copyable text={`claude mcp add --transport http family-frame ${address} --header "Authorization: Bearer ${made}"`} /></div>
      <small>For anything else: give it the address above, and send the key as <code>Authorization: Bearer</code> with each request.</small>
      <div class="last"><button class="primary" onClick={() => setMade(null)}>Done</button></div>
    </div>
  );
  if (!open) return <button class="quiet add" onClick={() => setOpen(true)}><Icon name="plus" /> Make a key</button>;
  return (
    <form class="fields card" autocomplete="off" onSubmit={(e) => {
      e.preventDefault();
      const { name } = Object.fromEntries(new FormData(e.currentTarget));
      void run("make", async () => {
        const { key } = await api("POST", "/api/access", { name, ...allow });
        await onMade();
        setOpen(false);
        setMade(key);
      });
    }}>
      <div>
        <label for="access-name">Name</label>
        <input id="access-name" name="name" required maxLength={60} placeholder="What will use it, like Claude Code" />
      </div>
      <AllowFields modules={modules} value={allow} onChange={setAllow} />
      {error && <p class="error" role="alert">{error}</p>}
      <div class="last">
        <button class="primary" disabled={!!busy}>{busy ? "Making…" : "Make the key"}</button>
        <button type="button" class="quiet" disabled={!!busy} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}

/** Letting Claude and other assistants use the frame. */
export function AssistantsPage({ modules }: { modules: InstalledModule[] }) {
  const [keys, setKeys] = useState<AccessKey[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const { error, run } = useWork();
  const load = async () => setKeys(await api("GET", "/api/access"));
  useEffect(() => void run("load", load), []);
  const address = `${location.origin}/mcp`;
  const here = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  return (
    <Page title="Assistants">
      <p class="hint">Let Claude or another assistant use your frame: ask what's on this week, or have it add milk to the list. Each one can only do what you allow.</p>
      {error && <p class="error" role="alert">{error}</p>}
      {!!keys?.length && (
        <ul class="rows">{keys.map((k) => <KeyRow key={`${k.id} ${k.name} ${k.can} ${k.without} ${k.also}`} saved={k} modules={modules} open={open === k.id} onOpen={() => setOpen(open === k.id ? null : k.id)} onChanged={load} />)}</ul>
      )}
      <section class="group">
        <h2>Connect the Claude app</h2>
        <p class="hint">In Claude, look for Connectors in its settings and add a custom connector with this address. It sends you back here to sign in and choose what it may do.</p>
        <div class="fields"><Copyable text={address} /></div>
        {here && <p class="hint">This address only works on this computer. The Claude app needs a frame that's on the internet. Claude Code on this computer can use it.</p>}
        <p class="hint">After you add or update a module, Claude may need you to refresh the connector before it sees what's new.</p>
      </section>
      <section class="group">
        <h2>Connect something else</h2>
        <p class="hint">Claude Code, a script, or any other assistant that knows MCP uses the same address with a key.</p>
        <div class="last"><MakeKey modules={modules} address={address} onMade={load} /></div>
      </section>
    </Page>
  );
}
