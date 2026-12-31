import { useEffect, useRef, useState } from "preact/hooks";
import { type AiModel, SERVICES, type Service } from "../ai.ts";
import type { AiSkill, InstalledModule, SavedKey } from "../contract.ts";
import { api } from "./api.ts";
import { Icon, RemoveButton, useWork } from "./parts.tsx";

export interface KeyList {
  ready: boolean;
  keys: SavedKey[];
}
const serviceName = (s: SavedKey["service"]) => (s === "other" ? "" : SERVICES[s].name);
const dollars = (n: number) => `$${n < 1 ? Number(n.toFixed(3)) : Number(n.toFixed(2))}`;

/**
 * Choosing a model: shows the one in use, and opens into everything the key can use. `usual` is what happens when none
 * is chosen here.
 */
export function ModelField({ keyId, service, value, usual, needs = [], suggested, onPick }: {
  keyId: string; service: Service; value: string | null; usual: string; needs?: AiSkill[]; suggested?: string; onPick(model: string | null): Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [models, setModels] = useState<AiModel[] | null>(null);
  const [find, setFind] = useState("");
  const [cheap, setCheap] = useState(false);
  const { busy, error, run } = useWork();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    field.current?.focus();
    void run("load", async () => setModels(await api("GET", `/api/keys/${keyId}/models`)));
  }, [open, keyId]);
  if (!open) return <div class="chosen"><span>{value ?? usual}</span><button type="button" class="quiet small" onClick={() => setOpen(true)}>Change model</button></div>;

  const words = find.trim().toLowerCase().split(/\s+/);
  const cost = (m: AiModel) => (m.price ? m.price.in + m.price.out : Infinity);
  const shown = (models ?? []).filter((m) => words.every((w) => `${m.id} ${m.name}`.toLowerCase().includes(w)));
  if (cheap) shown.sort((a, b) => cost(a) - cost(b));
  else if (suggested) shown.sort((a, b) => Number(b.id === suggested) - Number(a.id === suggested));
  const pick = async (model: string | null) => {
    if (await run("pick", async () => (await onPick(model), true))) setOpen(false);
  };
  const typed = find.trim();
  return (
    <div class="models">
      <div class="search">
        <input ref={field} aria-label="Find a model" placeholder="Find a model" autocomplete="off" spellcheck={false} value={find} onInput={(e) => setFind(e.currentTarget.value)} />
        <button type="button" class="quiet" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      {models?.some((m) => m.price) ? (
        <label class="tick"><input type="checkbox" checked={cheap} onChange={(e) => setCheap(e.currentTarget.checked)} /> Cheapest first. Prices are per million tokens, in and out.</label>
      ) : models && <small><a href={SERVICES[service].prices} target="_blank" rel="noreferrer">{SERVICES[service].name}'s prices</a></small>}
      {error && <p class="error" role="alert">{error}</p>}
      <ul class="found">
        {!typed && <li><button type="button" disabled={busy === "pick"} aria-current={value === null} onClick={() => pick(null)}><b>{usual}</b></button></li>}
        {shown.slice(0, 200).map((m) => (
          <li key={m.id}>
            <button type="button" disabled={busy === "pick"} aria-current={value === m.id} onClick={() => pick(m.id)}>
              <span><b>{m.name}</b>{m.id === suggested && <em>Suggested</em>}{needs.some((n) => m[n] === false) && <em class="error">May not work here</em>}<small>{m.id}</small></span>
              {m.price && <span class="price">{dollars(m.price.in)} · {dollars(m.price.out)}</span>}
            </button>
          </li>
        ))}
        {/* A service's list can be behind, or leave some out. */}
        {typed && !shown.some((m) => m.id === typed) && !/\s/.test(typed) && <li><button type="button" disabled={busy === "pick"} onClick={() => pick(typed)}>Use “{typed}”</button></li>}
        {busy === "load" && <li class="hint">Loading models…</li>}
      </ul>
    </div>
  );
}

/** One saved key: its name, usual model, who uses it, and removing it. */
function KeyRow({ saved: k, open, modules, onOpen, onChanged }: { saved: SavedKey; open: boolean; modules: InstalledModule[]; onOpen(): void; onChanged(): Promise<void> }) {
  const [name, setName] = useState(k.name);
  const { busy, error, run } = useWork();
  const users = modules.filter((m) => k.modules.includes(m.id)).map((m) => m.name);
  const change = async (body: object) => {
    await api("PUT", `/api/keys/${k.id}`, body);
    await onChanged();
  };
  return (
    <li>
      <button aria-expanded={open} onClick={onOpen}>
        <span class="what"><b>{k.name}</b><small>{[serviceName(k.service), k.ending && `ends in ${k.ending}`, users.length ? `used by ${users.join(", ")}` : "not used yet"].filter(Boolean).join(" · ")}</small></span>
        <Icon name={open ? "down" : "next"} />
      </button>
      {open && (
        <div class="fields inside">
          <form class="named" onSubmit={(e) => { e.preventDefault(); void run("name", () => change({ name })); }}>
            <label for={`name-${k.id}`}>Name</label>
            <div class="search">
              <input id={`name-${k.id}`} required maxLength={60} value={name} onInput={(e) => setName(e.currentTarget.value)} />
              {name.trim() !== k.name && <button class="primary" disabled={!!busy}>Save</button>}
            </div>
          </form>
          {k.service !== "other" && (
            <div>
              <b>Usual model</b>
              <ModelField keyId={k.id} service={k.service} value={k.model} usual="Whatever each module suggests" onPick={(model) => change({ model })} />
            </div>
          )}
          {error && <p class="error" role="alert">{error}</p>}
          <RemoveButton name="key" note={users.length ? `${users.join(" and ")} will lose it.` : "This can't be undone."} busy={!!busy} onRemove={() => void run("remove", async () => { await api("DELETE", `/api/keys/${k.id}`); await onChanged(); })} />
        </div>
      )}
    </li>
  );
}

