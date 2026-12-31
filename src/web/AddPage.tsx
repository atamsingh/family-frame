import { useState } from "preact/hooks";
import { READY, type Ready } from "../catalog.ts";
import type { FrameState } from "../contract.ts";
import { api } from "./api.ts";
import { LinkForm, Page, useWork } from "./parts.tsx";

/** What was added. Seasons have no id: there's one collection. */
export interface Added { kind: Ready["kind"]; id: string | null }
export const add = (link: string): Promise<Added> => api("POST", "/api/add", { link });

const has = (frame: FrameState, { kind, id }: Pick<Ready, "kind" | "id">) =>
  kind === "module" ? frame.modules.some((m) => m.id === id) : kind === "theme" ? frame.themes.some((t) => t.id === id) : !!frame.seasons;

/** Adding a module, a theme or seasons: ready-made ones with one press, and anything else with its link. */
export function AddPage({ frame, onOpen, onBack }: { frame: FrameState; /** `fresh` when it was only just added. */ onOpen(what: Added, fresh: boolean): void; onBack(): void }) {
  const { busy, error, run } = useWork();
  // One that's added here stays in the list, so nothing moves under the finger.
  const [list] = useState(() => READY.filter((r) => !has(frame, r)));
  // What came with the frame and was removed. A ready-made one of the same name is newer.
  const back = (gone: { name: string; link: string }[]) => gone.filter((g) => !READY.some((r) => r.name === g.name));
  const rows = (title: string, ready: Ready[], gone: { name: string; link: string }[]) => (ready.length > 0 || gone.length > 0) && (
    <section class="group">
      <h2>{title}</h2>
      <ul class="rows">
        {ready.map((r) => (
          <li key={r.link} class="choice">
            <span><b>{r.name}</b><small>{r.about}</small></span>
            {has(frame, r)
              ? <button class="quiet small" onClick={() => onOpen({ kind: r.kind, id: r.id || null }, true)} aria-label={`Open ${r.name}`}>Added. Open</button>
              : <button class="quiet small" disabled={!!busy} aria-label={`Add ${r.name}`} onClick={() => void run(r.link, () => add(r.link))}>{busy === r.link ? "Adding…" : "Add"}</button>}
          </li>
        ))}
        {gone.map((g) => (
          <li key={g.link} class="choice">
            <span><b>{g.name}</b><small>Came with this frame</small></span>
            <button class="quiet small" disabled={!!busy} aria-label={`Add ${g.name}`} onClick={() => void run(g.link, () => add(g.link))}>{busy === g.link ? "Adding…" : "Add"}</button>
          </li>
        ))}
      </ul>
    </section>
  );
  return (
    <Page title="Add" back="Modules" onBack={onBack}>
      {error && <p class="error" role="alert">{error}</p>}
      {rows("Modules", list.filter((r) => r.kind === "module"), back(frame.available))}
      {rows("Themes and seasons", list.filter((r) => r.kind !== "module"), back(frame.availableThemes))}
      <section class="group">
        <h2>{list.length ? "Something else" : "With a link"}</h2>
        <LinkForm action={["Add", "Adding…"]} hint="A module, a theme or seasons. Only add modules you trust: they can read and change this frame's data."
          onLink={async (link) => {
            const had = new Set([...frame.modules.map((m) => `module ${m.id}`), ...frame.themes.map((t) => `theme ${t.id}`)]);
            const added = await add(link);
            onOpen(added, !had.has(`${added.kind} ${added.id}`));
          }} />
      </section>
    </Page>
  );
}
