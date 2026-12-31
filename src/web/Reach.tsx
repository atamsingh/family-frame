import { useRef, useState } from "preact/hooks";
import { type Allowed, EVERY, type InstalledModule, type ModuleAddress, type Sender } from "../contract.ts";
import { api } from "./api.ts";
import { AllowFields } from "./Assistants.tsx";
import { Copyable, Icon, RemoveButton, useWork, when } from "./parts.tsx";

/** What a module may do with the others, chosen like it is for an assistant. */
export function Uses({ module: m, modules }: { module: InstalledModule; modules: InstalledModule[] }) {
  const [allow, setAllow] = useState<Allowed>(m.may ?? { can: "change", without: [], also: [] });
  const { busy, error, run } = useWork();
  /** One at a time, so quick ticks end up as the last one. */
  const line = useRef(Promise.resolve<unknown>(null));
  if (!m.uses) return null;
  const save = (next: Allowed) => run("save", async () => (await api("PUT", `/api/modules/${m.id}/may`, next), true));
  return (
    <section class="group">
      <h2>Which modules it may use</h2>
      <p class="hint">{m.name} does things with your other modules, like an assistant.{!m.may && " It can't until you allow it."}</p>
      <div class="fields">
        <AllowFields modules={modules.filter((o) => o.id !== m.id)} value={allow} by={m.name} onChange={(next) => {
          setAllow(next);
          if (m.may) line.current = line.current.then(() => save(next)).then((ok) => ok || setAllow(m.may!));
        }} />
        {error && <p class="error" role="alert">{error}</p>}
        {!m.may && <div class="last"><button class="primary" disabled={!!busy} onClick={() => void save(allow)}>Allow this</button></div>}
      </div>
    </section>
  );
}

const KINDS = { pictures: "pictures", text: "text", json: "data" };
const kinds = (a: ModuleAddress) => new Intl.ListFormat("en").format(a.takes.map((t) => KINDS[t]));
const EVERY_NAMES: Record<number, string> = { 0: "Every time", 5: "Every 5 minutes at most", 15: "Every 15 minutes at most", 60: "Once an hour at most", 240: "Every 4 hours at most" };

/** Where things outside the frame can send something to a module. */
export function Addresses({ module: m }: { module: InstalledModule }) {
  if (!m.addresses.length) return null;
  return (
    <section class="group">
      <h2>What may send to it</h2>
      {m.addresses.map((a) => <Address key={a.id} module={m} address={a} />)}
    </section>
  );
}

function Fields({ address: a, from }: { address: ModuleAddress; from?: Sender }) {
  const id = `sender-${from?.id ?? a.id}`;
  return (
    <>
      <div>
        <label for={`${id}-name`}>Name</label>
        <input id={`${id}-name`} name="name" required maxLength={60} autocomplete="off" placeholder="What sends it, like My phone" defaultValue={from?.name} />
      </div>
      {a.note && (
        <div>
          <label for={`${id}-note`}>{a.note}</label>
          <textarea id={`${id}-note`} name="note" rows={4} maxLength={2000} defaultValue={from?.note} />
        </div>
      )}
      <div>
        <label for={`${id}-every`}>How often it's let through</label>
        <select id={`${id}-every`} name="every" defaultValue={String(from?.every ?? 0)}>
          {EVERY.map((n) => <option key={n} value={n} selected={n === (from?.every ?? 0)}>{EVERY_NAMES[n]}</option>)}
        </select>
        <small>For something that sends by itself. What comes sooner is skipped, and costs nothing.</small>
      </div>
    </>
  );
}
const read = (form: HTMLFormElement) => {
  const { name, note, every } = Object.fromEntries(new FormData(form));
  return { name, note, every: Number(every) };
};

