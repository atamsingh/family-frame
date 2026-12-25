import { useEffect, useRef, useState } from "preact/hooks";
import type { InstalledModule } from "../contract.ts";
import { parseSize } from "../layout.ts";
import { THEMES, themeById } from "../themes.ts";
import { ModuleView } from "./ModuleView.tsx";

/** Where a module came from, for people. */
export const origin = (m: InstalledModule) =>
  m.link.startsWith("builtin:") ? "Comes with the frame" : m.link + (m.commit ? `, pinned to ${m.tag ? `${m.tag} (${m.commit.slice(0, 7)})` : m.commit.slice(0, 7)}` : "");

/** One module's page: what it is, and every view at every size, live, in whichever theme you pick. */
export function About({ module: m, theme, onBack }: { module: InstalledModule; theme: string; onBack(): void }) {
  const [shown, setShown] = useState(theme);
  const [width, setWidth] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);

  const look = themeById(shown).look(new Date().getHours());
  const tiles = m.views.map((v) => ({ id: v.id, sizes: v.sizes.flatMap((size) => (parseSize(size) ? [{ size, ...parseSize(size)! }] : [])) }));
  const widest = Math.max(12, ...tiles.flatMap((v) => v.sizes.map((s) => s.w)));
  // One scale for all of them, so sizes can be compared: smaller than on the wall where there's room for a few per row.
  const cell = Math.floor(width / (width < 600 ? widest : widest * 1.6));
  const has = (size: string) => m.views.some((v) => v.sizes.includes(size));

  return (
    <div class="page settings">
      <header>
        <h1>{m.name}</h1>
        <button class="quiet" onClick={onBack}>Back</button>
      </header>
      <section>
        {m.description && <p>{m.description}</p>}
        <p class="hint">Version {m.version}. {origin(m)}.</p>
        {has("full") && <p class="hint">Also has a full page, on the bar.</p>}
      </section>
      <section>
        <h2>Views</h2>
        <div class="tabs" role="group" aria-label="Show in theme">
          {THEMES.map((t) => <button key={t.id} aria-pressed={t.id === shown} onClick={() => setShown(t.id)}>{t.name}</button>)}
        </div>
        <div class="gallery" style={{ ...look.vars, "--cell": `${cell}px`, colorScheme: look.dark ? "dark" : "light" }}>
          <div ref={box}>
            {cell > 0 && tiles.filter((v) => v.sizes.length).map((v, i) => (
              <div class="sizes" key={v.id}>
                {v.sizes.map((s) => (
                  <figure key={s.size}>
                    {/* Only to look at: nothing in it can be pressed. */}
                    <div class="tile" inert style={{ width: `${s.w * cell * 0.98}px`, height: `${s.h * cell * 0.98}px`, ...(look.cards && { "--card": look.cards[i % look.cards.length] }) }}>
                      <ModuleView
                        key={shown} module={m} view={v.id} size={s.size} cols={s.w} rows={s.h} cell={cell} look={look}
                        openFull={() => {}} close={() => {}}
                      />
                    </div>
                    <figcaption>{s.w} × {s.h}</figcaption>
                  </figure>
                ))}
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
