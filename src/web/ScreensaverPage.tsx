import { useEffect, useRef, useState } from "preact/hooks";
import { type FrameState, HOME_AFTER, SAVER_AFTER, type SettingValues } from "../contract.ts";
import { gridFor, screenGrid, screensaverOf, screensavers } from "../layout.ts";
import { fillSettings, settingsOf } from "../settings.ts";
import { api } from "./api.ts";
import { ModuleView } from "./ModuleView.tsx";
import { AddLink, Page, useWork } from "./parts.tsx";
import { TileSettings } from "./TileSettings.tsx";

interface Choice {
  chosen: string | null;
  after: number;
  /** The chosen one's. */
  settings: SettingValues;
}

/** Picking a screensaver, like picking a theme: every module's and theme's, live, and what can be set on the chosen one. */
export function ScreensaverPage({ frame }: { frame: FrameState }) {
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

  const [home, setHome] = useState(frame.home);
  useEffect(() => setHome(frame.home), [frame.home]);
  const saveHome = (after: number) => {
    setHome(after);
    void run("home", async () => (await api("PUT", "/api/home", { after }), true)).then((ok) => !ok && setHome(frame.home));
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
    <Page title="Screensaver">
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
      {chosen && (
        <div class="fields card">
          {defs.length > 0 && (
            <TileSettings key={chosen.id} module={chosen.id} tile="screensaver" defs={defs} values={fillSettings(defs, draft.settings)}
              onChange={(id, value) => save({ settings: { ...newest.current.settings, [id]: value } }, 600)} />
          )}
          <div>
            <label for="after">Start by itself</label>
            <select id="after" value={draft.after} onChange={(e) => save({ after: Number(e.currentTarget.value) })}>
              {SAVER_AFTER.map((n) => <option key={n} value={n}>{n ? `After ${n} minutes without a touch` : "Never, only with its button"}</option>)}
            </select>
            <small>Its button is on the icon bar, next to Settings. To close it, touch the screen and hold the X at the top.</small>
          </div>
        </div>
      )}
      <div class="fields card">
        <div>
          <label for="home">Go back to the wall</label>
          <select id="home" value={home} onChange={(e) => saveHome(Number(e.currentTarget.value))}>
            {HOME_AFTER.map((n) => <option key={n} value={n}>{n ? `After ${n} minute${n > 1 ? "s" : ""} without a touch` : "Never"}</option>)}
          </select>
          <small>
            {home ? "When someone leaves a page open, like the shopping list. Settings, and pages with something typed in them, stay for at least 10 minutes." : "A page stays open until someone closes it."}
            {!home && !!chosen && draft.after > 0 && " The screensaver doesn't start while one is."}
          </small>
        </div>
      </div>
      {error && <p class="error" role="alert">{error}</p>}
      <div class="last">
        <AddLink what="screensaver" hint="A screensaver is a module. Only add ones you trust. They can read and change this frame's data." onAdd={(link) => api("POST", "/api/modules", { link })} />
      </div>
    </Page>
  );
}