/** Adding one. AI keys are tried first, so a wrong one is noticed here and not on the wall. `need` is what it's for, when a module asks. */
export function KeyForm({ need, onAdded, onClose }: { need?: { model: boolean; by: string }; onAdded(id: string, ai: boolean): Promise<void>; onClose(): void }) {
  const [service, setService] = useState<SavedKey["service"]>(need && !need.model ? "other" : "anthropic");
  const { busy, error, run } = useWork();
  const ai = service === "other" ? null : SERVICES[service];
  const services: SavedKey["service"][] = [...(Object.keys(SERVICES) as Service[]), ...(need ? [] : ["other" as const])];
  return (
    <form
      class="fields card" autocomplete="off"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const id = await run("add", async () => (await api("POST", "/api/keys", { ...Object.fromEntries(form), service })).id as string);
        if (id) await onAdded(id, !!ai);
      }}
    >
      {(!need || need.model) && (
        <div>
          <b id="service">{need ? "Service" : "What it's for"}</b>
          <div class="tabs" role="group" aria-labelledby="service">
            {services.map((s) => <button key={s} type="button" aria-pressed={s === service} onClick={() => setService(s)}>{s === "other" ? "Something else" : SERVICES[s].name}</button>)}
          </div>
          <small>{need ? "The service charges you for what it's used for." : ai ? "AI, for modules that sort, read or write things for you. The service charges you for what they use." : "Anything else a module asks for, like a weather service's key."}</small>
        </div>
      )}
      <div>
        <label for="key-name">Name</label>
        <input id="key-name" name="name" key={service} required maxLength={60} defaultValue={ai?.name ?? ""} placeholder="What you'll know it by" />
      </div>
      <div>
        <label for="key-key">{ai ? "Key" : "Key or private link"}</label>
        <input id="key-key" name="key" type="password" required autocomplete="off" spellcheck={false} data-1p-ignore data-lpignore="true" />
        <small>{ai && <><a href={ai.keys} target="_blank" rel="noreferrer">Get a key from {ai.name}</a>. </>}It's stored encrypted, and never shown again.{need && ` ${need.by} gets to use it. Other modules can't until you choose it for them.`}</small>
      </div>
      {service === "anthropic" && (
        <div>
          <label for="key-workspace">Workspace (optional)</label>
          <input id="key-workspace" name="workspace" autocomplete="off" spellcheck={false} placeholder="wrkspc_…" />
          <small>Only for a key that belongs to a whole organization.</small>
        </div>
      )}
      {error && <p class="error" role="alert">{error}</p>}
      <div class="last">
        <button class="primary" disabled={!!busy}>{busy ? (ai ? "Checking…" : "Saving…") : need ? (ai ? "Check and use" : "Save and use") : ai ? "Check and save" : "Save"}</button>
        <button type="button" class="quiet" disabled={!!busy} onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

/** Every key, AI ones first. */
export function Keys({ list, modules, onChanged }: { list: KeyList | null; modules: InstalledModule[]; onChanged(): Promise<void> }) {
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const keys = [...(list?.keys ?? [])].sort((a, b) => Number(a.service === "other") - Number(b.service === "other"));
  return (
    <section class="group">
      <h2>Keys</h2>
      {!list && <p class="hint">Loading…</p>}
      {list && !list.ready && <p class="error" role="alert">This frame can't keep keys yet: set KEYS_SECRET where it's hosted, then restart it.</p>}
      {keys.length ? (
        <ul class="rows">{keys.map((k) => <KeyRow key={k.id} saved={k} open={open === k.id} modules={modules} onOpen={() => setOpen(open === k.id ? null : k.id)} onChanged={onChanged} />)}</ul>
      ) : list?.ready && <p class="hint">Some modules use AI or another service, and need a key for it. A module can only use a key you choose for it, on its own page.</p>}
      {list?.ready && (
        <div class="last">
          {adding ? <KeyForm onClose={() => setAdding(false)} onAdded={async (id, ai) => { setAdding(false); await onChanged(); setOpen(ai ? id : null); }} />
            : <button class="quiet add" onClick={() => setAdding(true)}><Icon name="plus" /> Add a key</button>}
        </div>
      )}
    </section>
  );
}
