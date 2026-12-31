import { useState } from "preact/hooks";
import type { FrameState, Seasons } from "../contract.ts";
import { seasonTheme } from "../layout.ts";
import { type OwnDay, type When, nextSpan } from "../seasons.ts";
import { AS_IT_IS, dress } from "../themes.ts";
import { api } from "./api.ts";
import { AddLink, Icon, Page, RemoveButton, origin, useWork } from "./parts.tsx";
import { useHour } from "./theme.ts";

const FIRST = "atamsingh/family-frame-seasons";
const HINT = "Seasons are themes with dates, and a screensaver to go with them.";

const at = (date: string) => new Date(`${date}T12:00:00Z`);
/** "December 1 – 26", with the year when that isn't this one and the day moves. */
function inWords(when: When, today: string) {
  const span = nextSpan(when, today);
  if (!span) return "No dates known for the next years";
  const year = typeof when !== "string" && span.from.slice(0, 4) !== today.slice(0, 4);
  const format = new Intl.DateTimeFormat("en", { month: "long", day: "numeric", timeZone: "UTC", ...(year && { year: "numeric" }) });
  // Some seasons end on the 29th of February, which most years don't have.
  const to = Number.isNaN(at(span.to).getTime()) || at(span.to).getUTCDate() !== Number(span.to.slice(8)) ? `${span.to.slice(0, 8)}28` : span.to;
  return format.formatRange(at(span.from), at(to));
}

/** The way back to the page it's in. */
interface Way { back: string; onBack(): void }

/** Which days the wall dresses up for. */
export function SeasonsPage({ frame, back, onBack }: { frame: FrameState } & Way) {
  const { busy, error, run } = useWork();
  const { seasons } = frame;
  const add = (link: string) => api("POST", "/api/seasons", { link });
  if (!seasons) {
    return (
      <Page title="Seasons" back={back} onBack={onBack}>
        <p>The wall can dress up for the time of year: snow in winter, lanterns for a holiday, and back again by itself afterwards. You choose which days your family keeps, and new ones arrive over time.</p>
        {error && <p class="error" role="alert">{error}</p>}
        <div class="last">
          <button class="primary" disabled={!!busy} onClick={() => run("add", () => add(FIRST))}>{busy ? "Adding…" : "Add seasons and holidays"}</button>
          <AddLink what="link to others" hint={HINT} onAdd={add} />
        </div>
      </Page>
    );
  }
  return <Kept frame={frame} seasons={seasons} back={back} onBack={onBack} />;
}

