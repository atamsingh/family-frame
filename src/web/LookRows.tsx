import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { FrameState, InstalledTheme, Newer } from "../contract.ts";
import { api } from "./api.ts";
import { add } from "./AddPage.tsx";
import { Icon, RemoveButton, origin, useWork } from "./parts.tsx";

const SHIPPED = "builtin:";

/** The themes and seasons on this frame: where they're from, updating and removing them. Which one is on is chosen under Look. */
export function LookRows({ frame, updates, onLook }: { frame: FrameState; updates: Record<string, Newer>; onLook(part: "seasons" | null): void }) {
  const [open, setOpen] = useState<string | null>(null);
  const { busy, error, run } = useWork();
  const { seasons: s } = frame;
  const themes = frame.themes.filter((t) => !t.id.startsWith("season:"));
  const [ours, added] = [themes.filter((t) => t.link.startsWith(SHIPPED)), themes.filter((t) => !t.link.startsWith(SHIPPED))];
  const row = (id: string, name: string, about: string, inside: ComponentChildren, update = false) => (
    <li key={id}>
      <button aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}>
        <span class="what"><b>{name}</b><small>{about}</small></span>
        {update && <span class="badge">Update</span>}
        <Icon name={open === id ? "down" : "next"} />
      </button>
      {open === id && <div class="fields inside">{inside}{error && <p class="error" role="alert">{error}</p>}</div>}
    </li>
  );
  const remove = (t: InstalledTheme) => t.id === frame.ownTheme
    ? <p class="hint">Your wall is using {t.name}. <button class="link" onClick={() => onLook(null)}>Choose another one</button> before you remove it.</p>
    : <RemoveButton name={t.name} busy={!!busy} onRemove={() => void run(t.id, () => api("DELETE", `/api/themes/${t.id}`))} />;
  return (
    <section class="group">
      <h2>Themes and seasons</h2>
      <ul class="rows">
        {s && row(":seasons", s.name, `Version ${s.version}`, (
          <>
            <p class="hint">From {origin(s)}. Which days your family keeps is under <button class="link" onClick={() => onLook("seasons")}>Look, Seasons</button>.</p>
            <div class="switch">
              <label for="auto">Get new ones by themselves</label>
              <input id="auto" type="checkbox" role="switch" checked={s.auto} disabled={!!busy} onChange={(e) => { const auto = e.currentTarget.checked; void run("auto", () => api("PUT", "/api/seasons", { auto })); }} />
              <small>Looks once a day. Nothing in it can see your family's data.</small>
            </div>
            {s.problem && <p class="error" role="alert">The last look for new ones didn't work: {s.problem}</p>}
            <div class="last">
              {(!s.auto || s.problem) && <button class="quiet" disabled={!!busy} onClick={() => void run("now", () => api("POST", "/api/seasons/look", {}))}>{busy === "now" ? "Looking…" : "Look for new ones now"}</button>}
              <RemoveButton name={s.name} note="The wall goes back to your own theme. Your choices are kept, in case you add it again." busy={!!busy} onRemove={() => void run("remove", () => api("DELETE", "/api/seasons"))} />
            </div>
          </>
        ))}
        {added.map((t) => {
          const newer = updates[`theme:${t.id}`];
          return row(t.id, t.name, `Theme, version ${t.version}`, (
            <>
              {t.description && <p>{t.description}</p>}
              <p class="hint">From {origin(t)}</p>
              {newer && <div class="last"><button class="primary" disabled={!!busy} onClick={() => void run("update", () => add(t.link))}>{busy === "update" ? "Updating…" : `Update to ${newer.version}`}</button></div>}
              {remove(t)}
            </>
          ), !!newer);
        })}
        {ours.length > 0 && row(":ours", "Themes that came with the frame", ours.map((t) => t.name).join(", "), (
          <>
            <div class="last">{ours.filter((t) => t.id !== frame.ownTheme).map((t) => <RemoveButton key={t.id} name={t.name} busy={!!busy} onRemove={() => void run(t.id, () => api("DELETE", `/api/themes/${t.id}`))} />)}</div>
            <p class="hint">Removed ones are under Add, in case you want them back.{ours.some((t) => t.id === frame.ownTheme) && ` ${ours.find((t) => t.id === frame.ownTheme)!.name} stays while it's on your wall.`}</p>
          </>
        ))}
      </ul>
    </section>
  );
}
