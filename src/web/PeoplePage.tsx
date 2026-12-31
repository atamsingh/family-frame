import { useEffect, useRef, useState } from "preact/hooks";
import type { FrameState, InstalledModule, LinkedPhone, Member } from "../contract.ts";
import { phoneView, tileSizes } from "../layout.ts";
import { MAX_NAME, MAX_PEOPLE, PERSON_COLORS } from "../people.ts";
import { api } from "./api.ts";
import { ChoiceRow, Copyable, Icon, Page, Picked, RemoveButton, useWork, when } from "./parts.tsx";
import { TimeZones } from "./TileSettings.tsx";

type Work = ReturnType<typeof useWork>;

/** Someone's name and colour, for adding them and for changing them. */
function PersonForm({ person, color, taken, work, onSave, onCancel }: { person?: Member; color: string; taken: string[]; work: Work; onSave(p: { name: string; color: string }): void; onCancel(): void }) {
  const [name, setName] = useState(person?.name ?? "");
  const [picked, setPicked] = useState(color);
  const id = person?.id ?? "new";
  return (
    <form class={person ? "fields" : "fields card"} onSubmit={(e) => { e.preventDefault(); onSave({ name, color: picked }); }}>
      <div>
        <label for={`person-${id}`}>Name</label>
        <input id={`person-${id}`} required maxLength={MAX_NAME} autocomplete="off" value={name} onInput={(e) => setName(e.currentTarget.value)} />
      </div>
      <div>
        <b id={`color-${id}`}>Colour</b>
        <div class="swatches" role="group" aria-labelledby={`color-${id}`}>
          {Object.entries(PERSON_COLORS).map(([label, value]) => (
            <button key={value} type="button" aria-label={taken.includes(value) ? `${label}, used by someone else` : label} aria-pressed={picked === value} style={{ background: value }} onClick={() => setPicked(value)}>
              {picked === value && <Icon name="check" />}
            </button>
          ))}
        </div>
      </div>
      {work.error && <p class="error" role="alert">{work.error}</p>}
      <div class="last">
        <button class="primary" disabled={!!work.busy}>{person ? "Save" : "Add"}</button>
        <button type="button" class="quiet" disabled={!!work.busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** What a phone can show: modules with a page or a tile, not ones that are only a screensaver. */
const showable = (modules: InstalledModule[]) => modules.filter((m) => phoneView(m) || m.views.some((v) => tileSizes(v).length));
const isPrivate = (m: InstalledModule) => m.actions.some((a) => a.private);

function Pages({ modules, pages, onChange }: { modules: InstalledModule[]; pages: string[]; onChange(next: string[]): void }) {
  return (
    <div class="ticks">
      {showable(modules).map((m) => (
        <label key={m.id} class="tick">
          <input type="checkbox" checked={pages.includes(m.id)} onChange={(e) => onChange(e.currentTarget.checked ? [...pages, m.id] : pages.filter((p) => p !== m.id))} />
          <span><b>{m.name}</b>{isPrivate(m) && <small>Has something private in it, so it's off until you tick it.</small>}</span>
        </label>
      ))}
      <small>They can use these fully, so also add, change and remove things. Settings and everything else stay closed. Modules you add later aren't included.</small>
    </div>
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
      <small>To keep it like an app on an iPhone: open it, press Share, then Add to Home Screen. On Android, it's in the browser's menu.</small>
      {["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) && <small>This link only works on this computer. A phone needs a frame that's on the internet, or its address at home.</small>}
      {failed && <p class="error" role="alert">That didn't work here. Copy the link instead.</p>}
      <div class="last">
        {canSend && <button type="button" class="primary" onClick={() => void navigator.share({ url: link }).catch((e) => e.name !== "AbortError" && setFailed(true))}>Send it</button>}
        <button type="button" class={canSend ? "quiet" : "primary"} onClick={onDone}>Done</button>
      </div>
    </div>
  );
}

/** Letting someone's phone in: which pages first, then the link. */
function SendLink({ person: p, modules, onMade }: { person: Member; modules: InstalledModule[]; onMade(link: string): Promise<void> }) {
  const [pages, setPages] = useState<string[] | null>(null);
  const { busy, error, run } = useWork();
  if (!pages) return (
    <div class="last">
      <p class="hint">{p.name} can use the frame on their own phone, without an account. You choose what it opens.</p>
      <button class="quiet" onClick={() => setPages(showable(modules).filter((m) => !isPrivate(m)).map((m) => m.id))}>Send {p.name} a link</button>
    </div>
  );
  return (
    <div class="fields">
      <Picked open label={`What ${p.name}'s phone can open`} names={[]} none=""><Pages modules={modules} pages={pages} onChange={setPages} /></Picked>
      {error && <p class="error" role="alert">{error}</p>}
      <div class="last">
        <button class="primary" disabled={!!busy} onClick={() => void run("make", async () => onMade((await api("POST", "/api/phones", { name: `${p.name}'s phone`.slice(0, 60), person: p.id, pages })).link))}>{busy ? "Making…" : "Make the link"}</button>
        <button class="quiet" disabled={!!busy} onClick={() => setPages(null)}>Cancel</button>
      </div>
    </div>
  );
}

function PhoneOf({ person, called, phone: p, modules, onArrange, onLink, onChanged }: { person: Member; /** What it's called here. */ called: string; phone: LinkedPhone; modules: InstalledModule[]; onArrange(): void; onLink(link: string): void; onChanged(): Promise<void> }) {
  const [pages, setPages] = useState(p.pages);
  const [sure, setSure] = useState(false);
  const { busy, error, run } = useWork();
  /** One at a time, so quick ticks end up as the last one. */
  const line = useRef(Promise.resolve<unknown>(null));
  const save = (next: string[]) => {
    setPages(next);
    line.current = line.current.then(() => run("save", async () => (await api("PUT", `/api/phones/${p.id}`, { name: p.name, person: p.person, pages: next }), await onChanged(), true))).then((ok) => ok || setPages(p.pages));
  };
  return (
    <>
      <Picked label={`What ${called} can open`} names={modules.filter((m) => pages.includes(m.id)).map((m) => m.name)} none="Nothing yet."><Pages modules={modules} pages={pages} onChange={save} /></Picked>
      {error && <p class="error" role="alert">{error}</p>}
      {sure ? (
        <div class="sure">
          <p>The link {person.name} has now stops working right away, on every device it's on.</p>
          <button class="primary" disabled={!!busy} onClick={() => void run("link", async () => onLink((await api("POST", `/api/phones/${p.id}/link`)).link))}>Make a new link</button>
          <button class="quiet" disabled={!!busy} onClick={() => setSure(false)}>Keep it</button>
        </div>
      ) : (
        <div class="last">
          <button class="quiet" disabled={!pages.length} onClick={onArrange}>Arrange home page</button>
          <button class="quiet" onClick={() => setSure(true)}>New link</button>
          <RemoveButton name="phone" note={`${person.name}'s link stops working right away. What they added stays.`} busy={!!busy} onRemove={() => void run("remove", async () => { await api("DELETE", `/api/phones/${p.id}`); await onChanged(); })} />
        </div>
      )}
    </>
  );
}

function PersonRow({ person: p, me, frame, phones, link, open, onOpen, onArrange, onLink, onChanged }: {
  person: Member; me: boolean; frame: FrameState; phones: LinkedPhone[]; link?: string; open: boolean;
  onOpen(): void; onArrange(phone: LinkedPhone): void; onLink(link: string | null): void; onChanged(): Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const work = useWork();
  const used = phones.map((x) => x.used).filter(Boolean).sort().at(-1) ?? null;
  const about = me ? "You. Opens everything" : p.signsIn ? "Signs in. Opens everything" : phones.length ? `Phone ${when(used)}` : "No phone yet";
  return (
    <li>
      <button aria-expanded={open} onClick={onOpen}>
        <span class="face" style={{ background: p.color }} aria-hidden="true">{[...p.name][0]}</span>
        <span class="what"><b>{p.name}</b><small>{about}</small></span>
        <Icon name={open ? "down" : "next"} />
      </button>
      {open && (
        <div class="inside fields">
          {link ? <TheLink link={link} name={p.name} onDone={() => onLink(null)} />
            : phones.length ? phones.map((x) => <PhoneOf key={x.id} person={p} called={phones.length > 1 ? x.name : `${p.name}'s phone`} phone={x} modules={frame.modules} onArrange={() => onArrange({ ...x, name: `${p.name}'s phone` })} onLink={onLink} onChanged={onChanged} />)
            : p.signsIn ? <p class="hint">{me ? "On your" : "On their"} phone, open <b>{location.host}/m</b> and sign in.</p>
            : <SendLink person={p} modules={frame.modules} onMade={async (made) => { onLink(made); await onChanged(); }} />}
          {editing ? (
            <PersonForm key={`${p.name} ${p.color}`} person={p} color={p.color} taken={frame.people.filter((x) => x.id !== p.id).map((x) => x.color)} work={work} onCancel={() => setEditing(false)}
              onSave={async (want) => (await work.run("save", async () => (await api("PUT", `/api/people/${p.id}`, want), true))) && setEditing(false)} />
          ) : (
            <div class="last apart">
              <button class="quiet" onClick={() => setEditing(true)}>Edit name and colour</button>
              {!p.signsIn && <RemoveButton name={p.name} note={`Modules stop showing them. What they saved about them may go too${phones.length ? ", and their phone's link stops working" : ""}.`} busy={!!work.busy} onRemove={() => void work.run("remove", () => api("DELETE", `/api/people/${p.id}`))} />}
              {work.error && <p class="error" role="alert">{work.error}</p>}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** Who's in the family, and their phones. Then where they live by the clock, and signing out. */
export function PeoplePage({ frame, me, start, onArrange, onSignedOut }: { frame: FrameState; me: string; /** Whose row is open. */ start?: string; onArrange(phone: LinkedPhone): void; onSignedOut(): void }) {
  const [open, setOpen] = useState<string | null>(start ?? null);
  const [phones, setPhones] = useState<LinkedPhone[] | null>(null);
  /** Only here, and only until it's closed: the frame doesn't keep it. */
  const [made, setMade] = useState<{ person: string; link: string } | null>(null);
  const [adding, zone, out, loading] = [useWork(), useWork(), useWork(), useWork()];
  const load = async () => setPhones(await api("GET", "/api/phones"));
  useEffect(() => void loading.run("load", load), [frame]);
  const colors = frame.people.map((p) => p.color);
  const free = Object.values(PERSON_COLORS).find((c) => !colors.includes(c)) ?? PERSON_COLORS.Teal;
  const error = loading.error ?? zone.error ?? out.error;
  return (
    <Page title="People">
      {phones ? (
        <ul class="rows">
          {frame.people.map((p) => (
            <PersonRow key={p.id} person={p} me={p.id === me} frame={frame} phones={phones.filter((x) => x.person === p.id)} link={made?.person === p.id ? made.link : undefined} open={open === p.id}
              onOpen={() => setOpen(open === p.id ? null : p.id)} onArrange={onArrange} onLink={(link) => setMade(link ? { person: p.id, link } : null)} onChanged={load} />
          ))}
        </ul>
      ) : !error && <p class="hint">Loading…</p>}
      {open === "new" ? (
        <PersonForm color={free} taken={colors} work={adding} onCancel={() => setOpen(null)}
          onSave={async (want) => (await adding.run("add", () => api("POST", "/api/people", want))) && setOpen(null)} />
      ) : frame.people.length < MAX_PEOPLE && (
        <div class="last"><button class="quiet add" onClick={() => setOpen("new")}><Icon name="plus" /> Add someone</button></div>
      )}
      <ul class="rows">
        <ChoiceRow id="family-zone" label="Time zone" note="Decides when a new day starts.">
          <TimeZones id="family-zone" value={frame.timezone ?? ""} empty={frame.timezone ? undefined : "Choose one"} onChange={(timezone) => void zone.run("zone", () => api("PUT", "/api/timezone", { timezone }))} />
        </ChoiceRow>
        <li class="choice">
          <span><b>Signed in as {frame.people.find((p) => p.id === me)?.name}</b></span>
          <button class="quiet small" disabled={!!out.busy} onClick={async () => (await out.run("out", () => api("POST", "/api/sign-out"))) && onSignedOut()}>Sign out</button>
        </li>
      </ul>
      {error && <p class="error" role="alert">{error}</p>}
    </Page>
  );
}
