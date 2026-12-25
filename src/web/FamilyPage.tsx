import { useState } from "preact/hooks";
import type { FrameState, Member } from "../contract.ts";
import { MAX_NAME, MAX_PEOPLE, PERSON_COLORS } from "../people.ts";
import { api } from "./api.ts";
import { Icon, Page, RemoveButton, useWork } from "./parts.tsx";
import { TimeZones } from "./TileSettings.tsx";
import { alwaysHere, setAlwaysHere } from "./who.ts";

type Work = ReturnType<typeof useWork>;

/** Someone's name and colour, for adding them and for changing them. */
function PersonForm({ person, color, taken, work, onSave, onCancel }: { person?: Member; color: string; taken: string[]; work: Work; onSave(p: { name: string; color: string }): void; onCancel?(): void }) {
  const [name, setName] = useState(person?.name ?? "");
  const [picked, setPicked] = useState(color);
  const id = person?.id ?? "new";
  const changed = !person || name.trim() !== person.name || picked !== person.color;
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
        {changed && <button class="primary" disabled={!!work.busy}>{person ? "Save" : "Add"}</button>}
        {onCancel && <button type="button" class="quiet" disabled={!!work.busy} onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

function PersonRow({ person: p, me, open, taken, onOpen }: { person: Member; me: boolean; open: boolean; taken: string[]; onOpen(): void }) {
  const work = useWork();
  return (
    <li>
      <button aria-expanded={open} onClick={onOpen}>
        <span class="face" style={{ background: p.color }} aria-hidden="true">{[...p.name][0]}</span>
        <span class="what"><b>{p.name}</b>{(me || p.signsIn) && <small>{me ? "Signed in here" : "Can sign in"}</small>}</span>
        <Icon name={open ? "down" : "next"} />
      </button>
      {open && (
        <div class="inside person">
          <PersonForm key={`${p.name} ${p.color}`} person={p} color={p.color} taken={taken} work={work} onSave={(want) => void work.run("save", () => api("PUT", `/api/people/${p.id}`, want))} />
          {!p.signsIn && <RemoveButton name={p.name} note="Modules stop showing them. What they saved about them may go too." busy={!!work.busy} onRemove={() => void work.run("remove", () => api("DELETE", `/api/people/${p.id}`))} />}
        </div>
      )}
    </li>
  );
}

/** Who's in the family, where they live by the clock, and signing out. */
export function FamilyPage({ frame, person, onSignedOut }: { frame: FrameState; person: { id: string }; onSignedOut(): void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [here, setHere] = useState(alwaysHere);
  const adding = useWork();
  const zone = useWork();
  const out = useWork();
  const colors = (but?: string) => frame.people.filter((p) => p.id !== but).map((p) => p.color);
  const free = Object.values(PERSON_COLORS).find((c) => !colors().includes(c)) ?? PERSON_COLORS.Teal;
  return (
    <Page title="Family">
      <p class="hint">Everyone modules should know about, like for chores. They don't need to sign in.</p>
      <ul class="rows">
        {frame.people.map((p) => <PersonRow key={p.id} person={p} me={p.id === person.id} open={open === p.id} taken={colors(p.id)} onOpen={() => setOpen(open === p.id ? null : p.id)} />)}
      </ul>
      {open === "new" ? (
        <PersonForm color={free} taken={colors()} work={adding} onCancel={() => setOpen(null)}
          onSave={async (want) => (await adding.run("add", () => api("POST", "/api/people", want))) && setOpen(null)} />
      ) : frame.people.length < MAX_PEOPLE && (
        <div class="last"><button class="quiet add" onClick={() => setOpen("new")}><Icon name="plus" /> Add someone</button></div>
      )}
      {frame.people.length > 1 && (
        <section class="group">
          <h2>Who uses this screen</h2>
          <div class="fields">
            <div>
              <select aria-label="Who uses this screen" value={here ?? ""} onChange={(e) => { const id = e.currentTarget.value || null; setAlwaysHere(id); setHere(id); }}>
                <option value="">Anyone, so ask</option>
                {frame.people.map((p) => <option key={p.id} value={p.id}>Always {p.name}</option>)}
              </select>
              <small>Modules can show who added something. On a shared screen, you tap your name first.</small>
            </div>
          </div>
        </section>
      )}
      <section class="group">
        <h2>Time zone</h2>
        <div class="fields">
          <div>
            <TimeZones id="family-zone" label="Time zone" value={frame.timezone ?? ""} empty={frame.timezone ? undefined : "Choose one"} onChange={(timezone) => void zone.run("zone", () => api("PUT", "/api/timezone", { timezone }))} />
            <small>Decides when a new day starts for modules, whichever screen you look at.</small>
          </div>
          {zone.error && <p class="error" role="alert">{zone.error}</p>}
        </div>
      </section>
      <section class="group">
        {out.error && <p class="error" role="alert">{out.error}</p>}
        <div class="last"><button class="quiet" disabled={!!out.busy} onClick={async () => (await out.run("out", () => api("POST", "/api/sign-out"))) && onSignedOut()}>Sign out</button></div>
      </section>
    </Page>
  );
}
