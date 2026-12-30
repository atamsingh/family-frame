import { useEffect, useRef, useState } from "preact/hooks";
import type { FrameState, InstalledModule, Newer } from "../contract.ts";
import { hasSize, parseSize, screensaverView, setupView, tileSizes } from "../layout.ts";
import { dress } from "../themes.ts";
import { api } from "./api.ts";
import { Addresses, Uses } from "./Reach.tsx";
import { HelperList } from "./HelperList.tsx";
import type { KeyList } from "./KeysPage.tsx";
import { Needs } from "./Needs.tsx";
import { Icon, LinkForm, ModuleIcon, Page, RemoveButton, origin, useWork } from "./parts.tsx";
import { Preview } from "./Preview.tsx";
import { useHour } from "./theme.ts";
import { SizePicker } from "./SizePicker.tsx";

/** One module: what it looks like, one view at a time, then the few things you can do with it. */
export function ModulePage({ module: m, frame, newer, keys, onAddKey, onScreensaver, onSetup, onBack }: { module: InstalledModule; frame: FrameState; newer?: Newer; keys: KeyList | null; onAddKey(): void; onScreensaver(): void; onSetup(): void; onBack(): void }) {
  const views = m.views.map((v) => ({ ...v, sizes: tileSizes(v) })).filter((v) => v.sizes.length);
  const [picked, setPicked] = useState({ view: views[0]?.id, size: views[0]?.sizes[0] });
  const [worn, setWorn] = useState(frame.theme);
  const [width, setWidth] = useState(0);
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
  const boxes = views.flatMap((v) => [...v.sizes, v.max ?? []].flat().map((s) => parseSize(s)!));
  // One scale for all of them, so a small size looks small.
  const cell = Math.floor((width * 0.92) / Math.max(12, ...boxes.map((b) => b.w)));
  const wear = { ...look.vars, colorScheme: look.dark ? "dark" : "light" };
  const link = `/api/modules/${m.id}`;
  const source = (to: string) => api("PUT", `${link}/source`, { link: to });

  return (
    <Page title={m.name} back="Modules" onBack={onBack}>
      {m.description && <p>{m.description}</p>}
      {m.error && <p class="error" role="alert">Not running: {m.error}</p>}
      {newer && (
        <div class="notice">
          <span><b>Version {newer.version} is ready</b> {m.link.startsWith("builtin:") ? "with this frame" : `at ${m.link.replace(/^https?:\/\//, "")}`}. Your tiles and what it saved stay.</span>
          <button class="primary" disabled={!!busy} onClick={() => run("update", () => api("POST", `${link}/update`))}>{busy === "update" ? "Updating…" : "Update"}</button>
        </div>
      )}
      {m.held && (
        <div class="notice plain">
          <span><b>Staying on {m.version}.</b> It was added as that exact version, so it isn't offered new ones.</span>
          <button class="quiet" disabled={!!busy} onClick={() => run("newest", () => source(m.held!))}>{busy === "newest" ? "Changing…" : "Switch to the newest"}</button>
        </div>
      )}
      {moving && (
        <LinkForm action={["Change", "Changing…"]} hint="It has to be the same module. You get the version that's there. Your tiles and what it saved stay."
          from={m.link.startsWith("builtin:") ? "" : m.link} onLink={source} onClose={() => setMoving(false)} />
      )}
      {error && <p class="error" role="alert">{error}</p>}
      {setupView(m) && <button class="quiet onward" onClick={onSetup}>Set up {m.name} <Icon name="next" /></button>}
      <Needs module={m} keys={keys} onAddKey={onAddKey} />
      <HelperList module={m} />
      <Uses key={JSON.stringify(m.may)} module={m} modules={frame.modules} />
      <Addresses module={m} />

      <div class="about">
        {view && (
          <section class="look">
            {views.length > 1 && (
              <div class="views" role="group" aria-label="View" style={wear}>
                {views.map((v, i) => {
                  const { w, h } = parseSize(v.sizes[0])!;
                  return (
                    <button key={v.id} aria-pressed={i === at} aria-label={`View ${i + 1} of ${views.length}`} onClick={() => setPicked({ view: v.id, size: v.sizes[0] })}>
                      <Preview module={m} view={v.id} size={v.sizes[0]} cell={Math.max(6, Math.floor(Math.min(156 / w, 88 / h)))} look={look} index={i} example />
                    </button>
                  );
                })}
              </div>
            )}
            <div class="stage" ref={box} style={{ ...wear, "--cell": `${cell}px`, height: `${(Math.max(...boxes.map((b) => b.h)) + 1) * cell}px` }}>
              {cell > 0 && <Preview key={`${view.id} ${size} ${worn}`} module={m} view={view.id} size={size} cell={cell} look={look} index={at} example />}
            </div>
            <div class="options">
              <SizePicker view={view} size={size} onPick={(s) => setPicked({ view: view.id, size: s })} />
              <label>Theme
                <select value={worn} onChange={(e) => setWorn(e.currentTarget.value)}>
                  {frame.themes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>
            </div>
          </section>
        )}
  
        <aside>
          <dl class="facts">
            {view && m.settings.length > 0 && <div><dt>Each tile has its own</dt><dd>{m.settings.map((s) => s.label.toLowerCase()).join(", ")}</dd></div>}
            {m.views.some((v) => v.sizes.includes("full")) && <div><dt>Full page</dt><dd>{frame.bar.hidden.includes(m.id) ? "Hidden from the bar" : "On the bar"} <ModuleIcon module={m} /></dd></div>}
            {screensaverView(m) && <div><dt>Screensaver</dt><dd>{frame.screensaver.chosen === m.id ? "In use" : "Not in use"}</dd><button class="quiet small" onClick={onScreensaver}>Choose</button></div>}
            {m.actions.length > 0 && <div><dt>Assistants can</dt><dd>{m.actions.map((a) => a.title.toLowerCase()).join(", ")}</dd></div>}
            {m.looks && <div><dt>Looks at</dt><dd>what your other modules tell assistants, but nothing private</dd></div>}
            <div><dt>Version</dt><dd>{m.version}{m.commit && <small> ({m.commit.slice(0, 7)})</small>}</dd></div>
            <div><dt>From</dt><dd>{origin(m)}</dd>{!moving && <button class="quiet small" disabled={!!busy} onClick={() => setMoving(true)}>Change</button>}</div>
          </dl>
          <div class="last">
            {m.previous && <button class="quiet" disabled={!!busy} onClick={() => run("undo", () => api("POST", `${link}/undo`))}>{busy === "undo" ? "Changing…" : `Go back to ${m.previous}`}</button>}
            <RemoveButton name={m.name} note="This also deletes what it saved." busy={!!busy} onRemove={() => void run("remove", () => api("DELETE", link))} />
          </div>
        </aside>
      </div>
    </Page>
  );
}
