import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { FrameState } from "../contract.ts";
import { dress, tileVars } from "../themes.ts";
import { api } from "./api.ts";
import { AddLink, Icon, Page, useWork } from "./parts.tsx";
import { useHour } from "./theme.ts";

/** Press a theme to wear it. `children` go under them. Removing is a separate mode, so it can't happen by accident. */
export function ThemesPage({ frame, onSeasons, children }: { frame: FrameState; onSeasons(): void; children: ComponentChildren }) {
  const [removing, setRemoving] = useState(false);
  const [sure, setSure] = useState<string | null>(null);
  const { busy, error, run } = useWork();
  const hour = useHour();
  const wear = (theme: string) => api("PUT", "/api/theme", { theme });
  const press = (id: string) => {
    if (!removing) return run(id, () => wear(id));
    if (sure !== id) return setSure(id);
    setSure(null);
    return run(id, () => api("DELETE", `/api/themes/${id}`));
  };

  const { seasons } = frame;
  // The seasons' own are under Seasons.
  const themes = frame.themes.filter((t) => !t.id.startsWith("season:"));

  return (
    <Page title="Look">
      {seasons?.look && seasons.today && <p class="hint">The wall is dressed up for {seasons.today.name} now. Pick a theme here and it stays with that. <button class="link" onClick={onSeasons}>Seasons</button></p>}
      <div class="themes">
        {themes.map((t) => {
          const look = dress(frame.themes, t.id, { ...frame.style, backdrop: null }, hour);
          const worn = t.id === frame.theme;
          return (
            <button key={t.id} class={removing ? "going" : ""} aria-pressed={!removing && worn} disabled={!!busy || (removing && worn)} onClick={() => press(t.id)}>
              <span class="sample" style={{ ...look.vars, background: "var(--backdrop)", "--cell": "3em" }} aria-hidden="true">
                <span style={tileVars(look)}><b>10:08</b><i>Friday</i></span>
              </span>
              <span class="what">
                <b>{t.name}</b>
                {removing ? <small class={worn ? "" : "error"}>{worn ? "On your wall now" : sure === t.id ? "Press again to remove" : "Remove"}</small> : worn && <Icon name="check" />}
              </span>
            </button>
          );
        })}
      </div>
      {error && <p class="error" role="alert">{error}</p>}
      {removing ? (
        <div class="last"><button class="primary" onClick={() => (setRemoving(false), setSure(null))}>Done removing</button></div>
      ) : (
        <div class="last">
          <AddLink what="theme" hint="Your wall changes to it straight away. Add the same link again later to get its newest version."
            onAdd={async (link) => wear((await api("POST", "/api/themes", { link })).id)} />
          {frame.availableThemes.map((a) => (
            <button key={a.link} class="quiet add" disabled={!!busy} onClick={() => run(a.link, () => api("POST", "/api/themes", { link: a.link }))}><Icon name="plus" /> Add {a.name}</button>
          ))}
          {themes.length > 1 && <button class="quiet" onClick={() => setRemoving(true)}>Remove themes</button>}
        </div>
      )}
      {!removing && children}
    </Page>
  );
}
