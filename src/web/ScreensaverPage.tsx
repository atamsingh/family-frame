import { useEffect, useRef, useState } from "preact/hooks";
import type { FrameState, SettingValues } from "../contract.ts";
import { gridFor, screenGrid, screensaverOf, screensavers } from "../layout.ts";
import { fillSettings, settingsOf } from "../settings.ts";
import { api } from "./api.ts";
import { ModuleView } from "./ModuleView.tsx";
import { AddLink, Page, useWork } from "./parts.tsx";
import { TileSettings } from "./TileSettings.tsx";

interface Choice {
  chosen: string | null;
  /** Chosen under Screens; it's saved together with the rest. */
  after: number;
  /** The chosen one's. */
  settings: SettingValues;
}

/** Picking a screensaver, like picking a theme: every module's and theme's, live, and what can be set on the chosen one. */
export function ScreensaverPage({ frame, back, onBack }: { frame: FrameState; back: string; onBack(): void }) {
  const saver = screensaverOf(frame);
  const saved: Choice = { chosen: saver?.id ?? null, after: frame.screensaver.after, settings: (saver && frame.screensaver.settings[saver.id]) || {} };
  const [draft, show] = useState(saved);
  /** The newest, also between two changes in the same moment. */
  const newest = useRef(draft);
  const setDraft = (next: Choice) => show((newest.current = next));
  const { error, run } = useWork();
  /** Typing in a setting is saved once it stops, or when this page closes. */
  const waiting = useRef<{ timer: ReturnType<typeof setTimeout>; send(): void } | null>(null);
  useEffect(() => () => waiting.current?.send(), []);
  // What another screen changed, but never over what's being typed here.
  useEffect(() => void (waiting.current || setDraft(saved)), [JSON.stringify(saved)]);
  const save = (change: Partial<Choice>, wait = 0) => {
    const next = { ...newest.current, ...change };
    setDraft(next);
    if (waiting.current) clearTimeout(waiting.current.timer);
    const send = () => {
      waiting.current = null;
      void run("save", async () => (await api("PUT", "/api/screensaver", next), true)).then((ok) => !ok && setDraft(saved));
    };
    waiting.current = { send, timer: setTimeout(send, wait) };
  };

  const all = screensavers(frame);
  const chosen = all.find((s) => s.id === draft.chosen);
  const defs = chosen ? settingsOf(chosen.source, chosen.view) : [];
  const { w, h } = frame.screen;
  const real = gridFor(w, h, frame.grid).cell;
  const { cols, rows } = screenGrid(frame.screen, real);
  const cell = Math.max(4, Math.floor(real * Math.min(300 / w, 300 / h)));
  const small = { "--cell": `${cell}px`, width: `${cols * cell}px`, height: `${rows * cell}px` };
  const pick = (id: string | null) => id !== draft.chosen && save({ chosen: id, settings: (id && frame.screensaver.settings[id]) || {} });

  return (
    <Page title="Screensaver" back={back} onBack={onBack}>
      {all.length === 0 && <p class="hint">Screensavers come with modules and themes. Once you've added one, you can pick it here.</p>}
      {all.length > 0 && (
        <div class="savers" role="group" aria-label="Screensaver">
          {all.map((s) => (
            <button key={s.id} aria-pressed={s.id === draft.chosen} onClick={() => pick(s.id)}>
              <div class="saver" style={small} inert>
                <ModuleView module={s.source} view={s.view} size="screensaver" cols={cols} rows={rows} cell={cell} example openFull={() => {}} close={() => {}}
                  settings={s.id === draft.chosen ? draft.settings : frame.screensaver.settings[s.id]} />
              </div>
              {s.name}
            </button>
          ))}
          <button aria-pressed={!chosen} onClick={() => pick(null)}><div class="saver none" style={small} />None</button>
        </div>
      )}
      {chosen && <p class="hint">Its button is on the icon bar, next to Settings. When it starts by itself is under Screens. To close it, touch the screen and hold the X at the top.</p>}
      {chosen && defs.length > 0 && (
        <div class="fields card">
            <TileSettings key={chosen.id} module={chosen.id} tile="screensaver" defs={defs} values={fillSettings(defs, draft.settings)}
              onChange={(id, value) => save({ settings: { ...newest.current.settings, [id]: value } }, 600)} />
        </div>
      )}
      {error && <p class="error" role="alert">{error}</p>}
      <div class="last">
        <AddLink what="screensaver" hint="A screensaver is a module. Only add ones you trust. They can read and change this frame's data." onAdd={(link) => api("POST", "/api/modules", { link })} />
      </div>
    </Page>
  );
}
