import { useEffect, useRef, useState } from "preact/hooks";
import type { FrameState, InstalledModule, Newer } from "../contract.ts";
import { hasSize, parseSize, screensaverView, setupView, tileSizes } from "../layout.ts";
import { dress } from "../themes.ts";
import { api } from "./api.ts";
import { Addresses, Uses } from "./Reach.tsx";
import { HelperList } from "./HelperList.tsx";
import type { KeyList } from "./Keys.tsx";
import { Needs } from "./Needs.tsx";
import { Icon, LinkForm, ModuleIcon, Page, RemoveButton, origin, useWork } from "./parts.tsx";
import { Preview } from "./Preview.tsx";
import { useHour } from "./theme.ts";
import { SizePicker } from "./SizePicker.tsx";

/** The preview's height, and its largest cells, in pixels: a small tile still looks smaller than a large one. */
const TALL = 340, MOST = 36;

/** One module: what it needs from people first, then how it looks, and the rest behind More. */
export function ModulePage({ module: m, frame, newer, keys, onKeys, onScreensaver, onSetup, onBack }: { module: InstalledModule; frame: FrameState; newer?: Newer; keys: KeyList | null; onKeys(): Promise<void>; onScreensaver(): void; onSetup(): void; onBack(): void }) {
  const views = m.views.map((v) => ({ ...v, sizes: tileSizes(v) })).filter((v) => v.sizes.length);
  const [picked, setPicked] = useState({ view: views[0]?.id, size: views[0]?.sizes[0] });
  const [worn, setWorn] = useState(frame.theme);
  const [width, setWidth] = useState(0);
  const [more, setMore] = useState(false);
  /** Whether they're giving it another link. */
  const [moving, setMoving] = useState(false);
  const { busy, error, run } = useWork();
  const hour = useHour();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box.current) return;
    const watch = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);

  const look = dress(frame.themes, worn, worn === frame.theme ? frame.style : { ...frame.style, backdrop: null }, hour);
  // An update can take a view or a size away while this is open.
  const at = Math.max(0, views.findIndex((v) => v.id === picked.view));
  const view = views[at];
  const size = view && (picked.size && hasSize(view, picked.size) ? picked.size : view.sizes[0]);
  const now = size && parseSize(size)!;
  const cell = now ? Math.floor(Math.min(MOST, (width * 0.92) / now.w, (TALL * 0.92) / now.h)) : 0;
  const wear = { ...look.vars, colorScheme: look.dark ? "dark" : "light" };
  const link = `/api/modules/${m.id}`;
  const saving = frame.screensaver.chosen === m.id;
  const source = (to: string) => api("PUT", `${link}/source`, { link: to });

  return (
    <Page title={m.name} back="Modules" onBack={onBack}>
      {m.description && <p>{m.description}</p>}
      {m.looks && <p class="hint">It reads what your other modules tell assistants, but nothing private.</p>}
      {m.error && <p class="error" role="alert">Not running: {m.error}</p>}
      {newer && (
        <div class="notice">
          <span><b>Version {newer.version} is ready</b> {m.link.startsWith("builtin:") ? "with this frame" : `at ${m.link.replace(/^https?:\/\//, "")}`}. Your tiles and what it saved stay.</span>
          <button class="primary" disabled={!!busy} onClick={() => run("update", () => api("POST", `${link}/update`))}>{busy === "update" ? "Updating…" : "Update"}</button>
        </div>
      )}
      {error && <p class="error" role="alert">{error}</p>}
      {(setupView(m) || (screensaverView(m) && !saving)) && (
        <div class="last">
          {setupView(m) && <button class="quiet onward" onClick={onSetup}>Set up {m.name} <Icon name="next" /></button>}
          {screensaverView(m) && !saving && <button class="quiet onward" onClick={onScreensaver}>Choose a screensaver <Icon name="next" /></button>}
        </div>
      )}
      <Needs module={m} keys={keys} onKeys={onKeys} />
      <HelperList module={m} />
      <Uses key={m.may ? "may" : "not yet"} module={m} modules={frame.modules} />
      <Addresses module={m} />

      {view && (
        <section class="group">
          <h2>How it looks</h2>
          <div class="look">
            <div class="stage" ref={box} style={{ ...wear, "--cell": `${cell}px`, height: `${TALL}px` }}>
              {cell > 0 && <Preview key={`${view.id} ${size} ${worn}`} module={m} view={view.id} size={size} cell={cell} look={look} index={at} example />}
            </div>
            <div>
              {views.length > 1 && (
                <div class="views" role="group" aria-label="View" style={wear}>
                  {views.map((v, i) => {
                    const { w, h } = parseSize(v.sizes[0])!;
                    return (
                      <button key={v.id} aria-pressed={i === at} aria-label={`View ${i + 1} of ${views.length}`} onClick={() => setPicked({ view: v.id, size: v.sizes[0] })}>
                        <Preview module={m} view={v.id} size={v.sizes[0]} cell={Math.max(5, Math.floor(Math.min(112 / w, 64 / h)))} look={look} index={i} example />
                      </button>
                    );
                  })}
                </div>
              )}
              <SizePicker view={view} size={size} onPick={(s) => setPicked({ view: view.id, size: s })} />
              <label class="wearing">Theme
                <select value={worn} onChange={(e) => setWorn(e.currentTarget.value)}>
                  {frame.themes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>
            </div>
          </div>
        </section>
      )}

      <ul class="rows">
        <li>
          <button aria-expanded={more} onClick={() => setMore(!more)}>
            <span class="what"><b>More</b><small>Version {m.version}, where it's from, removing it</small></span>
            <Icon name={more ? "down" : "next"} />
          </button>
          {more && (
            <div class="fields inside">
              <dl class="facts">
                <div>
                  <dt>Version</dt>
                  <dd>{m.version}{m.commit && <small> ({m.commit.slice(0, 7)})</small>}</dd>
                  {m.held && <small>It was added as that exact version, so it isn't offered new ones.</small>}
                  {(m.held || m.previous) && (
                    <div class="last">
                      {m.held && <button class="quiet small" disabled={!!busy} onClick={() => run("newest", () => source(m.held!))}>{busy === "newest" ? "Changing…" : "Switch to the newest"}</button>}
                      {m.previous && <button class="quiet small" disabled={!!busy} onClick={() => run("undo", () => api("POST", `${link}/undo`))}>{busy === "undo" ? "Changing…" : `Go back to ${m.previous}`}</button>}
                    </div>
                  )}
                </div>
                <div>
                  <dt>From</dt>
                  <dd>{origin(m)}</dd>
                  {moving ? (
                    <LinkForm action={["Change", "Changing…"]} hint="It has to be the same module. You get the version that's there. Your tiles and what it saved stay."
                      from={m.link.startsWith("builtin:") ? "" : m.link} onLink={source} onClose={() => setMoving(false)} />
                  ) : <button class="quiet small" disabled={!!busy} onClick={() => setMoving(true)}>Change</button>}
                </div>
                {m.views.some((v) => v.sizes.includes("full")) && <div><dt>Full page</dt><dd>{frame.bar.hidden.includes(m.id) ? "Hidden from the bar" : "On the bar"} <ModuleIcon module={m} /></dd></div>}
                {saving && <div><dt>Screensaver</dt><dd>In use</dd><button class="quiet small" onClick={onScreensaver}>Change</button></div>}
                {view && m.settings.length > 0 && <div><dt>Each tile has its own</dt><dd>{m.settings.map((s) => s.label.toLowerCase()).join(", ")}</dd></div>}
                {m.actions.length > 0 && <div><dt>Assistants can</dt><dd>{m.actions.map((a) => a.title.toLowerCase()).join(", ")}</dd></div>}
              </dl>
              <RemoveButton name={m.name} note="This also deletes what it saved." busy={!!busy} onRemove={() => void run("remove", () => api("DELETE", link))} />
            </div>
          )}
        </li>
      </ul>
    </Page>
  );
}