function Kept({ frame, seasons: s, back, onBack }: { frame: FrameState; seasons: Seasons } & Way) {
  const [listing, setListing] = useState(false);
  const { busy, error, run } = useWork();
  const hour = useHour();
  const save = (what: string, change: object) => run(what, async () => (await api("PUT", "/api/seasons", change), true));
  const swatch = (theme: string) => {
    if (!frame.themes.some((t) => t.id === theme)) return <span class="swatch" />;
    return <span class="swatch" aria-hidden="true" style={{ ...dress(frame.themes, theme, { ...AS_IT_IS, mode: frame.style.mode }, hour).vars, background: "var(--backdrop)", "--cell": "0.7em" }} />;
  };
  const next = (when: When) => nextSpan(when, s.date)?.from ?? "9";
  const now = (id: string) => (s.today?.id === id ? <span class="now">Now</span> : null);
  const toggle = (id: string, label: string, on: boolean, hint: string | null, set: (on: boolean) => unknown) => (
    <div class="switch">
      <label for={id}>{label}</label>
      <input id={id} type="checkbox" role="switch" checked={on} disabled={!!busy} onChange={(e) => void set(e.currentTarget.checked)} />
      {hint && <small>{hint}</small>}
    </div>
  );

  return (
    <Page title="Seasons" back={back} onBack={onBack}>
      <p class="hint">{s.today ? <>Today is <b>{s.today.name}</b>.</> : "Today is nothing special, so the wall wears your own theme."}</p>
      <div class="fields card">
        {toggle("look", "Dress up the wall", s.look, s.look ? "On other days it wears the theme you picked." : null, (look) => save("look", { look }))}
        {s.problem && <p class="error" role="alert">The last look for new ones didn't work: {s.problem}</p>}
        {error && <p class="error" role="alert">{error}</p>}
      </div>

      <ul class="rows">
        <li>
          <button aria-expanded={listing} onClick={() => setListing(!listing)}>
            <span class="what"><b>Days your family keeps</b><small>{s.days.filter((d) => !s.off.includes(d.id)).length} of {s.days.length}</small></span>
            <Icon name={listing ? "down" : "next"} />
          </button>
          {listing && (
            <>
              <ul class="days">
                {[...s.days].sort((a, b) => next(a.when).localeCompare(next(b.when))).map((d) => (
                  <li key={d.id}>
                    <label>
                      <input type="checkbox" checked={!s.off.includes(d.id)} disabled={!!busy} onChange={(e) => save(d.id, { off: e.currentTarget.checked ? s.off.filter((id) => id !== d.id) : [...s.off, d.id] })} />
                      {swatch(seasonTheme(d.id))}
                      <span class="what"><b>{d.name}</b><small>{inWords(d.when, s.date)}</small></span>
                      {now(d.id)}
                    </label>
                  </li>
                ))}
              </ul>
              <div class="fields inside">{toggle("auto", "Get new ones by themselves", s.auto, "Looks once a day. Nothing in it can see your family's data.", (auto) => save("auto", { auto }))}</div>
            </>
          )}
        </li>
      </ul>

      <h2>Your own days</h2>
      {s.own.length > 0 && (
        <ul class="rows days">
          {s.own.map((d) => (
            <li key={d.id}>
              <div>
                {swatch(d.theme)}
                <span class="what"><b>{d.name}</b><small>{inWords(d.when, s.date)}, {frame.themes.find((t) => t.id === d.theme)?.name ?? "its theme is gone"}</small></span>
                {now(d.id)}
                <button class="quiet small" disabled={!!busy} aria-label={`Remove ${d.name}`} onClick={() => save(d.id, { own: s.own.filter((o) => o.id !== d.id) })}>Remove</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <AddDay frame={frame} busy={!!busy} onAdd={(day) => save("own", { own: [...s.own, day] })} />

      <div class="last">
        <p class="hint">{s.name} {s.version}. {origin(s)}</p>
        {!s.auto && <button class="quiet" disabled={!!busy} onClick={() => run("now", () => api("POST", "/api/seasons/look", {}))}>{busy === "now" ? "Looking…" : "Look for new ones now"}</button>}
        <RemoveButton name={s.name} note="The wall goes back to your own theme. Your choices are kept, in case you add it again." busy={!!busy} onRemove={() => void run("remove", () => api("DELETE", "/api/seasons"))} />
      </div>
    </Page>
  );
}

/** A birthday, or a holiday that isn't in the list. */
function AddDay({ frame, busy, onAdd }: { frame: FrameState; busy: boolean; onAdd(day: OwnDay): Promise<boolean | undefined> }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [theme, setTheme] = useState(frame.themes[0].id);
  if (!open) return <div class="last"><button class="quiet add" onClick={() => setOpen(true)}><Icon name="plus" /> Add a day of your own</button></div>;
  const close = () => {
    setOpen(false);
    for (const clear of [setName, setFrom, setTo]) clear("");
  };
  const [days, plain] = [frame.themes.filter((t) => t.id.startsWith("season:")), frame.themes.filter((t) => !t.id.startsWith("season:"))];
  return (
    <form
      class="fields card"
      onSubmit={async (e) => {
        e.preventDefault();
        const [a, b] = [from.slice(5), (to || from).slice(5)];
        if (await onAdd({ id: crypto.getRandomValues(new Uint32Array(3)).join("-"), name, when: a === b ? a : `${a} to ${b}`, theme })) close();
      }}
    >
      <div><label for="day-name">Name</label><input id="day-name" required maxLength={40} autocomplete="off" placeholder="Maya's birthday" value={name} onInput={(e) => setName(e.currentTarget.value)} /></div>
      <div class="pair">
        <div><label for="day-from">From</label><input id="day-from" type="date" required value={from} onInput={(e) => setFrom(e.currentTarget.value)} /></div>
        <div><label for="day-to">Until, if it's longer</label><input id="day-to" type="date" min={from} value={to} onInput={(e) => setTo(e.currentTarget.value)} /></div>
      </div>
      <small>It comes back every year.</small>
      <div>
        <label for="day-theme">Look</label>
        <select id="day-theme" value={theme} onChange={(e) => setTheme(e.currentTarget.value)}>
          <optgroup label="Themes">{plain.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
          <optgroup label="Seasons">{days.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
        </select>
      </div>
      <div class="last"><button class="primary" disabled={busy}>Add</button><button type="button" class="quiet" onClick={close}>Cancel</button></div>
    </form>
  );
}