function Address({ module: m, address: a }: { module: InstalledModule; address: ModuleAddress }) {
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  /** Only here, and only until it's closed: the frame doesn't keep it. */
  const [made, setMade] = useState<{ address: string; key: string } | null>(null);
  const { busy, error, run } = useWork();
  const here = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  return (
    <div class="address">
      <p class="hint">{a.for}. Takes {kinds(a)}.</p>
      {a.senders.length > 0 && <ul class="rows">{a.senders.map((s) => <SenderRow key={JSON.stringify([s.id, s.name, s.note, s.every])} module={m} address={a} sender={s} open={open === s.id} onOpen={() => setOpen(open === s.id ? null : s.id)} />)}</ul>}
      {made ? (
        <div class="fields card" role="status">
          <div><b>Send to this address, with POST</b><Copyable text={made.address} />{here && <small>This one only works on this computer.</small>}</div>
          <div><b>With a header called Authorization, and this in it</b><Copyable text={`Bearer ${made.key}`} /><small>It's like a password, and you only see it now.</small></div>
          <details class="steps">
            <summary>In Shortcuts on an iPhone</summary>
            <ol>
              <li>Add the action Get Contents of URL, and paste the address.</li>
              <li>Open its details and set Method to POST.</li>
              <li>Under Headers, add one called Authorization, and paste the second line.</li>
              <li>Set Request Body to File, and choose what to send. For a photo, first add Convert Image, to JPEG.</li>
              <li>Add Show Notification with the result, to see what happened.</li>
            </ol>
          </details>
          <div class="last"><button class="primary" onClick={() => setMade(null)}>Done</button></div>
        </div>
      ) : adding ? (
        <form class="fields card" autocomplete="off" onSubmit={(e) => {
          e.preventDefault();
          const want = read(e.currentTarget);
          void run("make", async () => {
            setMade(await api("POST", `/api/modules/${m.id}/addresses/${a.id}`, want));
            setAdding(false);
          });
        }}>
          <div class="warning" role="note">
            <b>This opens {m.name} to the internet</b>
            <p>Whoever has the key can send {kinds(a)} to {m.name}, from anywhere, until you remove it. They can't open your frame, but they do get {m.name}'s answer.{m.uses && ` What they send can make ${m.name} do anything you allow it to above, and tell them what it finds there.`}</p>
          </div>
          <Fields address={a} />
          {error && <p class="error" role="alert">{error}</p>}
          <div class="last">
            <button class="primary" disabled={!!busy}>{busy ? "Making…" : "Make a key"}</button>
            <button type="button" class="quiet" disabled={!!busy} onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </form>
      ) : <div class="last"><button class="quiet add" onClick={() => setAdding(true)}><Icon name="plus" /> Let something send to it</button></div>}
    </div>
  );
}

function SenderRow({ module: m, address: a, sender: s, open, onOpen }: { module: InstalledModule; address: ModuleAddress; sender: Sender; open: boolean; onOpen(): void }) {
  const [changed, setChanged] = useState(false);
  const { busy, error, run } = useWork();
  const path = `/api/modules/${m.id}/senders/${s.id}`;
  return (
    <li>
      <button aria-expanded={open} onClick={onOpen}>
        <span class="what"><b>{s.name}</b><small>{[s.every ? EVERY_NAMES[s.every] : null, when(s.used), `key ends in ${s.ending}`].filter(Boolean).join(" · ")}</small></span>
        <Icon name={open ? "down" : "next"} />
      </button>
      {open && (
        <div class="fields inside">
          <div><b>Address</b><Copyable text={`${location.origin}${a.at}`} /></div>
          <form class="fields" onInput={() => setChanged(true)} onSubmit={(e) => { e.preventDefault(); const want = read(e.currentTarget); void run("save", () => api("PUT", path, want)); }}>
            <Fields address={a} from={s} />
            {changed && <div class="last"><button class="primary" disabled={!!busy}>Save</button></div>}
          </form>
          {error && <p class="error" role="alert">{error}</p>}
          <RemoveButton name={s.name} note="Its key stops working right away. What it sent stays." busy={!!busy} onRemove={() => void run("remove", () => api("DELETE", path))} />
        </div>
      )}
    </li>
  );
}
