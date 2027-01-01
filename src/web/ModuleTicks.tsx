import type { InstalledModule } from "../contract.ts";
import { phoneView, tileSizes } from "../layout.ts";

/** What a phone or another screen can show: modules with a page or a tile, not ones that are only a screensaver. */
export const showable = (modules: InstalledModule[]) => modules.filter((m) => phoneView(m) || m.views.some((v) => tileSizes(v).length));
export const isPrivate = (m: InstalledModule) => m.actions.some((a) => a.private);

/** Choosing the modules something opens. */
export function ModuleTicks({ modules, pages, note, onChange }: { modules: InstalledModule[]; pages: string[]; note: string; onChange(next: string[]): void }) {
  return (
    <div class="ticks">
      {showable(modules).map((m) => (
        <label key={m.id} class="tick">
          <input type="checkbox" checked={pages.includes(m.id)} onChange={(e) => onChange(e.currentTarget.checked ? [...pages, m.id] : pages.filter((p) => p !== m.id))} />
          <span><b>{m.name}</b>{isPrivate(m) && <small>Has something private in it, so it's off until you tick it.</small>}</span>
        </label>
      ))}
      <small>{note}</small>
    </div>
  );
}
