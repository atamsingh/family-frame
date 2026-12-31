import type { ComponentChildren } from "preact";
import type { FrameState } from "../contract.ts";
import { dress, tileVars } from "../themes.ts";
import { api } from "./api.ts";
import { Icon, Page, useWork } from "./parts.tsx";
import { useHour } from "./theme.ts";

/** Press a theme to wear it. `children` go under them. Adding and removing them is under Modules. */
export function ThemesPage({ frame, onSeasons, onAdd, children }: { frame: FrameState; onSeasons(): void; onAdd(): void; children: ComponentChildren }) {
  const { busy, error, run } = useWork();
  const hour = useHour();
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
            <button key={t.id} aria-pressed={worn} disabled={!!busy} onClick={() => void run(t.id, () => api("PUT", "/api/theme", { theme: t.id }))}>
              <span class="sample" style={{ ...look.vars, background: "var(--backdrop)", "--cell": "3em" }} aria-hidden="true">
                <span style={tileVars(look)}><b>10:08</b><i>Friday</i></span>
              </span>
              <span class="what"><b>{t.name}</b>{worn ? <Icon name="check" /> : t.id === frame.ownTheme && <small>On other days</small>}</span>
            </button>
          );
        })}
      </div>
      {error && <p class="error" role="alert">{error}</p>}
      {children}
      <div class="last"><button class="quiet add" onClick={onAdd}><Icon name="plus" /> Get more themes</button></div>
    </Page>
  );
}
