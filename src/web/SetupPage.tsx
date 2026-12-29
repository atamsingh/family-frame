import { useState } from "preact/hooks";
import type { InstalledModule } from "../contract.ts";
import { setupView } from "../layout.ts";
import { ModuleView } from "./ModuleView.tsx";
import { Page } from "./parts.tsx";

/** Setting up a whole module, not one tile. The module draws all of it, as tall as it likes; this only gives it a place. */
export function SetupPage({ module: m, back, onBack }: { module: InstalledModule; back: string; onBack(): void }) {
  // Settings has its own size of text, which has nothing to do with the wall's cells. Measured once, so a resized window doesn't clear a form.
  const [cell] = useState(() => Math.max(16, Math.min(innerWidth, innerHeight) * 0.015) / 0.3);
  return (
    <Page title={`Set up ${m.name}`} back={back} onBack={onBack}>
      <div class="setup" style={{ "--cell": `${cell}px` }}>
        <ModuleView module={m} view={setupView(m)!.id} size="setup" cols={0} rows={0} cell={cell} openFull={() => {}} openSetup={() => {}} close={onBack} />
      </div>
    </Page>
  );
}
