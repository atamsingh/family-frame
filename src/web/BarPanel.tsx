import { type Bar, type InstalledModule, SIDES } from "../contract.ts";
import { onBar, phoneView } from "../layout.ts";
import { Icon, ModuleIcon } from "./parts.tsx";

/** The builder's settings for the icon bar: where it is, and which icons are on it in what order. A phone's is always at the bottom. */
export function BarPanel({ bar, modules, phone, onChange, onMove, onDone }: { bar: Bar; modules: InstalledModule[]; phone: boolean; onChange(bar: Bar): void; onMove(side: Bar["side"]): void; onDone(): void }) {
  const all = onBar(modules, { ...bar, hidden: [] }, phone ? phoneView : undefined);
  const swap = (at: number, by: number) => {
    const order = all.map((m) => m.id);
    order.splice(at + by, 0, ...order.splice(at, 1));
    // Modules that aren't installed now keep their place for when they're back.
    onChange({ ...bar, order: [...order, ...bar.order.filter((id) => !order.includes(id))] });
  };
  return (
    <>
      <div class="picked">
        <h2>Icon bar</h2>
        <button class="quiet" onClick={onDone}>Done</button>
      </div>
      {!phone && <section>
        <h3 id="side">Where it is</h3>
        <div class="tabs" role="group" aria-labelledby="side">
          {SIDES.map((s) => <button key={s} aria-pressed={s === bar.side} onClick={() => s !== bar.side && onMove(s)}>{s[0].toUpperCase() + s.slice(1)}</button>)}
        </div>
      </section>}
      <section>
        <h3>Icons</h3>
        <p class="hint">Hiding one only takes its icon away. Tiles still open the full page.</p>
        {all.length ? (
          <ul class="tray icons">
            {all.map((m, i) => {
              const hidden = bar.hidden.includes(m.id);
              return (
                <li key={m.id} class={hidden ? "hidden-icon" : ""}>
                  <span class="name"><ModuleIcon module={m} /> <b>{m.name}</b></span>
                  <span class="confirm">
                    <button class="quiet" aria-label={`Move ${m.name} earlier`} disabled={!i} onClick={() => swap(i, -1)}><Icon name="upward" /></button>
                    <button class="quiet" aria-label={`Move ${m.name} later`} disabled={i === all.length - 1} onClick={() => swap(i, 1)}><Icon name="down" /></button>
                    <button class="quiet" aria-label={`${hidden ? "Show" : "Hide"} ${m.name}`} onClick={() => onChange({ ...bar, hidden: hidden ? bar.hidden.filter((id) => id !== m.id) : [...bar.hidden, m.id] })}>{hidden ? "Show" : "Hide"}</button>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : <p class="hint">None of your modules has a full page.</p>}
      </section>
    </>
  );
}
